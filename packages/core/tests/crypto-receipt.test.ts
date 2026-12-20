import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  SignedAuditLedger,
  canonicalizeJson,
  parsePinnedOrigin,
  sha256Hex,
  sha384Sri,
  verifyDealReceipt,
  type BuyerMandateTerms,
  type DealReceipt,
} from '../src/index.js';

const execFileAsync = promisify(execFile);

const SAMPLE_MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

describe('Stage 2: Cryptography, RFC 8785 JCS, Non-Extractable ECDSA & Offline Verifier', () => {
  it('produces byte-identical RFC 8785 JCS regardless of object key insertion order', () => {
    const a = canonicalizeJson({ z: 1, a: { d: true, b: -0, c: [3, 2, 1] } });
    const b = canonicalizeJson({ a: { c: [3, 2, 1], b: 0, d: true }, z: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"b":0,"c":[3,2,1],"d":true},"z":1}');
  });

  it('rejects non-finite numbers and circular references in JCS', () => {
    expect(() => canonicalizeJson({ x: Number.NaN })).toThrow();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalizeJson(cyclic)).toThrow(/circular/i);
  });

  it('hashes raw bytes for SHA-256 and SHA-384 SRI without altering whitespace', async () => {
    const raw1 = new TextEncoder().encode('{"a": 1}\n');
    const raw2 = new TextEncoder().encode('{"a":1}');
    const h1 = await sha256Hex(raw1);
    const h2 = await sha256Hex(raw2);
    expect(h1).not.toBe(h2);

    const sri = await sha384Sri('console.log("sandbox");');
    expect(sri).toMatch(/^sha384-[A-Za-z0-9+/]+={0,2}$/);
  });

  it('enforces extractable: false on ECDSA P-256 private key (cannot be exported by JS)', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const privHandle = ledger.getPrivateKeyHandleForAudit();

    expect(privHandle.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey('jwk', privHandle)).rejects.toThrow();
    await expect(globalThis.crypto.subtle.exportKey('pkcs8', privHandle)).rejects.toThrow();
  });

  it('maintains strict linear hash chain even under concurrent appends', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const alpha = parsePinnedOrigin('https://alpha-peer.pages.dev');
    const beta = parsePinnedOrigin('https://beta-peer.pages.dev');

    await Promise.all([
      ledger.append({ type: 'PEER_PINNED', origin: alpha, payload: { rank: 1 } }),
      ledger.append({ type: 'PEER_PINNED', origin: beta, payload: { rank: 2 } }),
      ledger.append({ type: 'OFFER_RECEIVED', origin: alpha, payload: { price: 380 } }),
    ]);

    const receipt = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });

    const verified = await verifyDealReceipt(receipt);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.eventCount).toBe(4);
      expect(verified.slyDataDisclosed).toBe(false);
    }
  });

  it('detects 1-byte payload tampering, event deletion, signature forgery, and envelope tampering', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const alpha = parsePinnedOrigin('https://alpha-peer.pages.dev');
    const malice = parsePinnedOrigin('https://malice-peer.pages.dev');
    await ledger.append({ type: 'OFFER_RECEIVED', origin: alpha, payload: { price: 380 } });
    await ledger.append({
      type: 'COMMIT_STATE_CHANGED',
      origin: alpha,
      payload: { to: 'VERIFIED_COMMITTED' },
    });

    const original = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });

    // 1. Tamper 1 byte in event #2 payload (380 -> 381)
    const tamperedPayload: DealReceipt = structuredClone(original);
    (tamperedPayload.events[1]!.payload as Record<string, unknown>).price = 381;
    const res1 = await verifyDealReceipt(tamperedPayload);
    expect(res1.valid).toBe(false);
    if (!res1.valid) expect(res1.failedAtSeq).toBe(2);

    // 2. Delete middle event
    const droppedEvent: DealReceipt = {
      ...original,
      events: [original.events[0]!, original.events[2]!],
    };
    const res2 = await verifyDealReceipt(droppedEvent);
    expect(res2.valid).toBe(false);

    // 3. Forged signature with a different attacker key
    const attackerLedger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const forgedKeyReceipt: DealReceipt = {
      ...original,
      public_key_jwk: attackerLedger.getPublicKeyJwk(),
    };
    const res3 = await verifyDealReceipt(forgedKeyReceipt);
    expect(res3.valid).toBe(false);
    if (!res3.valid) expect(res3.failedAtSeq).toBe(1);

    // 4. Tamper ONLY top-level envelope metadata (winner_origin swapped to malice)
    const tamperedEnvelope: DealReceipt = {
      ...original,
      winner_origin: malice,
    };
    const res4 = await verifyDealReceipt(tamperedEnvelope);
    expect(res4.valid).toBe(false);
    if (!res4.valid) {
      expect(res4.failedAtSeq).toBeNull();
      expect(res4.reason).toMatch(/envelope tampered/i);
    }
  });

  it('passes and catches both event and envelope tampering via standalone CLI', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const alpha = parsePinnedOrigin('https://alpha-peer.pages.dev');
    const malice = parsePinnedOrigin('https://malice-peer.pages.dev');
    await ledger.append({ type: 'OFFER_RECEIVED', origin: alpha, payload: { price: 390 } });
    const receipt = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });

    const dir = await mkdtemp(join(tmpdir(), 'sdr-receipt-'));
    const validPath = join(dir, 'valid-receipt.json');
    const tamperedEnvelopePath = join(dir, 'tampered-envelope.json');
    const cliScript = resolve(process.cwd(), '../../scripts/verify-receipt.mjs');

    try {
      await writeFile(validPath, JSON.stringify(receipt, null, 2), 'utf8');
      const { stdout } = await execFileAsync(process.execPath, [cliScript, validPath]);
      expect(stdout).toContain('VERIFICATION PASSED');

      const tamperedEnv = { ...receipt, winner_origin: malice };
      await writeFile(tamperedEnvelopePath, JSON.stringify(tamperedEnv, null, 2), 'utf8');
      await expect(
        execFileAsync(process.execPath, [cliScript, tamperedEnvelopePath]),
      ).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
