/**
 * Sovereign Deal Room — Public Browser Runtime Entry (MVP Profile 0.3)
 * Loads and validates the site's published manifest, resolved network JSON,
 * and registered local site actions directly inside standard web browsers.
 */
export const RUNTIME_VERSION = '0.1.0';
export const SPEC_PROFILE = '0.3';

export async function loadPublishedDealRoom(baseUrl = window.location.origin) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const manifestRes = await fetch(`${cleanBase}/agent-manifest.json`, {
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!manifestRes.ok) {
    throw new Error(`Failed to load agent-manifest.json (HTTP ${manifestRes.status})`);
  }
  const manifest = await manifestRes.json();
  const entry = manifest.networks?.[0];
  if (!entry) {
    throw new Error('Manifest declares no networks.');
  }
  const networkUrl = new URL(entry.hocon, `${cleanBase}/`).toString();
  const netRes = await fetch(networkUrl, { credentials: 'omit', cache: 'no-store' });
  if (!netRes.ok) {
    throw new Error(`Failed to load network definition (HTTP ${netRes.status})`);
  }
  const network = await netRes.json();
  return { manifest, network, entry };
}

export function getRegisteredSiteActions() {
  return [
    {
      name: 'get_deal_room_state',
      effect: 'read',
      description: 'Reads non-secret mandate terms, pinned peer digests, and offer evaluations.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'commit_binding_order',
      effect: 'irreversible',
      description:
        'Dispatches a binding purchase order to the winning pinned peer with an Idempotency-Key after mandatory user confirmation.',
      inputSchema: {
        type: 'object',
        properties: {
          offerId: { type: 'string' },
          idempotencyKey: { type: 'string' },
        },
        required: ['offerId', 'idempotencyKey'],
      },
    },
  ];
}
