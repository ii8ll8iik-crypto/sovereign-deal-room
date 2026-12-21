import type { PinnedOrigin, Sha256Hex, Sha384Sri } from './brands.js';

export type ActionEffect = 'read' | 'write' | 'irreversible';

export interface ManifestNetworkEntry {
  readonly name: string;
  readonly front_man: string;
  readonly hocon: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly sample_queries?: readonly string[];
}

export interface LlmRouterConfig {
  readonly base_url: string;
  readonly mock?: boolean;
  readonly byok_router?: string;
  readonly publisher_funded?: boolean;
}

export interface PeerPolicy {
  readonly mode: 'open' | 'allowlist' | (string & {});
  readonly deny_origins: readonly string[];
  readonly note?: string;
  /** Optional backward-compat field from early drafts. */
  readonly allowed_origins?: readonly string[];
}

export interface ManifestActionsConfig {
  readonly version: 1;
  readonly bridge?: string;
  readonly pages?: readonly string[];
  readonly hostPage?: boolean;
  readonly modules?: readonly string[];
  readonly callerOrigins?: readonly string[];
  readonly catalog?: string;
  readonly module?: string;
  readonly agentTools?: readonly string[];
}

export interface AgentManifest {
  readonly brand?: string;
  readonly spec_version?: string;
  readonly site_name?: string;
  readonly networks: readonly ManifestNetworkEntry[];
  readonly llm_router?: LlmRouterConfig;
  /** Top-level allowlist used by nsdeploy (supports origins or site base URLs). */
  readonly allowed_peers?: readonly string[];
  readonly peer_policy?: PeerPolicy;
  readonly agent_mcp?: Readonly<Record<string, unknown>>;
  readonly theme?: Readonly<Record<string, unknown>>;
  readonly linking?: Readonly<Record<string, unknown>>;
  readonly deployment?: Readonly<Record<string, unknown>>;
  readonly welcome?: Readonly<Record<string, unknown>>;
  readonly actions?: ManifestActionsConfig;
}

export interface McpToolDescriptor {
  readonly url: string;
  readonly tools?: readonly string[];
}

export type ToolReference = string | McpToolDescriptor;

export interface AgentFunctionSchema {
  readonly description: string;
  readonly parameters?: Readonly<Record<string, unknown>>;
  readonly returns?: Readonly<Record<string, unknown>>;
}

export interface CodedToolSpec {
  readonly name: string;
  readonly description: string;
  readonly script_url: string;
  readonly integrity?: Sha384Sri;
  readonly timeout_ms?: number;
}

/** Neuro SAN HOCON-as-JSON agent or toolbox entry inside top-level `tools`. */
export interface AgentNodeSpec {
  readonly name: string;
  readonly function?: AgentFunctionSchema;
  readonly instructions?: string;
  readonly tools?: readonly ToolReference[];
  readonly llm_config?: Readonly<Record<string, unknown>>;
  readonly class?: string;
  readonly toolbox?: string;
  readonly allow?: Readonly<Record<string, unknown>>;
  readonly coded_tools?: readonly CodedToolSpec[];
}

/** Canonical Neuro SAN resolved network definition (.network.json). */
export interface NetworkDefinition {
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly llm_config?: Readonly<Record<string, unknown>>;
  readonly max_steps?: number;
  readonly max_execution_seconds?: number;
  readonly commondefs?: Readonly<Record<string, unknown>>;
  readonly link_slots?: Readonly<Record<string, unknown>>;
  readonly link_labels?: Readonly<Record<string, string>>;
  readonly cruse?: Readonly<Record<string, unknown>>;
  readonly tools: readonly AgentNodeSpec[];
}

export interface LinksFile {
  readonly version: 1;
  readonly networks: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface ResolvedPeerTarget {
  readonly peerNetworkUrl: string;
  readonly siteBaseUrl: string;
  readonly origin: PinnedOrigin;
  readonly networkName: string;
  readonly manifestUrl: string;
}

export interface PinnedPeerArtifact {
  readonly origin: PinnedOrigin;
  readonly siteBaseUrl: string;
  readonly networkName: string;
  readonly frontMan: string;
  readonly manifestUrl: string;
  readonly networkUrl: string;
  readonly manifestSha256: Sha256Hex;
  readonly networkSha256: Sha256Hex;
  readonly manifestByteLength: number;
  readonly networkByteLength: number;
  readonly manifest: AgentManifest;
  readonly network: NetworkDefinition;
  readonly manifestRawText: string;
  readonly networkRawText: string;
  readonly pinnedAt: string;
  readonly approvedByUser: boolean;
  readonly redirectedFromOrigin?: PinnedOrigin;
}

export interface PinDiffSummary {
  readonly artifact: 'manifest' | 'network';
  readonly expectedSha256: Sha256Hex;
  readonly actualSha256: Sha256Hex;
  readonly firstDiffOffset: number | null;
  readonly previewDiff: string;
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
      readonly redirectedOrigin: PinnedOrigin;
      readonly actualUrl: string;
      readonly requiresReconsent: true;
      readonly detectedAt: string;
    }
  | {
      readonly status: 'FETCH_ERROR';
      readonly origin: PinnedOrigin;
      readonly message: string;
      readonly detectedAt: string;
    };
