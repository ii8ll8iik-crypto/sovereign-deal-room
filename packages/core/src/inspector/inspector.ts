import {
  parsePinnedOrigin,
  type AgentManifest,
  type NetworkDefinition,
  type PinnedOrigin,
  type Sha256Hex,
} from '../types/index.js';
import { sha256Hex } from '../crypto/index.js';
import {
  SpecValidationError,
  parseAgentManifest,
  parseLinksFile,
  parseNetworkDefinition,
  resolveManifestHoconUrl,
  resolvePeerNetworkUrl,
} from '../manifest/index.js';
import type { FetchLike } from '../pinning/index.js';
import { detectPromptInjection } from '../sly-vault/index.js';

export type ConformanceStatus = 'PASS' | 'WARN' | 'FAIL' | 'SKIP';

export interface ConformanceCheckItem {
  readonly id: string;
  readonly label: string;
  readonly specRef: string;
  readonly status: ConformanceStatus;
  readonly detail: string;
}

export interface PeerInspectionReport {
  readonly inputUrl: string;
  readonly resolutionMode: 'exact_network_url' | 'origin_discovery';
  readonly origin: PinnedOrigin | null;
  readonly siteBaseUrl: string | null;
  readonly manifestUrl: string | null;
  readonly networkUrl: string | null;
  readonly networkName: string | null;
  readonly manifestSha256: Sha256Hex | null;
  readonly networkSha256: Sha256Hex | null;
  readonly overallStatus: 'PASS' | 'WARN' | 'FAIL';
  readonly score: {
    readonly pass: number;
    readonly warn: number;
    readonly fail: number;
    readonly skip: number;
  };
  readonly checks: readonly ConformanceCheckItem[];
  readonly detectedAgents: readonly string[];
  readonly hasDeclaredRouterMetadata: boolean;
  readonly hasPromptInjectionSignals: boolean;
  readonly manifest?: AgentManifest;
  readonly network?: NetworkDefinition;
  readonly inspectedAt: string;
}

function isCorsPermissive(headerValue: string | null, callerOrigin?: string): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (trimmed === '*') return true;
  if (callerOrigin && trimmed === callerOrigin) return true;
  return false;
}

function deriveOverallStatus(checks: readonly ConformanceCheckItem[]): {
  readonly overallStatus: 'PASS' | 'WARN' | 'FAIL';
  readonly score: PeerInspectionReport['score'];
} {
  let pass = 0;
  let warn = 0;
  let fail = 0;
  let skip = 0;

  for (const c of checks) {
    if (c.status === 'PASS') pass += 1;
    else if (c.status === 'WARN') warn += 1;
    else if (c.status === 'FAIL') fail += 1;
    else skip += 1;
  }

  const overallStatus = fail > 0 ? 'FAIL' : warn > 0 ? 'WARN' : 'PASS';
  return { overallStatus, score: { pass, warn, fail, skip } };
}

/**
 * Inspects any external agentic website URL against MVP Profile 0.3 & §6 checks.
 * Accepts either an exact `<site_base>/<network_name>` URL or a bare site origin.
 */
export async function inspectPeerUrl(params: {
  readonly targetUrl: string;
  readonly callerOrigin?: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
}): Promise<PeerInspectionReport> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const timeoutMs = params.timeoutMs ?? 12_000;
  const inspectedAt = new Date().toISOString();
  const checks: ConformanceCheckItem[] = [];

  const finalize = (extra: {
    readonly resolutionMode: 'exact_network_url' | 'origin_discovery';
    readonly origin: PinnedOrigin | null;
    readonly siteBaseUrl: string | null;
    readonly manifestUrl: string | null;
    readonly networkUrl: string | null;
    readonly networkName: string | null;
    readonly manifestSha256: Sha256Hex | null;
    readonly networkSha256: Sha256Hex | null;
    readonly detectedAgents: readonly string[];
    readonly hasDeclaredRouterMetadata: boolean;
    readonly hasPromptInjectionSignals: boolean;
    readonly manifest?: AgentManifest;
    readonly network?: NetworkDefinition;
  }): PeerInspectionReport => {
    const { overallStatus, score } = deriveOverallStatus(checks);
    return {
      inputUrl: params.targetUrl,
      overallStatus,
      score,
      checks,
      inspectedAt,
      ...extra,
    };
  };

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(params.targetUrl.trim());
  } catch {
    checks.push({
      id: 'url_protocol',
      label: 'Valid HTTPS URL',
      specRef: 'MVP 0.3 §3.2.1',
      status: 'FAIL',
      detail: `Malformed URL "${params.targetUrl}".`,
    });
    return finalize({
      resolutionMode: 'exact_network_url',
      origin: null,
      siteBaseUrl: null,
      manifestUrl: null,
      networkUrl: null,
      networkName: null,
      manifestSha256: null,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata: false,
      hasPromptInjectionSignals: false,
    });
  }

  let origin: PinnedOrigin;
  try {
    origin = parsePinnedOrigin(parsedUrl.origin);
    checks.push({
      id: 'url_protocol',
      label: 'Valid HTTPS URL',
      specRef: 'MVP 0.3 §3.2.1',
      status: 'PASS',
      detail: `Origin "${origin}" uses permitted transport.`,
    });
  } catch (err) {
    checks.push({
      id: 'url_protocol',
      label: 'Valid HTTPS URL',
      specRef: 'MVP 0.3 §3.2.1',
      status: 'FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
    return finalize({
      resolutionMode: 'exact_network_url',
      origin: null,
      siteBaseUrl: null,
      manifestUrl: null,
      networkUrl: null,
      networkName: null,
      manifestSha256: null,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata: false,
      hasPromptInjectionSignals: false,
    });
  }

  const hasTrailingSlash = parsedUrl.pathname.endsWith('/');
  const trimmedPath = parsedUrl.pathname.replace(/\/+$/, '');
  const isBareOrigin = trimmedPath === '';
  const isSubpathSiteBase = !isBareOrigin && hasTrailingSlash;
  let resolutionMode: 'exact_network_url' | 'origin_discovery' =
    isBareOrigin || isSubpathSiteBase ? 'origin_discovery' : 'exact_network_url';

  let siteBaseUrl = origin as string;
  let manifestUrl = `${siteBaseUrl}/agent-manifest.json`;
  let requestedNetworkName: string | null = null;

  if (isSubpathSiteBase) {
    siteBaseUrl = `${origin}${trimmedPath}`;
    manifestUrl = `${siteBaseUrl}/agent-manifest.json`;
  } else if (!isBareOrigin) {
    const resolved = resolvePeerNetworkUrl(parsedUrl.toString());
    siteBaseUrl = resolved.siteBaseUrl;
    manifestUrl = resolved.manifestUrl;
    requestedNetworkName = resolved.networkName;
  }

  const timedFetch = async (url: string): Promise<Response> => {
    const controller = new AbortController();
    const timer: ReturnType<typeof setTimeout> = setTimeout(
      () => controller.abort(),
      timeoutMs,
    );
    try {
      return await fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'follow',
        cache: 'no-store',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  // Fetch agent-manifest.json (with subpath 404 discovery fallback for Inspector UX only;
  // strict MVP Profile 0.3 §3.2.1 behavior in pinner.ts remains unchanged).
  let usedSubpathFallback = false;
  let manifestRes: Response;
  try {
    manifestRes = await timedFetch(manifestUrl);
  } catch (err) {
    checks.push({
      id: 'manifest_fetch',
      label: 'Fetch agent-manifest.json',
      specRef: 'MVP 0.3 §3.3',
      status: 'FAIL',
      detail: `Network/CORS failure fetching ${manifestUrl}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl: null,
      networkName: requestedNetworkName,
      manifestSha256: null,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata: false,
      hasPromptInjectionSignals: false,
    });
  }

  if (manifestRes.status === 404 && resolutionMode === 'exact_network_url' && !isBareOrigin) {
    const subpathSiteBase = `${origin}${trimmedPath}`;
    const subpathManifestUrl = `${subpathSiteBase}/agent-manifest.json`;
    try {
      const retryRes = await timedFetch(subpathManifestUrl);
      if (retryRes.ok) {
        manifestRes = retryRes;
        siteBaseUrl = subpathSiteBase;
        manifestUrl = subpathManifestUrl;
        requestedNetworkName = null;
        resolutionMode = 'origin_discovery';
        usedSubpathFallback = true;
      }
    } catch {
      // Preserve the original 404 failure if fallback probe errors
    }
  }

  if (!manifestRes.ok) {
    checks.push({
      id: 'manifest_fetch',
      label: 'Fetch agent-manifest.json',
      specRef: 'MVP 0.3 §3.3',
      status: 'FAIL',
      detail: `HTTP ${manifestRes.status} from ${manifestUrl}.`,
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl: null,
      networkName: requestedNetworkName,
      manifestSha256: null,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata: false,
      hasPromptInjectionSignals: false,
    });
  }

  const manifestCors = manifestRes.headers.get('access-control-allow-origin');
  const manifestBrowserCorsVerified = !manifestCors && manifestRes.type === 'cors';
  checks.push({
    id: 'manifest_cors',
    label: 'Manifest CORS header',
    specRef: 'MVP 0.3 §§3.3–3.4',
    status:
      manifestBrowserCorsVerified || isCorsPermissive(manifestCors, params.callerOrigin)
        ? 'PASS'
        : 'FAIL',
    detail: manifestCors
      ? `Access-Control-Allow-Origin: ${manifestCors}`
      : manifestBrowserCorsVerified
        ? 'Verified by browser Fetch CORS enforcement (response.type === "cors").'
        : 'Missing Access-Control-Allow-Origin header.',
  });

  const manifestBytes = new Uint8Array(await manifestRes.arrayBuffer());
  const manifestSha256 = await sha256Hex(manifestBytes);
  const manifestFinalOrigin = manifestRes.url
    ? parsePinnedOrigin(manifestRes.url)
    : origin;
  let redirectedCrossOrigin = manifestFinalOrigin !== origin;

  let manifest: AgentManifest;
  try {
    const manifestJson: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes));
    manifest = parseAgentManifest(manifestJson);
    checks.push({
      id: 'manifest_schema',
      label: 'Manifest schema conformance',
      specRef: 'MVP 0.3 §3.3',
      status: 'PASS',
      detail: `Valid manifest declaring ${manifest.networks.length} network(s).`,
    });
  } catch (err) {
    checks.push({
      id: 'manifest_schema',
      label: 'Manifest schema conformance',
      specRef: 'MVP 0.3 §3.3',
      status: 'FAIL',
      detail: err instanceof SpecValidationError ? err.issues.join('; ') : String(err),
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl: null,
      networkName: requestedNetworkName,
      manifestSha256,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata: false,
      hasPromptInjectionSignals: false,
    });
  }

  const hasDeclaredRouterMetadata = Boolean(manifest.llm_router);
  checks.push({
    id: 'router_override_notice',
    label: 'Caller router sovereignty',
    specRef: 'MVP 0.3 §4',
    status: 'PASS',
    detail: hasDeclaredRouterMetadata
      ? `Peer declares informational llm_router (${manifest.llm_router!.base_url}); caller runtime will NOT let it override user key/router.`
      : 'No peer llm_router override metadata declared.',
  });

  checks.push({
    id: 'peer_policy_declared',
    label: 'Peer policy / allowlist metadata',
    specRef: 'MVP 0.3 §3.3',
    status: manifest.peer_policy || manifest.allowed_peers ? 'PASS' : 'WARN',
    detail: manifest.peer_policy
      ? `peer_policy.mode="${manifest.peer_policy.mode}", allowed_peers=${manifest.allowed_peers?.length ?? 0}.`
      : manifest.allowed_peers
        ? `allowed_peers=${manifest.allowed_peers.length} (peer_policy omitted).`
        : 'Neither peer_policy nor allowed_peers declared.',
  });

  const selectedEntry = requestedNetworkName
    ? manifest.networks.find((n) => n.name === requestedNetworkName)
    : manifest.networks[0];

  if (!selectedEntry) {
    checks.push({
      id: 'network_exact_match',
      label: 'Exact network name resolution',
      specRef: 'MVP 0.3 §3.2.5',
      status: 'FAIL',
      detail: `Requested network "${requestedNetworkName}" not found in manifest.`,
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl: null,
      networkName: requestedNetworkName,
      manifestSha256,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata,
      hasPromptInjectionSignals: false,
      manifest,
    });
  }

  checks.push({
    id: 'network_exact_match',
    label: 'Exact network name resolution',
    specRef: 'MVP 0.3 §3.2.5',
    status: resolutionMode === 'exact_network_url' ? 'PASS' : 'WARN',
    detail:
      resolutionMode === 'exact_network_url'
        ? `Matched exact network "${selectedEntry.name}".`
        : usedSubpathFallback
          ? `Parent manifest returned 404; discovered subpath site base "${siteBaseUrl}" and auto-selected first network "${selectedEntry.name}".`
          : isSubpathSiteBase
            ? `Subpath site base "${siteBaseUrl}/" supplied; auto-selected first network "${selectedEntry.name}" for inspection.`
            : `Bare origin supplied; auto-selected first network "${selectedEntry.name}" for inspection.`,
  });

  const networkUrl = resolveManifestHoconUrl(selectedEntry.hocon, siteBaseUrl);
  let networkRes: Response;
  try {
    networkRes = await timedFetch(networkUrl);
  } catch (err) {
    checks.push({
      id: 'network_fetch_cors',
      label: 'Fetch resolved network JSON',
      specRef: 'MVP 0.3 §3.2.6',
      status: 'FAIL',
      detail: `Failed fetching ${networkUrl}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl,
      networkName: selectedEntry.name,
      manifestSha256,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata,
      hasPromptInjectionSignals: false,
      manifest,
    });
  }

  if (!networkRes.ok) {
    checks.push({
      id: 'network_fetch_cors',
      label: 'Fetch resolved network JSON',
      specRef: 'MVP 0.3 §3.2.6',
      status: 'FAIL',
      detail: `HTTP ${networkRes.status} from ${networkUrl}.`,
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl,
      networkName: selectedEntry.name,
      manifestSha256,
      networkSha256: null,
      detectedAgents: [],
      hasDeclaredRouterMetadata,
      hasPromptInjectionSignals: false,
      manifest,
    });
  }

  const netCors = networkRes.headers.get('access-control-allow-origin');
  const netBrowserCorsVerified = !netCors && networkRes.type === 'cors';
  checks.push({
    id: 'network_fetch_cors',
    label: 'Network JSON CORS header',
    specRef: 'MVP 0.3 §§3.3–3.4',
    status:
      netBrowserCorsVerified || isCorsPermissive(netCors, params.callerOrigin)
        ? 'PASS'
        : 'FAIL',
    detail: netCors
      ? `Access-Control-Allow-Origin: ${netCors}`
      : netBrowserCorsVerified
        ? 'Verified by browser Fetch CORS enforcement (response.type === "cors").'
        : 'Missing Access-Control-Allow-Origin header on network JSON.',
  });

  const networkFinalOrigin = networkRes.url
    ? parsePinnedOrigin(networkRes.url)
    : origin;
  if (networkFinalOrigin !== origin) {
    redirectedCrossOrigin = true;
  }

  checks.push({
    id: 'redirect_hygiene',
    label: 'Same-origin redirect check',
    specRef: 'MVP 0.3 §§3.2.6 & 5',
    status: redirectedCrossOrigin ? 'WARN' : 'PASS',
    detail: redirectedCrossOrigin
      ? `Cross-origin redirect detected (requires fresh user re-consent).`
      : 'Artifacts remained on pinned origin.',
  });

  const networkBytes = new Uint8Array(await networkRes.arrayBuffer());
  const networkSha256 = await sha256Hex(networkBytes);

  let network: NetworkDefinition;
  try {
    const netJson: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(networkBytes));
    network = parseNetworkDefinition(netJson, selectedEntry.front_man, {
      strictPortable: true,
      ...(manifest.actions?.agentTools
        ? { registeredActionTools: manifest.actions.agentTools }
        : {}),
    });
    checks.push({
      id: 'network_schema',
      label: 'Portable Neuro SAN network schema',
      specRef: 'MVP 0.3 §§2.1 & 3.1',
      status: 'PASS',
      detail: `Valid portable JSON network with ${network.tools.length} agent(s), front_man="${selectedEntry.front_man}".`,
    });
  } catch (err) {
    checks.push({
      id: 'network_schema',
      label: 'Portable Neuro SAN network schema',
      specRef: 'MVP 0.3 §§2.1 & 3.1',
      status: 'FAIL',
      detail: err instanceof SpecValidationError ? err.issues.join('; ') : String(err),
    });
    return finalize({
      resolutionMode,
      origin,
      siteBaseUrl,
      manifestUrl,
      networkUrl,
      networkName: selectedEntry.name,
      manifestSha256,
      networkSha256,
      detectedAgents: [],
      hasDeclaredRouterMetadata,
      hasPromptInjectionSignals: false,
      manifest,
    });
  }

  const detectedAgents = network.tools.map((t) => t.name);
  checks.push({
    id: 'two_agent_check',
    label: 'Multi-agent graph check',
    specRef: 'MVP 0.3 §6',
    status: network.tools.length >= 2 ? 'PASS' : 'WARN',
    detail:
      network.tools.length >= 2
        ? `Network defines ${network.tools.length} agents (${detectedAgents.join(', ')}).`
        : `Single-agent network (${detectedAgents[0]}); §6 recommends publishing a 2-agent network.`,
  });

  const allCodedTools = network.tools.flatMap((t) => t.coded_tools ?? []);
  const missingSriTools = allCodedTools.filter((ct) => !ct.integrity);
  checks.push({
    id: 'coded_tools_sri',
    label: 'Coded tools SHA-384 SRI pinning',
    specRef: 'MVP 0.3 §5',
    status: missingSriTools.length > 0 ? 'WARN' : 'PASS',
    detail:
      allCodedTools.length === 0
        ? 'Declarative data-only network (no coded_tools declared).'
        : missingSriTools.length === 0
          ? `All ${allCodedTools.length} coded tool(s) supply SHA-384 SRI digests.`
          : `${missingSriTools.length} coded tool(s) omit optional SRI digest: ${missingSriTools.map((c) => c.name).join(', ')}.`,
  });

  const injectionHits: string[] = [];
  for (const agent of network.tools) {
    const combined = `${agent.function?.description ?? ''}\n${agent.instructions ?? ''}`;
    const scan = detectPromptInjection(combined);
    if (scan.detected) {
      injectionHits.push(`${agent.name}: [${scan.matchedPatterns.join(', ')}]`);
    }
  }
  const hasPromptInjectionSignals = injectionHits.length > 0;
  checks.push({
    id: 'prompt_injection_scan',
    label: 'Untrusted instruction security scan',
    specRef: 'MVP 0.3 §5',
    status: hasPromptInjectionSignals ? 'WARN' : 'PASS',
    detail: hasPromptInjectionSignals
      ? `Suspicious instruction pattern(s) found — run under sly_data containment: ${injectionHits.join(' | ')}`
      : 'No known prompt-injection signatures detected in published instructions.',
  });

  // Optional links.json probe
  try {
    const linksRes = await timedFetch(`${siteBaseUrl}/links.json`);
    if (linksRes.ok) {
      const linksJson: unknown = await linksRes.json();
      parseLinksFile(linksJson);
      checks.push({
        id: 'optional_links_probe',
        label: 'Optional links.json check',
        specRef: 'MVP 0.3 §3.3',
        status: 'PASS',
        detail: 'Valid links.json (version 1) published.',
      });
    } else {
      checks.push({
        id: 'optional_links_probe',
        label: 'Optional links.json check',
        specRef: 'MVP 0.3 §3.3',
        status: 'SKIP',
        detail: `Optional links.json not published (HTTP ${linksRes.status}).`,
      });
    }
  } catch {
    checks.push({
      id: 'optional_links_probe',
      label: 'Optional links.json check',
      specRef: 'MVP 0.3 §3.3',
      status: 'SKIP',
      detail: 'Optional links.json unavailable.',
    });
  }

  checks.push({
    id: 'raw_sha256_fingerprint',
    label: 'Content-addressed SHA-256 pinning ready',
    specRef: 'Pillar 3 (TOCTOU Guard)',
    status: 'PASS',
    detail: `manifest=${manifestSha256.slice(0, 12)}…, network=${networkSha256.slice(0, 12)}…`,
  });

  return finalize({
    resolutionMode,
    origin,
    siteBaseUrl,
    manifestUrl,
    networkUrl,
    networkName: selectedEntry.name,
    manifestSha256,
    networkSha256,
    detectedAgents,
    hasDeclaredRouterMetadata,
    hasPromptInjectionSignals,
    manifest,
    network,
  });
}
