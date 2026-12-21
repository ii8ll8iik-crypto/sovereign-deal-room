import { describe, expect, it } from 'vitest';
import { inspectPeerUrl } from '../src/index.js';

const SUBPATH_MANIFEST = JSON.stringify({
  networks: [
    {
      name: 'demo_agent',
      front_man: 'coordinator',
      hocon: './demo_agent.network.json',
    },
  ],
  peer_policy: { mode: 'open' },
});

const SUBPATH_NETWORK = JSON.stringify({
  tools: [
    {
      name: 'coordinator',
      function: { description: 'Subpath community agent' },
      instructions: 'Respond politely with public info only.',
    },
  ],
});

function makeGitHubPagesMockFetch() {
  const requested: string[] = [];
  const fetchImpl = async (input: string | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    requested.push(url);
    if (url === 'https://example.github.io/my-agent/agent-manifest.json') {
      return new Response(SUBPATH_MANIFEST, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
        },
      });
    }
    if (url === 'https://example.github.io/my-agent/demo_agent.network.json') {
      return new Response(SUBPATH_NETWORK, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
        },
      });
    }
    return new Response('Not Found', { status: 404 });
  };
  return { requested, fetchImpl };
}

describe('Peer Inspector — GitHub Pages subpath site bases', () => {
  it('treats trailing-slash subpath URL directly as origin_discovery site base', async () => {
    const { requested, fetchImpl } = makeGitHubPagesMockFetch();
    const report = await inspectPeerUrl({
      targetUrl: 'https://example.github.io/my-agent/',
      fetchImpl,
    });

    expect(requested[0]).toBe('https://example.github.io/my-agent/agent-manifest.json');
    expect(report.resolutionMode).toBe('origin_discovery');
    expect(report.siteBaseUrl).toBe('https://example.github.io/my-agent');
    expect(report.manifestUrl).toBe('https://example.github.io/my-agent/agent-manifest.json');
    expect(report.networkUrl).toBe('https://example.github.io/my-agent/demo_agent.network.json');
    expect(report.networkName).toBe('demo_agent');
    expect(report.score.fail).toBe(0);
    expect(report.overallStatus).toBe('WARN'); // origin_discovery + single-agent warnings only
  });

  it('falls back to <fullUrl>/agent-manifest.json when parent manifest returns 404 without trailing slash', async () => {
    const { requested, fetchImpl } = makeGitHubPagesMockFetch();
    const report = await inspectPeerUrl({
      targetUrl: 'https://example.github.io/my-agent',
      fetchImpl,
    });

    expect(requested[0]).toBe('https://example.github.io/agent-manifest.json');
    expect(requested[1]).toBe('https://example.github.io/my-agent/agent-manifest.json');
    expect(report.resolutionMode).toBe('origin_discovery');
    expect(report.siteBaseUrl).toBe('https://example.github.io/my-agent');
    expect(report.networkUrl).toBe('https://example.github.io/my-agent/demo_agent.network.json');
    expect(report.score.fail).toBe(0);
    const matchCheck = report.checks.find((c) => c.id === 'network_exact_match');
    expect(matchCheck?.detail).toContain('Parent manifest returned 404');
  });
});
