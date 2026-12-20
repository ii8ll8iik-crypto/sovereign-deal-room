import type { PinnedOrigin, Sha256Hex, Sha384Sri } from './brands.js';

export interface ManifestNetworkEntry {
  readonly name: string;
  readonly front_man: string;
  readonly hocon: string;
  readonly description: string;
}

export interface PeerPolicy {
  readonly allowed_origins: readonly string[];
}

export interface AgentManifest {
  readonly spec_version: '0.3';
  readonly site_name: string;
  readonly networks: readonly ManifestNetworkEntry[];
  readonly peer_policy?: PeerPolicy;
}

export interface CodedToolSpec {
  readonly name: string;
  readonly description: string;
  readonly script_url: string;
  readonly integrity: Sha384Sri;
  readonly timeout_ms?: number;
}

export interface AgentNodeSpec {
  readonly name: string;
  readonly role: string;
  readonly instructions: string;
  readonly tools?: readonly string[];
  readonly coded_tools?: readonly CodedToolSpec[];
  readonly allow_self_reentry?: boolean;
}

export interface NetworkDefinition {
  readonly name: string;
  readonly version: string;
  readonly front_man: string;
  readonly max_hops?: number;
  readonly timeout_ms?: number;
  readonly agents: readonly AgentNodeSpec[];
}

export interface LinksFile {
  readonly version: 1;
  readonly networks: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/**
 * Load-bearing proof that a peer's raw bytes were fetched, validated,
 * hashed via SHA-256, and pinned to an exact origin.
 * The Arbiter refuses any offer lacking a valid PinnedPeerArtifact.
 */
export interface PinnedPeerArtifact {
  readonly origin: PinnedOrigin;
  readonly manifestUrl: string;
  readonly networkUrl: string;
  readonly manifestSha256: Sha256Hex;
  readonly networkSha256: Sha256Hex;
  readonly manifestByteLength: number;
  readonly networkByteLength: number;
  readonly manifest: AgentManifest;
  readonly network: NetworkDefinition;
  readonly pinnedAt: string;
  readonly approvedByUser: boolean;
}

export interface PinDiffSummary {
  readonly artifact: 'manifest' | 'network';
  readonly expectedSha256: Sha256Hex;
  readonly actualSha256: Sha256Hex;
  readonly previewDiff?: string;
}

export type PinVerificationResult =
  | {
      readonly status: 'MATCH';
      readonly origin: PinnedOrigin;
      readonly verifiedAt: string;
    }
  | {
      readonly status: 'TOCTOU_MISMATCH';
      readonly origin: PinnedOrigin;
      readonly diffs: readonly PinDiffSummary[];
      readonly detectedAt: string;
    }
  | {
      readonly status: 'CROSS_ORIGIN_REDIRECT';
      readonly expectedOrigin: PinnedOrigin;
      readonly actualUrl: string;
      readonly detectedAt: string;
    }
  | {
      readonly status: 'FETCH_ERROR';
      readonly origin: PinnedOrigin;
      readonly message: string;
      readonly detectedAt: string;
    };
