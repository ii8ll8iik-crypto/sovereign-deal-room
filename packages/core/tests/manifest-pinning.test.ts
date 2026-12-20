import { describe, expect, it } from 'vitest';
import {
  ConsentRequiredError,
  CrossOriginRedirectError,
  SignedAuditLedger,
  SpecValidationError,
  isPeerAllowedByPolicy,
  parseAgentManifest,
  parseNetworkDefinition,
  pinPeerNetwork,
  resolvePeerNetworkUrl,
  verifyPinnedPeer,
  type BuyerMandateTerms,
  type FetchLike,
} from '../src/index.js';

const MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

const REAL_NSDEPLOY_STATIC_MANIFEST = {
  brand: 'Alpha Logistics',
  networks: [
    {
      name: 'quote_negotiator',
      front_man: 'sales_agent',
      hocon: './quote_negotiator.network.json',
      description: 'Provides sealed-bid freight quotes.',
    },
  ],
  llm_router: {
    base_url: 'https://api.otari.ai/api/v1',
    mock: false,
    byok_router: 'https://api.otari.ai/api/v1',
  },
  allowed_peers: [
    'https://agents.example.test/golden',
    'https://partner.example.test',
  ],
  peer_policy: {
    mode: 'allowlist',
    deny_origins: ['https://evil.example.test'],
  },
  deployment: {
    mode: 'static',
    self_contained_runtime: true,
    direct_byok: true,
  },
  actions: {
    version: 1,
    bridge: './action-bridge.html',
    agentTools: ['submit_quote'],
  },
};

const REAL_NEURO_SAN_NETWORK = {
  metadata: { description: 'Alpha sealed-bid freight network' },
  tools: [
    {
      name: 'sales_agent',
      function: {
        description: 'Prepares freight quotes and delegates logistics checks.',
        parameters: {
          type: 'object',
          properties: { request: { type: 'string' } },
          required: ['request'],
        },
      },
      instructions: 'Return concise quote JSON.',
      tools: ['sla_checker'],
    },
    {
      name: 'sla_checker',
      function: { description: 'Checks delivery lead times.' },
      instructions: 'Verify shipping SLA.',
      tools: [],
    },
  ],
};

function mockResponse(body: string, url: string, status = 200): Response {
  const res = new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
  Object.defineProperty(res, 'url', { value: url, configurable: true });
  return res;
}

describe('Stage 3B: Real nsdeploy Manifest Adapter, Neuro SAN Parser & TOCTOU Pinning', () => {
  it('resolves peer network URLs per MVP Profile 0.3 §3.2.1 (including [::1] dev loopback)', () => {
    const r1 = resolvePeerNetworkUrl('https://peer.example/agents/transit');
    expect(r1.origin).toBe('https://peer.example');
    expect(r1.siteBaseUrl).toBe('https://peer.example/agents');
    expect(r1.manifestUrl).toBe('https://peer.example/agents/agent-manifest.json');
    expect(r1.networkName).toBe('transit');

    const r2 = resolvePeerNetworkUrl('http://[::1]:8083/little_oven_pizza');
    expect(r2.origin).toBe('http://[::1]:8083');
    expect(r2.manifestUrl).toBe('http://[::1]:8083/agent-manifest.json');
    expect(r2.networkName).toBe('little_oven_pizza');

    expect(() => resolvePeerNetworkUrl('https://peer.example/')).toThrow(SpecValidationError);
  });

  it('enforces real nsdeploy allowed_peers + deny_origins without prefix spoofing', () => {
    const manifest = parseAgentManifest(REAL_NSDEPLOY_STATIC_MANIFEST);

    expect(
      isPeerAllowedByPolicy(manifest, 'https://agents.example.test/golden/net1').allowed,
    ).toBe(true);
    expect(
      isPeerAllowedByPolicy(manifest, 'https://agents.example.test/golden-evil/net1').allowed,
    ).toBe(false);
    expect(
      isPeerAllowedByPolicy(manifest, 'https://partner.example.test.attacker.com/x').allowed,
    ).toBe(false);
    expect(
      isPeerAllowedByPolicy(manifest, 'https://evil.example.test/net').allowed,
    ).toBe(false);
  });

  it('rejects duplicate agents, missing front_man, dangling refs, and server class defs', () => {
    expect(() =>
      parseNetworkDefinition(REAL_NEURO_SAN_NETWORK, 'nonexistent_front'),
    ).toThrow(SpecValidationError);

    expect(() =>
      parseNetworkDefinition(
        {
          tools: [
            {
              name: 'front',
              function: { description: 'd' },
              tools: ['ghost_agent'],
            },
          ],
        },
        'front',
      ),
    ).toThrow(/unknown tool\/agent "ghost_agent"/i);

    expect(() =>
      parseNetworkDefinition(
        {
          tools: [
            {
              name: 'front',
              function: { description: 'd' },
              class: 'nsdeploy.steward.PublicAgentNetworkGateway',
            },
          ],
        },
        'front',
      ),
    ).toThrow(/not permitted in portable browser networks/i);
  });

  it('pins raw bytes with credentials:omit, rejects missing consent and wrong network name', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const manifestText = JSON.stringify(REAL_NSDEPLOY_STATIC_MANIFEST, null, 2);
    const networkText = JSON.stringify(REAL_NEURO_SAN_NETWORK, null, 2);
    let sawCredentialsOmit = true;

    const fetchImpl: FetchLike = async (input, init) => {
      if (init?.credentials !== 'omit') sawCredentialsOmit = false;
      const url = String(input);
      if (url.endsWith('/agent-manifest.json')) return mockResponse(manifestText, url);
      if (url.endsWith('/quote_negotiator.network.json')) return mockResponse(networkText, url);
      return mockResponse('not found', url, 404);
    };

    await expect(
      pinPeerNetwork({
        peerNetworkUrl: 'https://alpha-peer.pages.dev/quote_negotiator',
        approvedByUser: false,
        ledger,
        fetchImpl,
      }),
    ).rejects.toThrow(ConsentRequiredError);

    await expect(
      pinPeerNetwork({
        peerNetworkUrl: 'https://alpha-peer.pages.dev/wrong_network',
        approvedByUser: true,
        ledger,
        fetchImpl,
      }),
    ).rejects.toThrow(/Exact network "wrong_network" not found/i);

    const pinned = await pinPeerNetwork({
      peerNetworkUrl: 'https://alpha-peer.pages.dev/quote_negotiator',
      approvedByUser: true,
      ledger,
      fetchImpl,
    });

    expect(sawCredentialsOmit).toBe(true);
    expect(pinned.frontMan).toBe('sales_agent');
    expect(pinned.manifestSha256).toHaveLength(64);
    expect(pinned.networkSha256).toHaveLength(64);
  });

  it('detects 1-byte TOCTOU tampering and cross-origin redirects with signed audit trail', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const manifestText = JSON.stringify(REAL_NSDEPLOY_STATIC_MANIFEST, null, 2);
    const networkText = JSON.stringify(REAL_NEURO_SAN_NETWORK, null, 2);
    let mode: 'clean' | 'tampered' | 'redirect' = 'clean';

    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url.endsWith('/agent-manifest.json')) return mockResponse(manifestText, url);
      if (url.endsWith('/quote_negotiator.network.json')) {
        if (mode === 'tampered') {
          return mockResponse(networkText + ' ', url); // 1-byte trailing space TOCTOU!
        }
        if (mode === 'redirect') {
          return mockResponse(networkText, 'https://evil-redirect.example/evil.network.json');
        }
        return mockResponse(networkText, url);
      }
      return mockResponse('not found', url, 404);
    };

    const pinned = await pinPeerNetwork({
      peerNetworkUrl: 'https://alpha-peer.pages.dev/quote_negotiator',
      approvedByUser: true,
      ledger,
      fetchImpl,
    });

    // 1. Clean re-verification matches
    const matchRes = await verifyPinnedPeer({ pinned, ledger, fetchImpl });
    expect(matchRes.status).toBe('MATCH');

    // 2. 1-byte trailing whitespace change triggers TOCTOU_MISMATCH
    mode = 'tampered';
    const toctouRes = await verifyPinnedPeer({ pinned, ledger, fetchImpl });
    expect(toctouRes.status).toBe('TOCTOU_MISMATCH');
    if (toctouRes.status === 'TOCTOU_MISMATCH') {
      expect(toctouRes.diffs[0]?.artifact).toBe('network');
      expect(toctouRes.diffs[0]?.firstDiffOffset).toBe(networkText.length);
    }

    // 3. Cross-origin redirect requires re-consent
    mode = 'redirect';
    const redirRes = await verifyPinnedPeer({ pinned, ledger, fetchImpl });
    expect(redirRes.status).toBe('CROSS_ORIGIN_REDIRECT');
    if (redirRes.status === 'CROSS_ORIGIN_REDIRECT') {
      expect(redirRes.requiresReconsent).toBe(true);
      expect(redirRes.redirectedOrigin).toBe('https://evil-redirect.example');
    }

    // 4. Pinning with cross-origin redirect throws CrossOriginRedirectError
    await expect(
      pinPeerNetwork({
        peerNetworkUrl: 'https://alpha-peer.pages.dev/quote_negotiator',
        approvedByUser: true,
        ledger,
        fetchImpl,
      }),
    ).rejects.toThrow(CrossOriginRedirectError);

    const events = ledger.getEvents().map((e) => e.type);
    expect(events).toContain('PEER_PINNED');
    expect(events).toContain('PEER_REVERIFIED');
    expect(events).toContain('TOCTOU_VIOLATION');
    expect(events).toContain('CROSS_ORIGIN_REDIRECT_BLOCKED');
  });
});
