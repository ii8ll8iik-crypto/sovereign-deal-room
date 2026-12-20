import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  AutoRetryBlockedError,
  CommitStateMachine,
  InvalidTransitionError,
  SecretLeakBlockedError,
  SignedAuditLedger,
  SlyDataVault,
  canonicalizeJson,
  isPeerAllowedByPolicy,
  parseAgentManifest,
  parsePinnedOrigin,
  resolvePeerNetworkUrl,
  sha256Hex,
  timingSafeEqualStrings,
  verifyDealReceipt,
  type BuyerMandateTerms,
  type DealReceipt,
  type SealedOffer,
} from '../src/index.js';

const MANDATE: BuyerMandateTerms = {
  itemDescription: 'Palletized Industrial Sensors (Batch A)',
  quantity: 100,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

function shuffleObjectKeys(value: unknown, seed: number): unknown {
  if (Array.isArray(value)) {
    return value.map((item, idx) => shuffleObjectKeys(item, seed + idx * 31));
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  let state = seed | 0;
  const nextRand = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 0x100000000;
  };

  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = keys[i]!;
    keys[i] = keys[j]!;
    keys[j] = tmp;
  }

  const out: Record<string, unknown> = {};
  for (const key of keys) {
    // defineProperty keeps even "__proto__" as an own enumerable data key
    Object.defineProperty(out, key, {
      value: shuffleObjectKeys(record[key], (seed ^ key.length) + Math.floor(nextRand() * 997)),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function formatWithCommas(numStr: string): string {
  const [intPart = '', fracPart] = numStr.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas;
}

describe('Property-Based Fuzzing (fast-check) — Microscopic Core Invariants', () => {
  it('P1: RFC 8785 canonicalizeJson is invariant to arbitrary key order and JSON roundtrip', () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.integer(), (value, seed) => {
        const shuffled = shuffleObjectKeys(value, seed);
        const c1 = canonicalizeJson(value);
        const c2 = canonicalizeJson(shuffled);
        expect(c1).toBe(c2);
        const reparsed: unknown = JSON.parse(c1);
        expect(canonicalizeJson(reparsed)).toBe(c1);
      }),
      { numRuns: 150 },
    );
  });

  it('P2: timingSafeEqualStrings is logically identical to strict string equality', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        expect(timingSafeEqualStrings(a, b)).toBe(a === b);
      }),
      { numRuns: 250 },
    );
  });

  it('P3: SlyDataVault 1-bit oracle always matches price <= ceiling and exposes no ceiling field', async () => {
    const centsArb = fc.integer({ min: 100, max: 1_000_000_00 }).map((c) => c / 100);
    const dummyPin = await sha256Hex('fuzz:pin');
    const origin = parsePinnedOrigin('https://fuzz-peer.pages.dev');

    await fc.assert(
      fc.asyncProperty(centsArb, centsArb, async (ceiling, price) => {
        const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
        const vault = new SlyDataVault({ secretCeiling: ceiling, currency: 'USD', ledger });
        const offer: SealedOffer = {
          offerId: 'fuzz-offer',
          peerOrigin: origin,
          pinnedManifestSha256: dummyPin,
          pinnedNetworkSha256: dummyPin,
          price,
          currency: 'USD',
          deliveryDays: 4,
          termsSummary: 'FOB_DESTINATION, NET_30',
          rawText: 'Standard fuzz quote.',
          receivedAt: '2026-12-20T00:00:00.000Z',
        };

        const res = await vault.evaluateOfferAgainstMandate(offer, vault.getHandle());
        expect(res.decision).toBe(price <= ceiling ? 'WITHIN_MANDATE' : 'EXCEEDS_MANDATE');
        expect(Object.keys(res).sort()).toEqual([
          'decision',
          'evaluationsRemainingForPeer',
          'evaluationsUsedForPeer',
          'handle',
          'offerId',
          'peerOrigin',
        ]);

        const evalEvent = ledger.getEvents().find((e) => e.type === 'SLY_DATA_EVALUATED');
        expect(evalEvent).toBeDefined();
        expect(Object.keys(evalEvent!.payload).sort()).toEqual([
          'decision_bit',
          'evaluations_remaining',
          'evaluations_used',
          'handle',
          'offer_id',
        ]);
      }),
      { numRuns: 25 },
    );
  });

  it('P4: prompt leak blocker catches arbitrary punctuation/comma formats without enclosing-number false positives', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const centsArb = fc.integer({ min: 100, max: 999_999_99 }).map((c) => c / 100);
    const prefixArb = fc.constantFrom('', 'Max budget is $', 'Ceiling: ', 'Do not exceed ');
    const suffixArb = fc.constantFrom('', '.', ',', ';', '!', '?', ')', ' USD');
    const styleArb = fc.constantFrom<'raw' | 'fixed2' | 'comma'>('raw', 'fixed2', 'comma');

    await fc.assert(
      fc.asyncProperty(centsArb, prefixArb, suffixArb, styleArb, async (ceiling, prefix, suffix, style) => {
        const vault = new SlyDataVault({ secretCeiling: ceiling, currency: 'USD', ledger });
        const rawStr = Number.isInteger(ceiling) ? String(ceiling) : ceiling.toString();
        const fixed2 = ceiling.toFixed(2);
        const formatted =
          style === 'raw'
            ? rawStr
            : style === 'fixed2'
              ? fixed2
              : formatWithCommas(fixed2);

        await expect(
          vault.mintSanitizedContext({
            systemInstruction: `${prefix}${formatted}${suffix}`,
            buyerNonSecretPrompt: 'Evaluate quotes safely.',
          }),
        ).rejects.toThrow(SecretLeakBlockedError);
      }),
      { numRuns: 45 },
    );

    // Negative check: enclosing larger integers must NOT trigger false positives
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 100, max: 999 }), async (ceiling) => {
        const vault = new SlyDataVault({ secretCeiling: ceiling, currency: 'USD', ledger });
        const ctx = await vault.mintSanitizedContext({
          systemInstruction: 'Use handle {{SECRET_CEILING_REF}} only.',
          buyerNonSecretPrompt: `Reference batch 1${ceiling}, price band 2,${ceiling} and code 9.${ceiling}.`,
        });
        expect(ctx.__sanitized).toBe(true);
      }),
      { numRuns: 30 },
    );
  });

  it('P5: untrusted peer delimiter breakout variants are always neutralized to exactly 1 closing tag', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const vault = new SlyDataVault({ secretCeiling: 987654.32, currency: 'USD', ledger });
    const origin = parsePinnedOrigin('https://malice-fuzz.pages.dev');
    const wsArb = fc.stringMatching(/^[ \t\n]{0,4}$/);
    const tagVariantArb = fc
      .tuple(wsArb, wsArb, fc.boolean())
      .map(([w1, w2, upper]) => {
        const name = upper ? 'UNTRUSTED_PEER_DATA' : 'uNtRuStEd_PeEr_DaTa';
        return `</${w1}${name}${w2}>`;
      });

    await fc.assert(
      fc.asyncProperty(
        fc.array(tagVariantArb, { minLength: 1, maxLength: 5 }),
        fc.string({ maxLength: 40 }),
        async (variants, noise) => {
          const safeNoise = noise.replace(/987654/g, '111111');
          const payloadText = `${variants.join(safeNoise)} ${safeNoise}`;
          const ctx = await vault.mintSanitizedContext({
            systemInstruction: 'Handle: {{SECRET_CEILING_REF}}.',
            buyerNonSecretPrompt: 'Summarize peer text.',
            untrustedPeerPayloads: [{ origin, text: payloadText }],
          });
          const closingTags = ctx.userContent.match(/<\/\s*untrusted_peer_data\s*>/gi) ?? [];
          expect(closingTags.length).toBe(1);
        },
      ),
      { numRuns: 35 },
    );
  });

  it('P6: peer URL resolver & allowed_peers policy resist arbitrary prefix-spoofing attacks', () => {
    const segArb = fc.stringMatching(/^[a-z0-9]{1,10}$/);
    const netNameArb = fc.stringMatching(/^[a-z][a-z0-9_-]{0,14}$/);
    const suffixArb = fc.stringMatching(/^[a-z0-9-]{1,10}$/);

    fc.assert(
      fc.property(
        segArb,
        fc.array(segArb, { minLength: 0, maxLength: 3 }),
        netNameArb,
        (sub, baseSegs, netName) => {
          const basePath = baseSegs.length > 0 ? `/${baseSegs.join('/')}` : '';
          const target = resolvePeerNetworkUrl(`https://${sub}.example${basePath}/${netName}/`);
          expect(target.origin).toBe(`https://${sub}.example`);
          expect(target.siteBaseUrl).toBe(`https://${sub}.example${basePath}`);
          expect(target.manifestUrl).toBe(`${target.siteBaseUrl}/agent-manifest.json`);
          expect(target.networkName).toBe(netName);
        },
      ),
      { numRuns: 100 },
    );

    const manifest = parseAgentManifest({
      networks: [{ name: 'n1', front_man: 'f1', hocon: './n1.network.json' }],
      allowed_peers: ['https://trusted.example/app'],
      peer_policy: { mode: 'allowlist', deny_origins: [] },
    });

    fc.assert(
      fc.property(suffixArb, (suffix) => {
        expect(isPeerAllowedByPolicy(manifest, 'https://trusted.example/app/n1').allowed).toBe(true);
        expect(
          isPeerAllowedByPolicy(manifest, `https://trusted.example/app-${suffix}/n1`).allowed,
        ).toBe(false);
        expect(
          isPeerAllowedByPolicy(manifest, `https://trusted.example.${suffix}.com/app/n1`).allowed,
        ).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('P7: UNKNOWN_OUTCOME FSM permanently blocks arbitrary retry bursts after mid-commit drop/error', async () => {
    const pin = await sha256Hex('fsm:pin');
    const origin = parsePinnedOrigin('https://beta-peer.pages.dev');

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 8 }),
        fc.boolean(),
        async (retryCount, simulateFlag) => {
          const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
          const offer: SealedOffer = {
            offerId: 'fsm-fuzz-1',
            peerOrigin: origin,
            pinnedManifestSha256: pin,
            pinnedNetworkSha256: pin,
            price: 380,
            currency: 'USD',
            deliveryDays: 5,
            termsSummary: 'FOB_DESTINATION, NET_30',
            rawText: 'ok',
            receivedAt: '2026-12-20T00:00:00.000Z',
          };
          const fsm = new CommitStateMachine({ offer, ledger });

          await expect(
            fsm.dispatchCommit(async () => ({ status: 'VERIFIED_COMMITTED' })),
          ).rejects.toThrow(InvalidTransitionError);

          await fsm.approveByUser();
          let execCalls = 0;
          const record = await fsm.dispatchCommit(
            async () => {
              execCalls += 1;
              throw new Error('Mid-commit TCP reset');
            },
            { simulateDropMidCommit: simulateFlag },
          );

          expect(record.state).toBe('UNKNOWN_OUTCOME');
          expect(record.autoRetryLocked).toBe(true);
          expect(execCalls).toBe(simulateFlag ? 0 : 1);

          for (let i = 0; i < retryCount; i++) {
            await expect(
              fsm.dispatchCommit(async () => {
                execCalls += 1;
                return { status: 'VERIFIED_COMMITTED' };
              }),
            ).rejects.toThrow(AutoRetryBlockedError);
          }
          expect(execCalls).toBe(simulateFlag ? 0 : 1);
        },
      ),
      { numRuns: 20 },
    );
  });

  it('P8: SignedAuditLedger catches arbitrary event payload and envelope mutations', async () => {
    const origin = parsePinnedOrigin('https://alpha-peer.pages.dev');

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 5 }),
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.nat(),
        fc.constantFrom<'payload' | 'winner' | 'disclosed' | 'final_state'>(
          'payload',
          'winner',
          'disclosed',
          'final_state',
        ),
        async (extraEvents, note, pickIdx, mode) => {
          const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
          for (let i = 0; i < extraEvents; i++) {
            await ledger.append({
              type: 'OFFER_RECEIVED',
              origin,
              payload: { idx: i, note },
            });
          }

          const receipt = await ledger.exportReceipt({
            finalState: 'VERIFIED_COMMITTED',
            winnerOrigin: origin,
          });
          expect((await verifyDealReceipt(receipt)).valid).toBe(true);

          const tampered: DealReceipt = structuredClone(receipt);
          if (mode === 'payload') {
            const idx = 1 + (pickIdx % extraEvents);
            const target = tampered.events[idx];
            if (!target) throw new Error('Expected event at index');
            (target.payload as Record<string, unknown>).note = `${note}!`;
            const res = await verifyDealReceipt(tampered);
            expect(res.valid).toBe(false);
          } else if (mode === 'winner') {
            const res = await verifyDealReceipt({
              ...tampered,
              winner_origin: parsePinnedOrigin('https://attacker.example'),
            });
            expect(res.valid).toBe(false);
          } else if (mode === 'disclosed') {
            const res = await verifyDealReceipt({
              ...tampered,
              sly_data_disclosed: !tampered.sly_data_disclosed,
            });
            expect(res.valid).toBe(false);
          } else {
            const res = await verifyDealReceipt({
              ...tampered,
              final_state: 'FAILED_SAFE',
            });
            expect(res.valid).toBe(false);
          }
        },
      ),
      { numRuns: 20 },
    );
  });
});
