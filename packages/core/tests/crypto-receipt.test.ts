import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  SignedAuditLedger,
  canonicalizeJson,
  parseBase64Signature,
  parsePinnedOrigin,
  sha256Hex,
  sha384Sri,
  verifyDealReceipt,
  type BuyerMandateTerms,
  type DealReceipt,
  type ReceiptSigner,
} from '../src/index.js';

const execFileAsync = promisify(execFile);

const SAMPLE_MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

async function createMockMlDsa65Signer(): Promise<ReceiptSigner> {
  const secret = 'mock-ml-dsa-65-test-seed';
  const pubHex = await sha256Hex(`pub:${secret}`);
  const pubBase64 = Buffer.from(pubHex, 'utf8').toString('base64');
  const keyId = `ml-dsa-65-${pubHex.slice(0, 12)}`;
  return {
    keyId,
    alg: 'ML-DSA-65',
    getPublicKeyEntry() {
      return {
        key_id: keyId,
        alg: 'ML-DSA-65',
        format: 'raw-base64',
        public_key: pubBase64,
      };
    },
    async signBytes(message) {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const mac = await sha256Hex(`${pubBase64}|${text}`);
      return parseBase64Signature(Buffer.from(mac, 'utf8').toString('base64'));
    },
  };
}

describe('Stage 2 (v2.0 Crypto-Agile): RFC 8785 JCS, Non-Extractable ECDSA, Multi-Sig & Offline Verifier', () => {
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
    expect(await sha256Hex(raw1)).not.toBe(await sha256Hex(raw2));
    expect(await sha384Sri('console.log("sandbox");')).toMatch(/^sha384-[A-Za-z0-9+/]+={0,2}$/);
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
      expect(verified.verifiedAlgorithms).toEqual(['ECDSA-P256-SHA256']);
      expect(verified.policy).toBe('ecdsa-p256');
    }
  });

  it('detects payload tampering, event deletion, key forgery, envelope tampering, duplicate alg/key_id & unused keys', async () => {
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

    // 1. Payload tampering
    const tamperedPayload: DealReceipt = structuredClone(original);
    (tamperedPayload.events[1]!.payload as Record<string, unknown>).price = 381;
    const res1 = await verifyDealReceipt(tamperedPayload);
    expect(res1.valid).toBe(false);
    if (!res1.valid) expect(res1.failedAtSeq).toBe(2);

    // 2. Deleted middle event
    const droppedEvent: DealReceipt = {
      ...original,
      events: [original.events[0]!, original.events[2]!],
    };
    expect((await verifyDealReceipt(droppedEvent)).valid).toBe(false);

    // 3. Forged key entry
    const attackerLedger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const attackerReceipt = await attackerLedger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });
    const forgedKeyReceipt: DealReceipt = {
      ...original,
      event_key_id: attackerReceipt.event_key_id,
      keys: attackerReceipt.keys,
    };
    expect((await verifyDealReceipt(forgedKeyReceipt)).valid).toBe(false);

    // 4. Tampered envelope metadata
    expect((await verifyDealReceipt({ ...original, winner_origin: malice })).valid).toBe(false);

    // 5. Duplicate alg inside signatures[]
    const dupAlg: DealReceipt = {
      ...original,
      signatures: [original.signatures[0]!, original.signatures[0]!],
    };
    const resDupAlg = await verifyDealReceipt(dupAlg);
    expect(resDupAlg.valid).toBe(false);
    if (!resDupAlg.valid) expect(resDupAlg.reason).toMatch(/duplicate signature algorithm/i);

    // 6. Duplicate key_id inside signatures[] with distinct alg (algorithm substitution)
    const dupKeyId: DealReceipt = {
      ...original,
      signatures: [
        original.signatures[0]!,
        { ...original.signatures[0]!, alg: 'ML-DSA-65' },
      ],
    };
    const resDupKey = await verifyDealReceipt(dupKeyId);
    expect(resDupKey.valid).toBe(false);
    if (!resDupKey.valid) expect(resDupKey.reason).toMatch(/duplicate key_id/i);

    // 7. Extraneous unused key injected into keys[]
    const extraKeyReceipt: DealReceipt = {
      ...original,
      keys: [...original.keys, ...attackerReceipt.keys],
    };
    const resExtraKey = await verifyDealReceipt(extraKeyReceipt);
    expect(resExtraKey.valid).toBe(false);
    if (!resExtraKey.valid) expect(resExtraKey.reason).toMatch(/unused extraneous key/i);

    // 8. Duplicate key_id in keys[]
    const dupKeysEntry: DealReceipt = {
      ...original,
      keys: [original.keys[0]!, original.keys[0]!],
    };
    const resDupKeys = await verifyDealReceipt(dupKeysEntry);
    expect(resDupKeys.valid).toBe(false);
    if (!resDupKeys.valid) expect(resDupKeys.reason).toMatch(/duplicate key_id/i);

    // 9. Verifier-owned hybrid-pqc policy rejects ECDSA-only receipt (downgrade protection)
    const resDowngrade = await verifyDealReceipt(original, { policy: 'hybrid-pqc' });
    expect(resDowngrade.valid).toBe(false);
    if (!resDowngrade.valid) expect(resDowngrade.reason).toMatch(/hybrid-pqc|ML-DSA-65/i);
  });

  it('supports hybrid envelope signing via ReceiptSigner and blocks downgrade when stripped', async () => {
    const pqSigner = await createMockMlDsa65Signer();
    const ledger = await SignedAuditLedger.create({
      mandateTerms: SAMPLE_MANDATE,
      additionalEnvelopeSigners: [pqSigner],
    });
    const alpha = parsePinnedOrigin('https://alpha-peer.pages.dev');
    await ledger.append({ type: 'OFFER_RECEIVED', origin: alpha, payload: { price: 395 } });

    const hybridReceipt = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });
    expect(hybridReceipt.signatures.map((s) => s.alg)).toEqual([
      'ECDSA-P256-SHA256',
      'ML-DSA-65',
    ]);

    const mockVerifier = async (
      keyEntry: { readonly public_key: unknown },
      sig: { readonly value: string },
      canonicalSigningPayload: string,
    ) => {
      const expectedMac = await sha256Hex(`${String(keyEntry.public_key)}|${canonicalSigningPayload}`);
      return sig.value === Buffer.from(expectedMac, 'utf8').toString('base64');
    };

    const ok = await verifyDealReceipt(hybridReceipt, {
      policy: 'hybrid-pqc',
      customVerifiers: { 'ML-DSA-65': mockVerifier },
    });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.verifiedAlgorithms).toEqual(['ECDSA-P256-SHA256', 'ML-DSA-65']);
    }

    // 1) Strip ML-DSA-65 key + signature: caught immediately as envelope tampering because keys[] is bound in envelope_hash
    const strippedBoth: DealReceipt = {
      ...hybridReceipt,
      keys: [hybridReceipt.keys[0]!],
      signatures: [hybridReceipt.signatures[0]!],
    };
    const resStrippedBoth = await verifyDealReceipt(strippedBoth, {
      policy: 'hybrid-pqc',
      customVerifiers: { 'ML-DSA-65': mockVerifier },
    });
    expect(resStrippedBoth.valid).toBe(false);
    if (!resStrippedBoth.valid) expect(resStrippedBoth.reason).toMatch(/envelope tampered/i);

    // 2) Strip ONLY ML-DSA-65 signature while leaving its key: caught as unused extraneous key
    const strippedSigOnly: DealReceipt = {
      ...hybridReceipt,
      signatures: [hybridReceipt.signatures[0]!],
    };
    const resStrippedSig = await verifyDealReceipt(strippedSigOnly, {
      policy: 'hybrid-pqc',
      customVerifiers: { 'ML-DSA-65': mockVerifier },
    });
    expect(resStrippedSig.valid).toBe(false);
    if (!resStrippedSig.valid) expect(resStrippedSig.reason).toMatch(/unused extraneous key/i);
  });

  it('passes and enforces policies + rejects extra key / dup alg via standalone CLI', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const otherLedger = await SignedAuditLedger.create({ mandateTerms: SAMPLE_MANDATE });
    const alpha = parsePinnedOrigin('https://alpha-peer.pages.dev');
    const malice = parsePinnedOrigin('https://malice-peer.pages.dev');
    await ledger.append({ type: 'OFFER_RECEIVED', origin: alpha, payload: { price: 390 } });
    const receipt = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: alpha,
    });
    const otherReceipt = await otherLedger.exportReceipt({
      finalState: 'FAILED_SAFE',
      winnerOrigin: null,
    });

    const dir = await mkdtemp(join(tmpdir(), 'sdr-receipt-'));
    const validPath = join(dir, 'valid-receipt.json');
    const tamperedEnvPath = join(dir, 'tampered-envelope.json');
    const extraKeyPath = join(dir, 'extra-key.json');
    const dupAlgPath = join(dir, 'dup-alg.json');
    const cliScript = resolve(process.cwd(), '../../scripts/verify-receipt.mjs');

    try {
      await writeFile(validPath, JSON.stringify(receipt, null, 2), 'utf8');
      const { stdout } = await execFileAsync(process.execPath, [cliScript, validPath]);
      expect(stdout).toContain('VERIFICATION PASSED');
      expect(stdout).toContain('ECDSA-P256-SHA256');

      // CLI verifier-owned hybrid-pqc policy rejects ECDSA-only receipt
      await expect(
        execFileAsync(process.execPath, [cliScript, validPath, '--require-policy', 'hybrid-pqc']),
      ).rejects.toThrow();

      await writeFile(tamperedEnvPath, JSON.stringify({ ...receipt, winner_origin: malice }, null, 2), 'utf8');
      await expect(execFileAsync(process.execPath, [cliScript, tamperedEnvPath])).rejects.toThrow();

      await writeFile(
        extraKeyPath,
        JSON.stringify({ ...receipt, keys: [...receipt.keys, ...otherReceipt.keys] }, null, 2),
        'utf8',
      );
      await expect(execFileAsync(process.execPath, [cliScript, extraKeyPath])).rejects.toThrow();

      await writeFile(
        dupAlgPath,
        JSON.stringify({ ...receipt, signatures: [receipt.signatures[0]!, receipt.signatures[0]!] }, null, 2),
        'utf8',
      );
      await expect(execFileAsync(process.execPath, [cliScript, dupAlgPath])).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
