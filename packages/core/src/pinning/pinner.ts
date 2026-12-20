import {
  parsePinnedOrigin,
  type PinDiffSummary,
  type PinVerificationResult,
  type PinnedOrigin,
  type PinnedPeerArtifact,
  type Sha256Hex,
} from '../types/index.js';
import { sha256Hex } from '../crypto/index.js';
import type { SignedAuditLedger } from '../receipt/index.js';
import {
  SpecValidationError,
  parseAgentManifest,
  parseNetworkDefinition,
  resolveManifestHoconUrl,
  resolvePeerNetworkUrl,
} from '../manifest/index.js';

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export class ConsentRequiredError extends Error {
  public readonly origin: PinnedOrigin;

  public constructor(origin: PinnedOrigin) {
    super(
      `User consent required before contacting third-party peer origin "${origin}".`,
    );
    this.name = 'ConsentRequiredError';
    this.origin = origin;
  }
}

export class CrossOriginRedirectError extends Error {
  public readonly expectedOrigin: PinnedOrigin;
  public readonly redirectedOrigin: PinnedOrigin;
  public readonly actualUrl: string;

  public constructor(
    expectedOrigin: PinnedOrigin,
    redirectedOrigin: PinnedOrigin,
    actualUrl: string,
  ) {
    super(
      `Cross-origin redirect detected (${expectedOrigin} -> ${redirectedOrigin} at ${actualUrl}). Re-consent required per MVP Profile 0.3 §3.2.6 & §5.`,
    );
    this.name = 'CrossOriginRedirectError';
    this.expectedOrigin = expectedOrigin;
    this.redirectedOrigin = redirectedOrigin;
    this.actualUrl = actualUrl;
  }
}

interface RawFetchSuccess {
  readonly ok: true;
  readonly bytes: Uint8Array;
  readonly text: string;
  readonly sha256: Sha256Hex;
  readonly finalUrl: string;
  readonly finalOrigin: PinnedOrigin;
  readonly redirectedCrossOrigin: boolean;
}

type RawFetchOutcome =
  | RawFetchSuccess
  | {
      readonly ok: false;
      readonly kind: 'CROSS_ORIGIN_REDIRECT';
      readonly expectedOrigin: PinnedOrigin;
      readonly redirectedOrigin: PinnedOrigin;
      readonly actualUrl: string;
    }
  | {
      readonly ok: false;
      readonly kind: 'FETCH_ERROR';
      readonly message: string;
    };

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

async function fetchRawWithOriginCheck(
  url: string,
  expectedOrigin: PinnedOrigin,
  options?: {
    readonly fetchImpl?: FetchLike;
    readonly allowCrossOriginRedirect?: boolean;
    readonly timeoutMs?: number;
  },
): Promise<RawFetchOutcome> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const allowCrossOriginRedirect = options?.allowCrossOriginRedirect ?? false;
  const timeoutMs = options?.timeoutMs ?? 10_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      credentials: 'omit', // MVP Profile 0.3 §3.4: never send caller credentials to public artifacts
      redirect: 'follow',  // Allow same-origin trailing-slash redirects (e.g. Cloudflare Pages)
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      kind: 'FETCH_ERROR',
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }

  const finalUrl = response.url || url;
  let finalOrigin: PinnedOrigin;
  try {
    finalOrigin = parsePinnedOrigin(finalUrl);
  } catch (err) {
    return {
      ok: false,
      kind: 'FETCH_ERROR',
      message: `Unsafe final response URL "${finalUrl}": ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const redirectedCrossOrigin = finalOrigin !== expectedOrigin;
  if (redirectedCrossOrigin && !allowCrossOriginRedirect) {
    return {
      ok: false,
      kind: 'CROSS_ORIGIN_REDIRECT',
      expectedOrigin,
      redirectedOrigin: finalOrigin,
      actualUrl: finalUrl,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      kind: 'FETCH_ERROR',
      message: `HTTP ${response.status} fetching ${finalUrl}.`,
    };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = await sha256Hex(bytes);

  let text: string;
  try {
    text = utf8Decoder.decode(bytes);
  } catch {
    return {
      ok: false,
      kind: 'FETCH_ERROR',
      message: `Invalid UTF-8 bytes returned by ${finalUrl}.`,
    };
  }

  return {
    ok: true,
    bytes,
    text,
    sha256,
    finalUrl,
    finalOrigin,
    redirectedCrossOrigin,
  };
}

function buildTextPreviewDiff(expected: string, actual: string): {
  readonly firstDiffOffset: number | null;
  readonly previewDiff: string;
} {
  const minLen = Math.min(expected.length, actual.length);
  let offset = -1;
  for (let i = 0; i < minLen; i++) {
    if (expected.charCodeAt(i) !== actual.charCodeAt(i)) {
      offset = i;
      break;
    }
  }
  if (offset === -1 && expected.length !== actual.length) {
    offset = minLen;
  }
  if (offset === -1) {
    return { firstDiffOffset: null, previewDiff: 'Binary/encoding difference.' };
  }

  const start = Math.max(0, offset - 20);
  const expSlice = JSON.stringify(expected.slice(start, offset + 40));
  const actSlice = JSON.stringify(actual.slice(start, offset + 40));
  return {
    firstDiffOffset: offset,
    previewDiff: `offset ${offset}: expected ${expSlice} vs actual ${actSlice}`,
  };
}

/**
 * Fetches, validates, SHA-256 hashes (raw bytes), and pins a peer network artifact.
 * Fails closed without explicit user consent or exact network-name match (§3.2.4, §3.2.5).
 */
export async function pinPeerNetwork(params: {
  readonly peerNetworkUrl: string;
  readonly approvedByUser: boolean;
  readonly ledger: SignedAuditLedger;
  readonly fetchImpl?: FetchLike;
  readonly allowCrossOriginRedirect?: boolean;
  readonly strictPortable?: boolean;
  readonly timeoutMs?: number;
}): Promise<PinnedPeerArtifact> {
  const target = resolvePeerNetworkUrl(params.peerNetworkUrl);

  if (!params.approvedByUser) {
    throw new ConsentRequiredError(target.origin);
  }

  const manifestFetch = await fetchRawWithOriginCheck(target.manifestUrl, target.origin, {
    fetchImpl: params.fetchImpl,
    allowCrossOriginRedirect: params.allowCrossOriginRedirect,
    timeoutMs: params.timeoutMs,
  });

  if (!manifestFetch.ok) {
    if (manifestFetch.kind === 'CROSS_ORIGIN_REDIRECT') {
      await params.ledger.append({
        type: 'CROSS_ORIGIN_REDIRECT_BLOCKED',
        origin: target.origin,
        payload: {
          artifact: 'manifest',
          expected_origin: manifestFetch.expectedOrigin,
          redirected_origin: manifestFetch.redirectedOrigin,
          actual_url: manifestFetch.actualUrl,
        },
      });
      throw new CrossOriginRedirectError(
        manifestFetch.expectedOrigin,
        manifestFetch.redirectedOrigin,
        manifestFetch.actualUrl,
      );
    }
    throw new Error(`Failed to fetch manifest: ${manifestFetch.message}`);
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(manifestFetch.text);
  } catch (err) {
    throw new SpecValidationError('manifest', [
      `Invalid JSON in ${target.manifestUrl}: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }

  const manifest = parseAgentManifest(manifestJson);

  // MVP Profile 0.3 §3.2.5: exact network name match required
  const selected = manifest.networks.find((n) => n.name === target.networkName);
  if (!selected) {
    throw new SpecValidationError('manifest', [
      `Exact network "${target.networkName}" not found in ${target.manifestUrl}. Available: [${manifest.networks.map((n) => n.name).join(', ')}].`,
    ]);
  }

  const networkUrl = resolveManifestHoconUrl(selected.hocon, target.siteBaseUrl);
  const networkFetch = await fetchRawWithOriginCheck(networkUrl, manifestFetch.finalOrigin, {
    fetchImpl: params.fetchImpl,
    allowCrossOriginRedirect: params.allowCrossOriginRedirect,
    timeoutMs: params.timeoutMs,
  });

  if (!networkFetch.ok) {
    if (networkFetch.kind === 'CROSS_ORIGIN_REDIRECT') {
      await params.ledger.append({
        type: 'CROSS_ORIGIN_REDIRECT_BLOCKED',
        origin: manifestFetch.finalOrigin,
        payload: {
          artifact: 'network',
          expected_origin: networkFetch.expectedOrigin,
          redirected_origin: networkFetch.redirectedOrigin,
          actual_url: networkFetch.actualUrl,
        },
      });
      throw new CrossOriginRedirectError(
        networkFetch.expectedOrigin,
        networkFetch.redirectedOrigin,
        networkFetch.actualUrl,
      );
    }
    throw new Error(`Failed to fetch network definition: ${networkFetch.message}`);
  }

  let networkJson: unknown;
  try {
    networkJson = JSON.parse(networkFetch.text);
  } catch (err) {
    throw new SpecValidationError('network', [
      `Invalid JSON in ${networkUrl}: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }

  const network = parseNetworkDefinition(networkJson, selected.front_man, {
    strictPortable: params.strictPortable,
  });

  const pinnedAt = new Date().toISOString();

  await params.ledger.append({
    type: 'PEER_PINNED',
    origin: target.origin,
    payload: {
      network_name: selected.name,
      front_man: selected.front_man,
      manifest_sha256: manifestFetch.sha256,
      network_sha256: networkFetch.sha256,
      manifest_bytes: manifestFetch.bytes.byteLength,
      network_bytes: networkFetch.bytes.byteLength,
      approved_by_user: true,
    },
  });

  return {
    origin: target.origin,
    siteBaseUrl: target.siteBaseUrl,
    networkName: selected.name,
    frontMan: selected.front_man,
    manifestUrl: target.manifestUrl,
    networkUrl,
    manifestSha256: manifestFetch.sha256,
    networkSha256: networkFetch.sha256,
    manifestByteLength: manifestFetch.bytes.byteLength,
    networkByteLength: networkFetch.bytes.byteLength,
    manifest,
    network,
    manifestRawText: manifestFetch.text,
    networkRawText: networkFetch.text,
    pinnedAt,
    approvedByUser: true,
    ...(manifestFetch.redirectedCrossOrigin || networkFetch.redirectedCrossOrigin
      ? { redirectedFromOrigin: target.origin }
      : {}),
  };
}

/**
 * Re-verifies raw bytes of a pinned peer artifact before reuse (Anti-TOCTOU).
 * Detects 1-byte tampering and silent cross-origin redirects, logging signed evidence.
 */
export async function verifyPinnedPeer(params: {
  readonly pinned: PinnedPeerArtifact;
  readonly ledger: SignedAuditLedger;
  readonly fetchImpl?: FetchLike;
  readonly allowCrossOriginRedirect?: boolean;
  readonly timeoutMs?: number;
}): Promise<PinVerificationResult> {
  const { pinned, ledger } = params;
  const now = new Date().toISOString();

  const manifestFetch = await fetchRawWithOriginCheck(pinned.manifestUrl, pinned.origin, {
    fetchImpl: params.fetchImpl,
    allowCrossOriginRedirect: params.allowCrossOriginRedirect,
    timeoutMs: params.timeoutMs,
  });

  if (!manifestFetch.ok) {
    if (manifestFetch.kind === 'CROSS_ORIGIN_REDIRECT') {
      await ledger.append({
        type: 'CROSS_ORIGIN_REDIRECT_BLOCKED',
        origin: pinned.origin,
        payload: {
          artifact: 'manifest',
          expected_origin: manifestFetch.expectedOrigin,
          redirected_origin: manifestFetch.redirectedOrigin,
          actual_url: manifestFetch.actualUrl,
        },
      });
      return {
        status: 'CROSS_ORIGIN_REDIRECT',
        expectedOrigin: manifestFetch.expectedOrigin,
        redirectedOrigin: manifestFetch.redirectedOrigin,
        actualUrl: manifestFetch.actualUrl,
        requiresReconsent: true,
        detectedAt: now,
      };
    }
    return {
      status: 'FETCH_ERROR',
      origin: pinned.origin,
      message: manifestFetch.message,
      detectedAt: now,
    };
  }

  const networkFetch = await fetchRawWithOriginCheck(pinned.networkUrl, pinned.origin, {
    fetchImpl: params.fetchImpl,
    allowCrossOriginRedirect: params.allowCrossOriginRedirect,
    timeoutMs: params.timeoutMs,
  });

  if (!networkFetch.ok) {
    if (networkFetch.kind === 'CROSS_ORIGIN_REDIRECT') {
      await ledger.append({
        type: 'CROSS_ORIGIN_REDIRECT_BLOCKED',
        origin: pinned.origin,
        payload: {
          artifact: 'network',
          expected_origin: networkFetch.expectedOrigin,
          redirected_origin: networkFetch.redirectedOrigin,
          actual_url: networkFetch.actualUrl,
        },
      });
      return {
        status: 'CROSS_ORIGIN_REDIRECT',
        expectedOrigin: networkFetch.expectedOrigin,
        redirectedOrigin: networkFetch.redirectedOrigin,
        actualUrl: networkFetch.actualUrl,
        requiresReconsent: true,
        detectedAt: now,
      };
    }
    return {
      status: 'FETCH_ERROR',
      origin: pinned.origin,
      message: networkFetch.message,
      detectedAt: now,
    };
  }

  const diffs: PinDiffSummary[] = [];

  if (manifestFetch.sha256 !== pinned.manifestSha256) {
    const preview = buildTextPreviewDiff(pinned.manifestRawText, manifestFetch.text);
    diffs.push({
      artifact: 'manifest',
      expectedSha256: pinned.manifestSha256,
      actualSha256: manifestFetch.sha256,
      ...preview,
    });
  }

  if (networkFetch.sha256 !== pinned.networkSha256) {
    const preview = buildTextPreviewDiff(pinned.networkRawText, networkFetch.text);
    diffs.push({
      artifact: 'network',
      expectedSha256: pinned.networkSha256,
      actualSha256: networkFetch.sha256,
      ...preview,
    });
  }

  if (diffs.length > 0) {
    await ledger.append({
      type: 'TOCTOU_VIOLATION',
      origin: pinned.origin,
      payload: {
        network_name: pinned.networkName,
        changed_artifacts: diffs.map((d) => d.artifact),
        diffs: diffs.map((d) => ({
          artifact: d.artifact,
          expected_sha256: d.expectedSha256,
          actual_sha256: d.actualSha256,
          first_diff_offset: d.firstDiffOffset,
        })),
      },
    });
    return {
      status: 'TOCTOU_MISMATCH',
      origin: pinned.origin,
      diffs,
      detectedAt: now,
    };
  }

  await ledger.append({
    type: 'PEER_REVERIFIED',
    origin: pinned.origin,
    payload: {
      network_name: pinned.networkName,
      manifest_sha256: manifestFetch.sha256,
      network_sha256: networkFetch.sha256,
    },
  });

  return {
    status: 'MATCH',
    origin: pinned.origin,
    verifiedAt: now,
  };
}
