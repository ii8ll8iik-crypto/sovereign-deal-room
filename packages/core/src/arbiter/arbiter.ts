import type {
  BuyerMandateTerms,
  MandateDecisionBit,
  PinnedOrigin,
  PinnedPeerArtifact,
  SealedOffer,
  IdempotencyKey,
} from '../types/index.js';
import type { SignedAuditLedger } from '../receipt/index.js';
import {
  OracleBudgetExceededError,
  SlyDataVault,
  detectPromptInjection,
} from '../sly-vault/index.js';
import { CommitStateMachine } from './fsm.js';
import { ExecutionLoopGuard, type LoopGuardLimits } from './loop-guard.js';

export class UnpinnedOfferError extends Error {
  public readonly origin: PinnedOrigin;

  public constructor(origin: PinnedOrigin, reason: string) {
    super(`Refused unpinned offer from "${origin}": ${reason}`);
    this.name = 'UnpinnedOfferError';
    this.origin = origin;
  }
}

export type OfferRejectionReason =
  | 'CURRENCY_MISMATCH'
  | 'DELIVERY_TOO_SLOW'
  | 'MISSING_REQUIRED_TERMS'
  | 'EXCEEDS_MANDATE'
  | 'ORACLE_BUDGET_EXCEEDED';

export interface OfferEvaluationRecord {
  readonly offer: SealedOffer;
  readonly decisionBit: MandateDecisionBit | null;
  readonly eligible: boolean;
  readonly rejectionReasons: readonly OfferRejectionReason[];
  readonly injectionDetected: boolean;
  readonly injectionPatterns: readonly string[];
  readonly evaluatedAt: string;
}

/**
 * Load-bearing Sealed-Bid Arbiter.
 * - Accepts strictly pinned offers matching registered SHA-256 artifacts.
 * - Never receives or stores raw sly_data ceiling (delegates 1-bit decision to SlyDataVault).
 * - Uses deterministic ranking (price ASC, deliveryDays ASC, offerId ASC).
 */
export class SealedBidArbiter {
  readonly #mandateTerms: BuyerMandateTerms;
  readonly #vault: SlyDataVault;
  readonly #ledger: SignedAuditLedger;
  readonly #loopGuard: ExecutionLoopGuard;
  readonly #pinnedPeers = new Map<PinnedOrigin, PinnedPeerArtifact>();
  readonly #evaluations: OfferEvaluationRecord[] = [];
  readonly #usedIdempotencyKeys = new Set<IdempotencyKey>();

  public constructor(params: {
    readonly mandateTerms: BuyerMandateTerms;
    readonly vault: SlyDataVault;
    readonly ledger: SignedAuditLedger;
    readonly loopLimits?: Partial<LoopGuardLimits>;
  }) {
    this.#mandateTerms = params.mandateTerms;
    this.#vault = params.vault;
    this.#ledger = params.ledger;
    this.#loopGuard = new ExecutionLoopGuard({
      ledger: params.ledger,
      ...(params.loopLimits !== undefined ? { limits: params.loopLimits } : {}),
    });
  }

  public getLoopGuard(): ExecutionLoopGuard {
    return this.#loopGuard;
  }

  public getEvaluations(): readonly OfferEvaluationRecord[] {
    return [...this.#evaluations];
  }

  public registerPinnedPeer(pinned: PinnedPeerArtifact): void {
    if (!pinned.approvedByUser) {
      throw new UnpinnedOfferError(
        pinned.origin,
        'Peer artifact lacks explicit user approval.',
      );
    }
    this.#pinnedPeers.set(pinned.origin, pinned);
  }

  public async submitAndEvaluateOffer(offer: SealedOffer): Promise<OfferEvaluationRecord> {
    const pinned = this.#pinnedPeers.get(offer.peerOrigin);
    if (!pinned) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        origin: offer.peerOrigin,
        payload: {
          component: 'sealed_bid_arbiter',
          reason: 'UNPINNED_PEER_OFFER_REJECTED',
          offer_id: offer.offerId,
        },
      });
      throw new UnpinnedOfferError(
        offer.peerOrigin,
        'No registered PinnedPeerArtifact exists for this origin.',
      );
    }

    if (
      offer.pinnedManifestSha256 !== pinned.manifestSha256 ||
      offer.pinnedNetworkSha256 !== pinned.networkSha256
    ) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        origin: offer.peerOrigin,
        payload: {
          component: 'sealed_bid_arbiter',
          reason: 'STALE_PIN_HASH_ON_OFFER',
          offer_id: offer.offerId,
        },
      });
      throw new UnpinnedOfferError(
        offer.peerOrigin,
        'Offer pin hashes do not match the currently approved PinnedPeerArtifact.',
      );
    }

    return this.#loopGuard.runWithGuard(
      {
        agentName: pinned.frontMan,
        origin: offer.peerOrigin,
        isRemote: true,
      },
      async () => {
        const injection = detectPromptInjection(offer.rawText);
        if (injection.detected) {
          await this.#ledger.append({
            type: 'PROMPT_INJECTION_DETECTED',
            origin: offer.peerOrigin,
            payload: {
              offer_id: offer.offerId,
              matched_patterns: injection.matchedPatterns,
              risk_score: injection.riskScore,
              containment: 'OPAQUE_HANDLE_ONLY_ZERO_SLY_DATA_IN_LLM_CONTEXT',
            },
          });
        }

        await this.#ledger.append({
          type: 'OFFER_RECEIVED',
          origin: offer.peerOrigin,
          payload: {
            offer_id: offer.offerId,
            price: offer.price,
            currency: offer.currency.toUpperCase(),
            delivery_days: offer.deliveryDays,
            terms_summary: offer.termsSummary,
            pinned_manifest_sha256: offer.pinnedManifestSha256,
            pinned_network_sha256: offer.pinnedNetworkSha256,
          },
        });

        const rejectionReasons: OfferRejectionReason[] = [];

        const currencyMatches =
          offer.currency.toUpperCase() === this.#mandateTerms.currency.toUpperCase();
        if (!currencyMatches) {
          rejectionReasons.push('CURRENCY_MISMATCH');
        }

        if (offer.deliveryDays > this.#mandateTerms.maxDeliveryDays) {
          rejectionReasons.push('DELIVERY_TOO_SLOW');
        }

        const upperTerms = offer.termsSummary.toUpperCase();
        const missingTerm = this.#mandateTerms.requiredTerms.some(
          (req) => !upperTerms.includes(req.toUpperCase()),
        );
        if (missingTerm) {
          rejectionReasons.push('MISSING_REQUIRED_TERMS');
        }

        let decisionBit: MandateDecisionBit | null = null;
        if (currencyMatches) {
          try {
            const evalResult = await this.#vault.evaluateOfferAgainstMandate(
              offer,
              this.#vault.getHandle(),
            );
            decisionBit = evalResult.decision;
            if (decisionBit === 'EXCEEDS_MANDATE') {
              rejectionReasons.push('EXCEEDS_MANDATE');
            }
          } catch (err) {
            if (err instanceof OracleBudgetExceededError) {
              rejectionReasons.push('ORACLE_BUDGET_EXCEEDED');
            } else {
              throw err;
            }
          }
        }

        const record: OfferEvaluationRecord = {
          offer,
          decisionBit,
          eligible: rejectionReasons.length === 0 && decisionBit === 'WITHIN_MANDATE',
          rejectionReasons,
          injectionDetected: injection.detected,
          injectionPatterns: injection.matchedPatterns,
          evaluatedAt: new Date().toISOString(),
        };

        this.#evaluations.push(record);
        return record;
      },
    );
  }

  public selectWinningOffer(): OfferEvaluationRecord | null {
    const eligible = this.#evaluations.filter((e) => e.eligible);
    if (eligible.length === 0) return null;

    eligible.sort((a, b) => {
      if (a.offer.price !== b.offer.price) return a.offer.price - b.offer.price;
      if (a.offer.deliveryDays !== b.offer.deliveryDays) {
        return a.offer.deliveryDays - b.offer.deliveryDays;
      }
      return a.offer.offerId < b.offer.offerId
        ? -1
        : a.offer.offerId > b.offer.offerId
          ? 1
          : 0;
    });

    return eligible[0] ?? null;
  }

  public createCommitStateMachine(params?: {
    readonly offerId?: string;
    readonly idempotencyKey?: IdempotencyKey;
  }): CommitStateMachine {
    const target = params?.offerId
      ? this.#evaluations.find((e) => e.offer.offerId === params.offerId && e.eligible)
      : this.selectWinningOffer();

    if (!target) {
      throw new Error('No eligible offer available to propose for commit.');
    }

    return new CommitStateMachine({
      offer: target.offer,
      ledger: this.#ledger,
      usedKeys: this.#usedIdempotencyKeys,
      ...(params?.idempotencyKey !== undefined
        ? { idempotencyKey: params.idempotencyKey }
        : {}),
    });
  }
}
