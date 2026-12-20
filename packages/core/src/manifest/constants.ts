/**
 * Centralized interoperability constants aligned with cognizant-ai-labs/agentic-web
 * and cognizant-ai-lab/nsdeploy. Updating spec defaults happens in ONE file here.
 */
export const OTARI_HOSTED_BASE_URL = 'https://api.otari.ai/api/v1';
export const OTARI_EU_BASE_URL = 'https://eu.api.otari.ai/api/v1';
export const OTARI_RECOMMENDED_MODEL = 'alibaba/qwen3.8-flash';

export const NSDEPLOY_WORKER_CSP =
  "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

export const NSDEPLOY_BYOK_AUTH_HEADER = 'X-Nsdeploy-BYOK-Authorization';
export const NSDEPLOY_BYOK_MODEL_HEADER = 'X-Nsdeploy-BYOK-Model';
export const NSDEPLOY_LLM_ROUTE_HEADER = 'X-Nsdeploy-LLM-Route';

export const PUBLIC_AGENT_FIXED_PATHS = [
  '/agent-manifest.json',
  '/links.json',
  '/agent-mcp.json',
  '/.well-known/nsdeploy.json',
  '/.well-known/nsdeploy-agent.json',
] as const;

export const MVP_SPEC_PROFILES = ['0.2', '0.3'] as const;
