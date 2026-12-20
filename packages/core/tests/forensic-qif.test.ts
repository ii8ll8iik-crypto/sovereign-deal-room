import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  InstantLiveTransport,
  SealedBidArbiter,
  SignedAuditLedger,
  SlyDataVault,
  parsePinnedOrigin,
  pinPeerNetwork,
  replayDealReceiptForensics,
  sha256Hex,
  verifyDealReceipt,
  type BuyerMandateTerms,
  type FetchLike,
  type SealedOffer,
} from '../src/index.js';

const execFileAsync = promisify(execFile);

const MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

function makeResponse(body: string, url: string): Response {
  const res = new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  Object.defineProperty(res, 'url', { value: url, configurable: true });
  return res;
}

describe('Microscopic Precision: Exact Adversary Knowledge Bound, Grounded Tools & Forensic Replay', () => {
  it('tracks exact adversary knowledge interval [lowerBound, upperBound] & bit cap without touching ceiling', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const vault = new SlyDataVault({
      secretCeiling: 400,
      currency: 'USD',
      ledger,
      policy: { maxEvaluationsPerPeer: 2 },
    });
    const malice = parsePinnedOrigin('https://malice-peer.pages.dev');
    const pin = await sha256Hex('pin:malice');

    const mkOffer = (id: string, price: number): SealedOffer => ({
      offerId: id,
      peerOrigin: malice,
      pinnedManifestSha256: pin,
      pinnedNetworkSha256: pin,
      price,
      currency: 'USD',
      deliveryDays: 5,
      termsSummary: 'FOB_DESTINATION, NET_30',
      rawText: 'quote',
      receivedAt: new Date().toISOString(),
    });

    await vault.evaluateOfferAgainstMandate(mkOffer('m1', 450), vault.getHandle());
    const after1 = vault.getAdversaryKnowledgeBound(malice);
    expect(after1.upperBound).toBe(450);
    expect(after1.lowerBound).toBeNull();
    expect(after1.bitsUsed).toBe(1);
    expect(after1.oracleLocked).toBe(false);

    await vault.evaluateOfferAgainstMandate(mkOffer('m2', 350), vault.getHandle());
    const after2 = vault.getAdversaryKnowledgeBound(malice);
    expect(after2.lowerBound).toBe(350);
    expect(after2.upperBound).toBe(450);
    expect(after2.bitsUsed).toBe(2);
    expect(after2.maxBits).toBe(2);
    expect(after2.oracleLocked).toBe(true);
  });

  it('executes grounded website_get_deal_room_state tool-calling turn in InstantLiveTransport', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const vault = new SlyDataVault({ secretCeiling: 400, currency: 'USD', ledger });
    const ctx = await vault.mintSanitizedContext({
      systemInstruction: 'Handle: {{SECRET_CEILING_REF}}',
      buyerNonSecretPrompt: 'Evaluate offers.',
    });
    const transport = new InstantLiveTransport({ ledger });
    const tools = [
      {
        name: 'website_get_deal_room_state',
        description: 'Reads state.',
        parameters: { type: 'object', properties: {} },
      },
    ];

    const step1 = await transport.invoke({
      requestId: 'g-1',
      model: 'mock',
      sanitizedContext: ctx,
      tools,
    });
    expect(step1.toolCalls?.[0]?.name).toBe('website_get_deal_room_state');

    const step2 = await transport.invoke({
      requestId: 'g-2',
      model: 'mock',
      sanitizedContext: ctx,
      tools,
      toolResults: [
        {
          toolCallId: step1.toolCalls![0]!.id,
          name: 'website_get_deal_room_state',
          content: '{"ok":true}',
        },
      ],
    });
    expect(step2.toolCalls).toBeUndefined();
    expect(step2.content).toContain('website_get_deal_room_state');
  });

  it('catches semantically illegal execution EVEN WHEN ECDSA signature is cryptographically valid', async () => {
    // 1. Valid full run passes both crypto verification AND forensic replay (including CLI --forensic)
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const vault = new SlyDataVault({ secretCeiling: 400, currency: 'USD', ledger });
    const arbiter = new SealedBidArbiter({ mandateTerms: MANDATE, vault, ledger });
    const manifestJson = JSON.stringify({
      networks: [{ name: 'quote_negotiator', front_man: 'sales_agent', hocon: './quote_negotiator.network.json' }],
    });
    const networkJson = JSON.stringify({
      tools: [{ name: 'sales_agent', function: { description: 'quotes' }, tools: [] }],
    });
    const fetchImpl: FetchLike = async (input) => {
      const u = String(input);
      return makeResponse(u.endsWith('agent-manifest.json') ? manifestJson : networkJson, u);
    };

    const betaPin = await pinPeerNetwork({
      peerNetworkUrl: 'https://beta-peer.pages.dev/quote_negotiator',
      approvedByUser: true,
      ledger,
      fetchImpl,
    });
    arbiter.registerPinnedPeer(betaPin);
    await arbiter.submitAndEvaluateOffer({
      offerId: 'beta-1',
      peerOrigin: betaPin.origin,
      pinnedManifestSha256: betaPin.manifestSha256,
      pinnedNetworkSha256: betaPin.networkSha256,
      price: 380,
      currency: 'USD',
      deliveryDays: 5,
      termsSummary: 'FOB_DESTINATION, NET_30',
      rawText: 'Clean quote.',
      receivedAt: new Date().toISOString(),
    });

    const fsm = arbiter.createCommitStateMachine();
    await fsm.approveByUser();
    await fsm.dispatchCommit(async () => ({ status: 'VERIFIED_COMMITTED' }));

    const validReceipt = await ledger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: betaPin.origin,
    });
    expect((await verifyDealReceipt(validReceipt)).valid).toBe(true);
    const cleanReplay = replayDealReceiptForensics(validReceipt);
    expect(cleanReplay.passed).toBe(true);
    expect(cleanReplay.adversaryBounds[0]?.lowerBound).toBe(380);

    // 2. Buggy UI signs an illegal FSM skip (PROPOSED -> DISPATCHING without USER_REVIEWED)
    const buggyLedger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    await buggyLedger.append({
      type: 'COMMIT_STATE_CHANGED',
      origin: betaPin.origin,
      payload: { from: 'PROPOSED', to: 'DISPATCHING', reason: 'Buggy UI skipped user review!' },
    });
    const buggyReceipt = await buggyLedger.exportReceipt({
      finalState: 'DISPATCHING',
      winnerOrigin: betaPin.origin,
    });

    // Crypto signature is VALID, yet Forensic Replay MUST CATCH the illegal execution!
    expect((await verifyDealReceipt(buggyReceipt)).valid).toBe(true);
    const badReplay = replayDealReceiptForensics(buggyReceipt);
    expect(badReplay.passed).toBe(false);
    expect(badReplay.violations.some((v) => v.code === 'ILLEGAL_FSM_TRANSITION')).toBe(true);

    // 3. CLI --forensic passes cleanReceipt and rejects buggyReceipt
    const dir = await mkdtemp(join(tmpdir(), 'sdr-forensic-'));
    const cli = resolve(process.cwd(), '../../scripts/verify-receipt.mjs');
    try {
      const okFile = join(dir, 'ok.json');
      const badFile = join(dir, 'bad.json');
      await writeFile(okFile, JSON.stringify(validReceipt, null, 2));
      await writeFile(badFile, JSON.stringify(buggyReceipt, null, 2));

      const { stdout } = await execFileAsync(process.execPath, [cli, okFile, '--forensic']);
      expect(stdout).toContain('forensic_replay    : PASS');

      await expect(
        execFileAsync(process.execPath, [cli, badFile, '--forensic']),
      ).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
