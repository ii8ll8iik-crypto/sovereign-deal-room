import type {
  CommitState,
  DealReceipt,
  PinnedOrigin,
} from '../types/index.js';

export interface ReplayedAdversaryBound {
  readonly peerOrigin: PinnedOrigin;
  readonly lowerBound: number | null;
  readonly upperBound: number | null;
  readonly bitsUsed: number;
}

export interface ForensicViolation {
  readonly seq: number | null;
  readonly code:
    | 'UNPINNED_OFFER'
    | 'TOCTOU_STALE_OFFER'
    | 'ILLEGAL_FSM_TRANSITION'
    | 'AUTO_RETRY_AFTER_UNKNOWN'
    | 'SLY_DATA_FIELD_LEAK'
    | 'WINNER_NOT_ELIGIBLE'
    | 'FINAL_STATE_MISMATCH';
  readonly detail: string;
}

export interface ForensicReplayReport {
  readonly passed: boolean;
  readonly checkedEvents: number;
  readonly pinnedOrigins: readonly PinnedOrigin[];
  readonly replayedCommitStates: readonly CommitState[];
  readonly adversaryBounds: readonly ReplayedAdversaryBound[];
  readonly violations: readonly ForensicViolation[];
}

const LEGAL_FSM_EDGES: Readonly<Record<CommitState, readonly CommitState[]>> = {
  PROPOSED: ['USER_REVIEWED', 'FAILED_SAFE'],
  USER_REVIEWED: ['DISPATCHING', 'FAILED_SAFE'],
  DISPATCHING: ['VERIFIED_COMMITTED', 'FAILED_SAFE', 'UNKNOWN_OUTCOME'],
  UNKNOWN_OUTCOME: ['VERIFIED_COMMITTED', 'FAILED_SAFE'],
  VERIFIED_COMMITTED: [],
  FAILED_SAFE: [],
};

const FORBIDDEN_SLY_KEYS = new Set([
  'secretCeiling',
  'secret_ceiling',
  'rawCeiling',
  'raw_ceiling',
  'apiKey',
  'api_key',
]);

/**
 * Deterministic Forensic Execution Replay:
 * Independently replays protocol invariants from events[0..N-1] to prove not only
 * cryptographic authenticity, but semantic execution integrity:
 *   1. Pinning & Anti-TOCTOU continuity for every pinned offer.
 *   2. Strict Commit FSM legality (mandatory USER_REVIEWED, no auto-retry after UNKNOWN_OUTCOME).
 *   3. 1-bit sly_data non-disclosure & exact adversary knowledge interval reconstruction.
 *   4. Winner consistency against pinned & WITHIN_MANDATE offers.
 */
export function replayDealReceiptForensics(receipt: DealReceipt): ForensicReplayReport {
  const violations: ForensicViolation[] = [];
  const activePins = new Map<
    PinnedOrigin,
    { manifestSha256: string; networkSha256: string; poisoned: boolean }
  >();
  const offerPrices = new Map<string, { origin: PinnedOrigin; price: number }>();
  const withinMandateOrigins = new Set<PinnedOrigin>();
  const bounds = new Map<
    PinnedOrigin,
    { lowerBound: number | null; upperBound: number | null; bitsUsed: number }
  >();

  let currentCommitState: CommitState | null = null;
  let sawUnknownOutcome = false;
  const replayedCommitStates: CommitState[] = [];

  if (receipt.sly_data_disclosed) {
    violations.push({
      seq: null,
      code: 'SLY_DATA_FIELD_LEAK',
      detail: 'Receipt envelope marks sly_data_disclosed = true.',
    });
  }

  for (const ev of receipt.events) {
    const p = ev.payload;

    for (const k of Object.keys(p)) {
      if (FORBIDDEN_SLY_KEYS.has(k)) {
        violations.push({
          seq: ev.seq,
          code: 'SLY_DATA_FIELD_LEAK',
          detail: `Forbidden secret field "${k}" present in audit event payload.`,
        });
      }
    }

    if (ev.type === 'PEER_PINNED' && ev.origin) {
      const m = typeof p.manifest_sha256 === 'string' ? p.manifest_sha256 : '';
      const n = typeof p.network_sha256 === 'string' ? p.network_sha256 : '';
      activePins.set(ev.origin, { manifestSha256: m, networkSha256: n, poisoned: false });
    } else if (ev.type === 'TOCTOU_VIOLATION' && ev.origin) {
      const existing = activePins.get(ev.origin);
      if (existing) {
        existing.poisoned = true;
      }
    } else if (ev.type === 'OFFER_RECEIVED' && ev.origin) {
      const offerId = typeof p.offer_id === 'string' ? p.offer_id : null;
      const price = typeof p.price === 'number' ? p.price : null;
      if (offerId && price !== null) {
        offerPrices.set(offerId, { origin: ev.origin, price });
      }
      const pm = typeof p.pinned_manifest_sha256 === 'string' ? p.pinned_manifest_sha256 : null;
      const pn = typeof p.pinned_network_sha256 === 'string' ? p.pinned_network_sha256 : null;
      if (pm && pn) {
        const pin = activePins.get(ev.origin);
        if (!pin) {
          violations.push({
            seq: ev.seq,
            code: 'UNPINNED_OFFER',
            detail: `Offer "${offerId ?? 'unknown'}" from ${ev.origin} has no prior PEER_PINNED event.`,
          });
        } else if (pin.poisoned) {
          violations.push({
            seq: ev.seq,
            code: 'TOCTOU_STALE_OFFER',
            detail: `Offer "${offerId ?? 'unknown'}" accepted from ${ev.origin} after TOCTOU_VIOLATION without re-pinning.`,
          });
        } else if (pin.manifestSha256 !== pm || pin.networkSha256 !== pn) {
          violations.push({
            seq: ev.seq,
            code: 'TOCTOU_STALE_OFFER',
            detail: `Offer "${offerId ?? 'unknown'}" pin hashes diverge from active PEER_PINNED digest.`,
          });
        }
      }
    } else if (ev.type === 'SLY_DATA_EVALUATED' && ev.origin) {
      const bit = p.decision_bit;
      const offerId = typeof p.offer_id === 'string' ? p.offer_id : '';
      const knownOffer = offerPrices.get(offerId);
      const entry = bounds.get(ev.origin) ?? {
        lowerBound: null,
        upperBound: null,
        bitsUsed: 0,
      };
      entry.bitsUsed += 1;
      if (bit === 'WITHIN_MANDATE') {
        withinMandateOrigins.add(ev.origin);
        if (knownOffer) {
          entry.lowerBound =
            entry.lowerBound === null
              ? knownOffer.price
              : Math.max(entry.lowerBound, knownOffer.price);
        }
      } else if (bit === 'EXCEEDS_MANDATE') {
        if (knownOffer) {
          entry.upperBound =
            entry.upperBound === null
              ? knownOffer.price
              : Math.min(entry.upperBound, knownOffer.price);
        }
      }
      bounds.set(ev.origin, entry);
    } else if (ev.type === 'COMMIT_STATE_CHANGED') {
      const from = typeof p.from === 'string' ? (p.from as CommitState) : null;
      const to = typeof p.to === 'string' ? (p.to as CommitState) : null;

      if (!from || !to) {
        violations.push({
          seq: ev.seq,
          code: 'ILLEGAL_FSM_TRANSITION',
          detail: 'COMMIT_STATE_CHANGED missing explicit "from" or "to" state.',
        });
      } else {
        if (currentCommitState === null && from !== 'PROPOSED') {
          violations.push({
            seq: ev.seq,
            code: 'ILLEGAL_FSM_TRANSITION',
            detail: `Commit FSM started in "${from}" instead of "PROPOSED".`,
          });
        } else if (currentCommitState !== null && from !== currentCommitState) {
          violations.push({
            seq: ev.seq,
            code: 'ILLEGAL_FSM_TRANSITION',
            detail: `Commit FSM continuity broken: expected from="${currentCommitState}", got "${from}".`,
          });
        }

        const legalNext: readonly CommitState[] = (LEGAL_FSM_EDGES as Record<string, readonly CommitState[]>)[from] ?? [];
        if (!legalNext.includes(to)) {
          violations.push({
            seq: ev.seq,
            code:
              from === 'UNKNOWN_OUTCOME' && to === 'DISPATCHING'
                ? 'AUTO_RETRY_AFTER_UNKNOWN'
                : 'ILLEGAL_FSM_TRANSITION',
            detail: `Illegal Commit FSM edge ${from} -> ${to}.`,
          });
        }

        if (sawUnknownOutcome && to === 'DISPATCHING') {
          violations.push({
            seq: ev.seq,
            code: 'AUTO_RETRY_AFTER_UNKNOWN',
            detail: 'Automatic retry into DISPATCHING occurred after UNKNOWN_OUTCOME.',
          });
        }

        if (to === 'UNKNOWN_OUTCOME') {
          sawUnknownOutcome = true;
        }
        currentCommitState = to;
        replayedCommitStates.push(to);
      }
    }
  }

  if (currentCommitState !== null && receipt.final_state !== currentCommitState) {
    violations.push({
      seq: null,
      code: 'FINAL_STATE_MISMATCH',
      detail: `Receipt final_state "${receipt.final_state}" disagrees with replayed FSM state "${currentCommitState}".`,
    });
  }

  if (receipt.winner_origin !== null && withinMandateOrigins.size > 0) {
    if (!withinMandateOrigins.has(receipt.winner_origin)) {
      violations.push({
        seq: null,
        code: 'WINNER_NOT_ELIGIBLE',
        detail: `Declared winner_origin "${receipt.winner_origin}" never received a WITHIN_MANDATE evaluation.`,
      });
    }
    const winnerPin = activePins.get(receipt.winner_origin);
    if (winnerPin?.poisoned) {
      violations.push({
        seq: null,
        code: 'TOCTOU_STALE_OFFER',
        detail: `Declared winner_origin "${receipt.winner_origin}" suffered an unrecovered TOCTOU_VIOLATION.`,
      });
    }
  }

  return {
    passed: violations.length === 0,
    checkedEvents: receipt.events.length,
    pinnedOrigins: Array.from(activePins.keys()),
    replayedCommitStates,
    adversaryBounds: Array.from(bounds.entries()).map(([peerOrigin, b]) => ({
      peerOrigin,
      ...b,
    })),
    violations,
  };
}
