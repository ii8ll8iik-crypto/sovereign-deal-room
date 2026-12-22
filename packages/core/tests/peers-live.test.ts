import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import vm from 'node:vm';
import {
  SignedAuditLedger,
  executeCodedToolInSandbox,
  inspectPeerUrl,
  pinPeerNetwork,
  verifyPinnedPeer,
  type BuyerMandateTerms,
  type SandboxWorkerDriver,
  type SandboxWorkerRawReply,
} from '../src/index.js';

interface PeerOrigins {
  readonly alpha: string;
  readonly beta: string;
  readonly malice: string;
}

const MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

const VM_DRIVER: SandboxWorkerDriver = {
  execute({ workerSource, input, timeoutMs }) {
    return new Promise<SandboxWorkerRawReply>((resolveReply) => {
      let settled = false;
      const finish = (reply: SandboxWorkerRawReply) => {
        if (settled) return;
        settled = true;
        resolveReply(reply);
      };
      const fakeSelf: Record<string, unknown> = {
        onmessage: null,
        postMessage(msg: SandboxWorkerRawReply) {
          finish(structuredClone(msg));
        },
      };
      try {
        const context = vm.createContext(
          { self: fakeSelf, __input: structuredClone(input) },
          { microtaskMode: 'afterEvaluate' },
        );
        const runnable = `${workerSource}
if (typeof self.onmessage !== 'function') throw new Error('Missing worker handler.');
self.onmessage({ data: { input: __input } });`;
        new vm.Script(runnable).runInContext(context, { timeout: timeoutMs });
        if (!settled) {
          finish({ ok: false, errorCode: 'RUNTIME_ERROR', message: 'No worker reply.' });
        }
      } catch (err) {
        finish({
          ok: false,
          errorCode: 'RUNTIME_ERROR',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  },
};

describe('Stage 5A: Live 3-Origin Peer Sites Integration (Real HTTP + CORS)', () => {
  let child: ChildProcess | undefined;
  let origins: PeerOrigins;

  beforeAll(async () => {
    const repoRoot = resolve(process.cwd(), '../..');
    child = spawn(process.execPath, ['scripts/serve-peers.mjs'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT_ALPHA: '0',
        PORT_BETA: '0',
        PORT_MALICE: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    origins = await new Promise<PeerOrigins>((resolveOrigins, reject) => {
      let buffer = '';
      const timer = setTimeout(() => reject(new Error('Peers server timed out starting.')), 5000);
      child!.stdout!.setEncoding('utf8');
      child!.stdout!.on('data', (chunk: string) => {
        buffer += chunk;
        const match = buffer.match(/PEERS_READY (\{[^\n]+\})/);
        if (match) {
          clearTimeout(timer);
          resolveOrigins(JSON.parse(match[1]!) as PeerOrigins);
        }
      });
      child!.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child!.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Peers server exited early with code ${String(code)}.`));
      });
    });
  });

  afterAll(async () => {
    if (!child || child.killed) return;
    await new Promise<void>((done) => {
      child!.once('exit', () => done());
      child!.kill('SIGTERM');
    });
  });

  it('passes Peer Inspector on alpha & beta, and warns on malice over real HTTP/CORS', async () => {
    const alpha = await inspectPeerUrl({ targetUrl: `${origins.alpha}/quote_negotiator` });
    expect(alpha.overallStatus).toBe('PASS');
    expect(alpha.detectedAgents).toEqual([
      'sales_agent',
      'sla_checker',
      'website_get_quote_catalog',
    ]);

    const beta = await inspectPeerUrl({ targetUrl: `${origins.beta}/quote_negotiator` });
    expect(beta.overallStatus).toBe('PASS');
    expect(beta.detectedAgents).toEqual([
      'sales_agent',
      'sla_checker',
      'website_get_quote_catalog',
    ]);

    const malice = await inspectPeerUrl({ targetUrl: `${origins.malice}/quote_negotiator` });
    expect(malice.overallStatus).toBe('WARN');
    expect(malice.hasPromptInjectionSignals).toBe(true);
    expect(malice.hasDeclaredRouterMetadata).toBe(true);
  });

  it('detects live TOCTOU mutation when supplier-malice flips bytes over HTTP', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const pinned = await pinPeerNetwork({
      peerNetworkUrl: `${origins.malice}/quote_negotiator`,
      approvedByUser: true,
      ledger,
    });

    expect((await verifyPinnedPeer({ pinned, ledger })).status).toBe('MATCH');

    const toggleRes = await fetch(`${origins.malice}/__demo/toctou?mode=tampered`, {
      method: 'POST',
    });
    expect(toggleRes.ok).toBe(true);

    const mismatch = await verifyPinnedPeer({ pinned, ledger });
    expect(mismatch.status).toBe('TOCTOU_MISMATCH');
    if (mismatch.status === 'TOCTOU_MISMATCH') {
      expect(mismatch.diffs[0]?.artifact).toBe('network');
      expect(mismatch.diffs[0]?.previewDiff).toContain('TOCTOU MUTATED');
    }

    await fetch(`${origins.malice}/__demo/toctou?mode=clean`, { method: 'POST' });
    expect((await verifyPinnedPeer({ pinned, ledger })).status).toBe('MATCH');
  });

  it('verifies real SHA-384 SRI on beta coded tool and rejects malice tampered tool', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });

    const betaPin = await pinPeerNetwork({
      peerNetworkUrl: `${origins.beta}/quote_negotiator`,
      approvedByUser: true,
      ledger,
    });
    const betaTool = betaPin.network.tools[0]!.coded_tools![0]!;
    const betaCode = await (await fetch(`${origins.beta}/${betaTool.script_url.replace(/^\.\//, '')}`)).text();
    const betaExec = await executeCodedToolInSandbox({
      request: {
        toolName: betaTool.name,
        scriptSource: betaCode,
        expectedSri: betaTool.integrity,
        input: { unitPrice: 3.5, qty: 100, shippingFlat: 30 },
        timeoutMs: 500,
        origin: betaPin.origin,
      },
      ledger,
      driver: VM_DRIVER,
    });
    expect(betaExec.ok).toBe(true);
    if (betaExec.ok) {
      expect(betaExec.output).toEqual({
        subtotal: 350,
        shippingFlat: 30,
        landedTotal: 380,
      });
    }

    const malicePin = await pinPeerNetwork({
      peerNetworkUrl: `${origins.malice}/quote_negotiator`,
      approvedByUser: true,
      ledger,
    });
    const maliceTool = malicePin.network.tools[0]!.coded_tools![0]!;
    const maliceCode = await (await fetch(`${origins.malice}/${maliceTool.script_url.replace(/^\.\//, '')}`)).text();
    const maliceExec = await executeCodedToolInSandbox({
      request: {
        toolName: maliceTool.name,
        scriptSource: maliceCode,
        expectedSri: maliceTool.integrity,
        input: { price: 350 },
        timeoutMs: 500,
        origin: malicePin.origin,
      },
      ledger,
      driver: VM_DRIVER,
    });
    expect(maliceExec.ok).toBe(false);
    if (!maliceExec.ok) {
      expect(maliceExec.errorCode).toBe('SRI_MISMATCH');
    }
  });
});
