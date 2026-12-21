import { z } from 'zod';
import {
  parsePinnedOrigin,
  type AgentManifest,
  type AgentNodeSpec,
  type LinksFile,
  type ManifestActionsConfig,
  type ManifestNetworkEntry,
  type NetworkDefinition,
  type PeerPolicy,
  type ResolvedPeerTarget,
  type ToolReference,
} from '../types/index.js';

export class SpecValidationError extends Error {
  public readonly artifact: 'peer_url' | 'manifest' | 'network' | 'links';
  public readonly issues: readonly string[];

  public constructor(
    artifact: 'peer_url' | 'manifest' | 'network' | 'links',
    issues: readonly string[],
  ) {
    super(`MVP Profile 0.3 ${artifact} validation failed: ${issues.join('; ')}`);
    this.name = 'SpecValidationError';
    this.artifact = artifact;
    this.issues = [...issues];
  }
}

const ManifestNetworkEntrySchema = z.object({
  name: z.string().min(1),
  front_man: z.string().min(1),
  hocon: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  sample_queries: z.array(z.string()).optional(),
});

const LlmRouterSchema = z.object({
  base_url: z.string().min(1),
  mock: z.boolean().optional(),
  byok_router: z.string().optional(),
  publisher_funded: z.boolean().optional(),
});

const PeerPolicySchema = z.object({
  mode: z.string().min(1).optional(),
  deny_origins: z.array(z.string()).optional(),
  note: z.string().optional(),
  allowed_origins: z.array(z.string()).optional(),
});

const ActionsSchema = z.object({
  version: z.literal(1),
  bridge: z.string().optional(),
  pages: z.array(z.string()).optional(),
  hostPage: z.boolean().optional(),
  modules: z.array(z.string()).optional(),
  callerOrigins: z.array(z.string()).optional(),
  catalog: z.string().optional(),
  module: z.string().optional(),
  agentTools: z.array(z.string()).optional(),
});

const AgentManifestSchema = z.object({
  brand: z.string().optional(),
  spec_version: z.string().optional(),
  site_name: z.string().optional(),
  networks: z.array(ManifestNetworkEntrySchema).min(1),
  llm_router: LlmRouterSchema.optional(),
  allowed_peers: z.array(z.string()).optional(),
  peer_policy: PeerPolicySchema.optional(),
  agent_mcp: z.record(z.string(), z.unknown()).optional(),
  theme: z.record(z.string(), z.unknown()).optional(),
  linking: z.record(z.string(), z.unknown()).optional(),
  deployment: z.record(z.string(), z.unknown()).optional(),
  welcome: z.record(z.string(), z.unknown()).optional(),
  actions: ActionsSchema.optional(),
});

const McpToolDescriptorSchema = z.object({
  url: z.string().url(),
  tools: z.array(z.string()).optional(),
});

const CodedToolSpecSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  script_url: z.string().min(1),
  integrity: z.string().optional(),
  timeout_ms: z.number().int().positive().optional(),
});

const AgentNodeSchema = z
  .object({
    name: z.string().min(1),
    function: z
      .object({
        description: z.string().min(1),
        parameters: z.record(z.string(), z.unknown()).optional(),
        returns: z.record(z.string(), z.unknown()).optional(),
      })
      .optional(),
    instructions: z.string().optional(),
    tools: z.array(z.union([z.string(), McpToolDescriptorSchema])).optional(),
    llm_config: z.record(z.string(), z.unknown()).optional(),
    class: z.string().optional(),
    toolbox: z.string().min(1).optional(),
    allow: z.record(z.string(), z.unknown()).optional(),
    coded_tools: z.array(CodedToolSpecSchema).optional(),
  })
  .refine((node) => Boolean(node.toolbox || node.function), {
    message: 'Agent entries must define function.description unless declared as a toolbox tool.',
  });

const NetworkDefinitionSchema = z.object({
  metadata: z.record(z.string(), z.unknown()).optional(),
  llm_config: z.record(z.string(), z.unknown()).optional(),
  max_steps: z.number().int().positive().optional(),
  max_execution_seconds: z.number().positive().optional(),
  commondefs: z.record(z.string(), z.unknown()).optional(),
  link_slots: z.record(z.string(), z.unknown()).optional(),
  link_labels: z.record(z.string(), z.string()).optional(),
  cruse: z.record(z.string(), z.unknown()).optional(),
  tools: z.array(AgentNodeSchema).min(1),
});

const LinksFileSchema = z.object({
  version: z.literal(1),
  networks: z.record(z.string(), z.record(z.string(), z.string().url())),
});

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
    return `${path}: ${issue.message}`;
  });
}

/**
 * Resolves a peer-network URL per MVP Profile 0.3 §3.2.1:
 *   https://peer.example/agents/transit
 *     -> siteBaseUrl = https://peer.example/agents
 *     -> manifestUrl = https://peer.example/agents/agent-manifest.json
 *     -> networkName = transit
 */
export function resolvePeerNetworkUrl(rawUrl: string): ResolvedPeerTarget {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SpecValidationError('peer_url', [`Invalid URL "${rawUrl}".`]);
  }

  let origin;
  try {
    origin = parsePinnedOrigin(parsed.origin);
  } catch (err) {
    throw new SpecValidationError('peer_url', [
      err instanceof Error ? err.message : String(err),
    ]);
  }

  const trimmedPath = parsed.pathname.replace(/\/+$/, '');
  const lastSlash = trimmedPath.lastIndexOf('/');
  const rawName = lastSlash >= 0 ? trimmedPath.slice(lastSlash + 1) : '';

  if (!rawName) {
    throw new SpecValidationError('peer_url', [
      'Peer network URL must end with "/<network_name>" per MVP Profile 0.3 §3.2.1.',
    ]);
  }

  let networkName: string;
  try {
    networkName = decodeURIComponent(rawName);
  } catch {
    throw new SpecValidationError('peer_url', ['Malformed percent-encoding in network name.']);
  }

  const basePath = lastSlash > 0 ? trimmedPath.slice(0, lastSlash) : '';
  const siteBaseUrl = `${origin}${basePath}`;
  const manifestUrl = `${siteBaseUrl}/agent-manifest.json`;

  return {
    peerNetworkUrl: `${siteBaseUrl}/${encodeURIComponent(networkName)}`,
    siteBaseUrl,
    origin,
    networkName,
    manifestUrl,
  };
}

/**
 * Resolves manifest `hocon` relative ("./foo.json"), root-relative ("/foo.json"),
 * or absolute URL against the peer site base URL.
 */
export function resolveManifestHoconUrl(hoconRef: string, siteBaseUrl: string): string {
  const baseWithSlash = siteBaseUrl.endsWith('/') ? siteBaseUrl : `${siteBaseUrl}/`;
  const resolved = new URL(hoconRef, baseWithSlash);
  if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
    throw new SpecValidationError('manifest', [
      `Unsupported protocol "${resolved.protocol}" in hocon reference "${hoconRef}".`,
    ]);
  }
  return resolved.toString();
}

export function parseAgentManifest(rawJson: unknown): AgentManifest {
  const parsed = AgentManifestSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new SpecValidationError('manifest', formatZodIssues(parsed.error));
  }

  const d = parsed.data;

  // Enforce unique network names within a site manifest
  const seenNames = new Set<string>();
  const networks: ManifestNetworkEntry[] = [];
  for (const entry of d.networks) {
    if (seenNames.has(entry.name)) {
      throw new SpecValidationError('manifest', [
        `Duplicate network name "${entry.name}" in agent-manifest.json.`,
      ]);
    }
    seenNames.add(entry.name);
    networks.push(entry);
  }

  const peerPolicy: PeerPolicy | undefined = d.peer_policy
    ? {
        mode: d.peer_policy.mode ?? (d.peer_policy.allowed_origins ? 'allowlist' : 'open'),
        deny_origins: d.peer_policy.deny_origins ?? [],
        ...(d.peer_policy.note !== undefined ? { note: d.peer_policy.note } : {}),
        ...(d.peer_policy.allowed_origins !== undefined
          ? { allowed_origins: d.peer_policy.allowed_origins }
          : {}),
      }
    : undefined;

  const actions: ManifestActionsConfig | undefined = d.actions;

  return {
    ...(d.brand !== undefined ? { brand: d.brand } : {}),
    ...(d.spec_version !== undefined ? { spec_version: d.spec_version } : {}),
    ...(d.site_name !== undefined ? { site_name: d.site_name } : {}),
    networks,
    ...(d.llm_router !== undefined ? { llm_router: d.llm_router } : {}),
    ...(d.allowed_peers !== undefined ? { allowed_peers: d.allowed_peers } : {}),
    ...(peerPolicy !== undefined ? { peer_policy: peerPolicy } : {}),
    ...(d.agent_mcp !== undefined ? { agent_mcp: d.agent_mcp } : {}),
    ...(d.theme !== undefined ? { theme: d.theme } : {}),
    ...(d.linking !== undefined ? { linking: d.linking } : {}),
    ...(d.deployment !== undefined ? { deployment: d.deployment } : {}),
    ...(d.welcome !== undefined ? { welcome: d.welcome } : {}),
    ...(actions !== undefined ? { actions } : {}),
  };
}

/**
 * Validates a Neuro SAN HOCON-as-JSON network definition per MVP Profile 0.3 §2.1 & §3.1:
 * - rejects duplicate agent names
 * - rejects missing front_man
 * - rejects broken local agent references
 * - rejects server-side executable `class` definitions in strict portable mode
 */
export function parseNetworkDefinition(
  rawJson: unknown,
  expectedFrontMan: string,
  options?: {
    readonly strictPortable?: boolean;
    readonly registeredActionTools?: readonly string[];
  },
): NetworkDefinition {
  const strictPortable = options?.strictPortable ?? true;
  const parsed = NetworkDefinitionSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new SpecValidationError('network', formatZodIssues(parsed.error));
  }

  const d = parsed.data;
  const issues: string[] = [];
  const agentNames = new Set<string>();

  for (const agent of d.tools) {
    if (agentNames.has(agent.name)) {
      issues.push(`Duplicate agent name "${agent.name}".`);
    }
    agentNames.add(agent.name);

    if (strictPortable && agent.class && agent.class.trim().length > 0) {
      issues.push(
        `Agent "${agent.name}" declares executable class "${agent.class}", which is not permitted in portable browser networks (MVP 0.3 §3.1).`,
      );
    }
  }

  if (!agentNames.has(expectedFrontMan)) {
    issues.push(
      `Manifest front_man "${expectedFrontMan}" does not exist in network tools[].`,
    );
  }

  const linkSlotNames = new Set(Object.keys(d.link_slots ?? {}));
  const registeredActionToolSet = options?.registeredActionTools
    ? new Set(
        options.registeredActionTools.map((tool) =>
          tool.startsWith("website_") ? tool : `website_${tool}`,
        ),
      )
    : null;

  for (const agent of d.tools) {
    for (const ref of agent.tools ?? []) {
      if (typeof ref !== 'string') {
        // MCP descriptor validated by schema
        continue;
      }
      const isUrl = ref.startsWith('https://') || ref.startsWith('http://');
      const isLocalAgent = agentNames.has(ref);
      const isLinkSlot = linkSlotNames.has(ref);
      const isWebsiteAction =
        /^website_[A-Za-z0-9_]+$/.test(ref) &&
        (registeredActionToolSet === null || registeredActionToolSet.has(ref));
      if (!isUrl && !isLocalAgent && !isLinkSlot && !isWebsiteAction) {
        issues.push(
          `Agent "${agent.name}" references unknown tool/agent "${ref}".`,
        );
      }
    }
  }

  if (issues.length > 0) {
    throw new SpecValidationError('network', issues);
  }

  const tools: AgentNodeSpec[] = d.tools.map((a) => ({
    name: a.name,
    function: a.function,
    ...(a.instructions !== undefined ? { instructions: a.instructions } : {}),
    ...(a.tools !== undefined ? { tools: a.tools as readonly ToolReference[] } : {}),
    ...(a.llm_config !== undefined ? { llm_config: a.llm_config } : {}),
    ...(a.class !== undefined ? { class: a.class } : {}),
    ...(a.allow !== undefined ? { allow: a.allow } : {}),
    ...(a.coded_tools !== undefined
      ? {
          coded_tools: a.coded_tools.map((ct) => ({
            name: ct.name,
            description: ct.description,
            script_url: ct.script_url,
            ...(ct.integrity !== undefined ? { integrity: ct.integrity as `sha384-${string}` as never } : {}),
            ...(ct.timeout_ms !== undefined ? { timeout_ms: ct.timeout_ms } : {}),
          })),
        }
      : {}),
  }));

  return {
    ...(d.metadata !== undefined ? { metadata: d.metadata } : {}),
    ...(d.llm_config !== undefined ? { llm_config: d.llm_config } : {}),
    ...(d.max_steps !== undefined ? { max_steps: d.max_steps } : {}),
    ...(d.max_execution_seconds !== undefined
      ? { max_execution_seconds: d.max_execution_seconds }
      : {}),
    ...(d.commondefs !== undefined ? { commondefs: d.commondefs } : {}),
    ...(d.link_slots !== undefined ? { link_slots: d.link_slots } : {}),
    ...(d.link_labels !== undefined ? { link_labels: d.link_labels } : {}),
    ...(d.cruse !== undefined ? { cruse: d.cruse } : {}),
    tools,
  };
}

export function parseLinksFile(rawJson: unknown): LinksFile {
  const parsed = LinksFileSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new SpecValidationError('links', formatZodIssues(parsed.error));
  }
  return parsed.data;
}

function normalizeUrlNoTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Checks whether a caller manifest permits contacting `targetUrl`.
 * Enforces exact nsdeploy semantics:
 *  1) `peer_policy.deny_origins` always wins (fail closed).
 *  2) If `peer_policy.mode === "open"`, all non-denied origins are permitted.
 *  3) Otherwise, checks top-level `allowed_peers` (and legacy `peer_policy.allowed_origins`)
 *     using boundary-safe origin or base-path matching (blocks evil.com prefix spoofing).
 */
export function isPeerAllowedByPolicy(
  manifest: AgentManifest,
  targetUrl: string,
): { readonly allowed: boolean; readonly reason: string } {
  let targetParsed: URL;
  try {
    targetParsed = new URL(targetUrl);
  } catch {
    return { allowed: false, reason: `Malformed peer URL "${targetUrl}".` };
  }

  const targetOrigin = targetParsed.origin;
  const targetNormalized = normalizeUrlNoTrailingSlash(targetParsed.toString());

  const denied = manifest.peer_policy?.deny_origins ?? [];
  if (denied.some((d) => normalizeUrlNoTrailingSlash(d) === targetOrigin)) {
    return {
      allowed: false,
      reason: `Origin "${targetOrigin}" is explicitly denied by peer_policy.deny_origins.`,
    };
  }

  if (manifest.peer_policy?.mode === 'open') {
    return { allowed: true, reason: 'Permitted by peer_policy.mode = "open".' };
  }

  const allowEntries = [
    ...(manifest.allowed_peers ?? []),
    ...(manifest.peer_policy?.allowed_origins ?? []),
  ];

  for (const rawEntry of allowEntries) {
    const entry = normalizeUrlNoTrailingSlash(rawEntry);
    if (entry === '*') {
      return { allowed: true, reason: 'Permitted by wildcard allow entry.' };
    }
    if (
      entry === targetOrigin ||
      targetNormalized === entry ||
      targetNormalized.startsWith(`${entry}/`)
    ) {
      return {
        allowed: true,
        reason: `Matched allowed peer entry "${entry}".`,
      };
    }
  }

  return {
    allowed: false,
    reason: `Origin "${targetOrigin}" is not listed in allowed_peers.`,
  };
}
