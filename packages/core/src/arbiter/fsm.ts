import {
  parseIdempotencyKey,
  type CommitProposal,
  type CommitRecord,
  type CommitState,
  type CommitTransitionEntry,
  type IdempotencyKey,
  type SealedOffer,
} from '../types/index.js';
import type { SignedAuditLedger } from '../receipt/index.js';

const ALLOWED_TRANSITIONS: Readonly<Record<CommitState, readonly CommitState[]>> = {
  PROPOSED: ['USER_REVIEWED', 'FAILED_SAFE'],
  USER_REVIEWED: ['DISPATCHING', 'FAILED_SAFE'],
  DISPATCHING: ['VERIFIED_COMMITTED', 'FAILED_SAFE', 'UNKNOWN_OUTCOME'],
  // Manual reconciliation only — never automatic retry
  UNKNOWN_OUTCOME: ['VERIFIED_COMMITTED', 'FAILED_SAFE'],
  VERIFIED_COMMITTED: [],
  FAILED_SAFE: [],
};

export class InvalidTransitionError extends Error {
  public readonly from: CommitState;
  public readonly to: CommitState;

  public constructor(from: CommitState, to: CommitState, detail?: string) {
    super(
      `Illegal Commit FSM transition: ${from} -> ${to}.${detail ? ` ${detail}` : ''}`,
    );
    this.name = 'InvalidTransitionError';
    this.from = from;
    this.to = to;
  }
}

export class AutoRetryBlockedError extends Error {
  public readonly idempotencyKey: IdempotencyKey;
  public readonly state: CommitState;

  public constructor(idempotencyKey: IdempotencyKey, state: CommitState) {
    super(
      `Automatic retry blocked for key "${idempotencyKey}" in state "${state}". Manual reconciliation is required per MVP Profile 0.3 §§3.1 & 5.`,
    );
    this.name = 'AutoRetryBlockedError';
    this.idempotencyKey = idempotencyKey;
    this.state = state;
  }
}

export type CommitDispatchResult =
  | {
      readonly status: 'VERIFIED_COMMITTED';
      readonly externalReceiptRef?: string;
    }
  | {
      readonly status: 'FAILED_SAFE';
      readonly reason: string;
    }
  | {
      readonly status: 'UNKNOWN';
      readonly reason: string;
    };

export type CommitExecutor = (
  proposal: CommitProposal,
  signal: AbortSignal,
) => Promise<CommitDispatchResult>;

export function mintIdempotencyKey(prefix = 'sdr'): IdempotencyKey {
  const raw = `${prefix}-${globalThis.crypto.randomUUID()}`;
  return parseIdempotencyKey(raw);
}

/**
 * Pillar 4: Strict UNKNOWN_OUTCOME Finite State Machine.
 * Enforces user-owned review before dispatch, locks automatic retries on any
 * mid-commit timeout/disconnect, and logs every state transition to the signed ledger.
 */
export class CommitStateMachine {
  #state: CommitState = 'PROPOSED';
  readonly #proposal: CommitProposal;
  readonly #ledger: SignedAuditLedger;
  readonly #history: CommitTransitionEntry[] = [];
  readonly #usedKeys: Set<IdempotencyKey>;
  #autoRetryLocked = false;
  #manualResolutionNote: string | undefined;

  public constructor(params: {
    readonly offer: SealedOffer;
    readonly ledger: SignedAuditLedger;
    readonly idempotencyKey?: IdempotencyKey;
    readonly usedKeys?: Set<IdempotencyKey>;
  }) {
    const idempotencyKey = params.idempotencyKey ?? mintIdempotencyKey();
    const usedKeys = params.usedKeys ?? new Set<IdempotencyKey>();
    if (usedKeys.has(idempotencyKey)) {
      throw new AutoRetryBlockedError(idempotencyKey, 'DISPATCHING');
    }

    this.#proposal = Object.freeze({
      idempotencyKey,
      offer: params.offer,
      proposedAt: new Date().toISOString(),
    });
    this.#ledger = params.ledger;
    this.#usedKeys = usedKeys;
  }

  public getState(): CommitState {
    return this.#state;
  }

  public isAutoRetryLocked(): boolean {
    return this.#autoRetryLocked;
  }

  public getRecord(): CommitRecord {
    return {
      state: this.#state,
      proposal: this.#proposal,
      history: [...this.#history],
      autoRetryLocked: this.#autoRetryLocked,
      ...(this.#manualResolutionNote !== undefined
        ? { manualResolutionNote: this.#manualResolutionNote }
        : {}),
    };
  }

  public async approveByUser(note = 'User reviewed destination, terms, and price.'): Promise<CommitRecord> {
    if (this.#state !== 'PROPOSED') {
      throw new InvalidTransitionError(
        this.#state,
        'USER_REVIEWED',
        'Only a PROPOSED commit can be approved by the user.',
      );
    }
    await this.#transition('USER_REVIEWED', note);
    return this.getRecord();
  }

  public async abortBeforeDispatch(reason: string): Promise<CommitRecord> {
    if (this.#state !== 'PROPOSED' && this.#state !== 'USER_REVIEWED') {
      throw new InvalidTransitionError(
        this.#state,
        'FAILED_SAFE',
        'Cannot abort before dispatch once execution has begun.',
      );
    }
    await this.#transition('FAILED_SAFE', reason);
    return this.getRecord();
  }

  public async dispatchCommit(
    executor: CommitExecutor,
    options?: {
      readonly timeoutMs?: number;
      readonly simulateDropMidCommit?: boolean;
    },
  ): Promise<CommitRecord> {
    if (this.#autoRetryLocked || this.#state === 'UNKNOWN_OUTCOME') {
      throw new AutoRetryBlockedError(this.#proposal.idempotencyKey, this.#state);
    }

    if (this.#state === 'DISPATCHING' || this.#state === 'VERIFIED_COMMITTED') {
      throw new AutoRetryBlockedError(this.#proposal.idempotencyKey, this.#state);
    }

    if (this.#state !== 'USER_REVIEWED') {
      throw new InvalidTransitionError(
        this.#state,
        'DISPATCHING',
        'User-owned review (approveByUser) is mandatory before dispatch.',
      );
    }

    if (this.#usedKeys.has(this.#proposal.idempotencyKey)) {
      this.#autoRetryLocked = true;
      throw new AutoRetryBlockedError(this.#proposal.idempotencyKey, this.#state);
    }

    const timeoutMs = options?.timeoutMs ?? 10_000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError('timeoutMs must be a positive finite number.');
    }

    this.#usedKeys.add(this.#proposal.idempotencyKey);
    await this.#transition(
      'DISPATCHING',
      'Commit request dispatched after explicit user approval.',
      { idempotency_key: this.#proposal.idempotencyKey },
    );

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      if (options?.simulateDropMidCommit) {
        controller.abort();
        throw new Error('Simulated network drop mid-commit after dispatch began.');
      }

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Commit dispatch timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      });

      const executionPromise = executor(this.#proposal, controller.signal);
      // Prevent unhandled rejection if timeout settles first
      executionPromise.catch(() => undefined);

      const outcome = await Promise.race([executionPromise, timeoutPromise]);

      if (outcome.status === 'VERIFIED_COMMITTED') {
        await this.#transition(
          'VERIFIED_COMMITTED',
          'Remote peer returned verified commit confirmation.',
          {
            idempotency_key: this.#proposal.idempotencyKey,
            ...(outcome.externalReceiptRef !== undefined
              ? { external_receipt_ref: outcome.externalReceiptRef }
              : {}),
          },
        );
      } else if (outcome.status === 'FAILED_SAFE') {
        await this.#transition('FAILED_SAFE', outcome.reason, {
          idempotency_key: this.#proposal.idempotencyKey,
        });
      } else {
        await this.#lockUnknownOutcome(outcome.reason);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await this.#lockUnknownOutcome(reason);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }

    return this.getRecord();
  }

  public async resolveUnknownManually(params: {
    readonly confirmedByUser: boolean;
    readonly resolution: 'VERIFIED_COMMITTED' | 'FAILED_SAFE';
    readonly note: string;
  }): Promise<CommitRecord> {
    if (this.#state !== 'UNKNOWN_OUTCOME') {
      throw new InvalidTransitionError(
        this.#state,
        params.resolution,
        'Manual reconciliation applies only to UNKNOWN_OUTCOME records.',
      );
    }

    if (!params.confirmedByUser) {
      throw new Error('Manual reconciliation requires explicit user confirmation.');
    }

    const trimmedNote = params.note.trim();
    if (!trimmedNote) {
      throw new Error('Manual reconciliation requires a non-empty verification note.');
    }

    this.#manualResolutionNote = trimmedNote;
    this.#autoRetryLocked = false;
    await this.#transition(params.resolution, trimmedNote, {
      idempotency_key: this.#proposal.idempotencyKey,
      resolution_source: 'manual_user_verification',
    });
    return this.getRecord();
  }

  async #lockUnknownOutcome(reason: string): Promise<void> {
    this.#autoRetryLocked = true;
    await this.#transition('UNKNOWN_OUTCOME', reason, {
      idempotency_key: this.#proposal.idempotencyKey,
      auto_retry_locked: true,
    });
    await this.#ledger.append({
      type: 'UNKNOWN_OUTCOME_LOCKED',
      origin: this.#proposal.offer.peerOrigin,
      payload: {
        offer_id: this.#proposal.offer.offerId,
        idempotency_key: this.#proposal.idempotencyKey,
        reason,
        auto_retry_locked: true,
      },
    });
  }

  async #transition(
    to: CommitState,
    reason: string,
    extraPayload?: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    const allowed = ALLOWED_TRANSITIONS[this.#state];
    if (!allowed.includes(to)) {
      throw new InvalidTransitionError(this.#state, to, reason);
    }

    const from = this.#state;
    const at = new Date().toISOString();
    this.#state = to;
    this.#history.push({ from, to, at, reason });

    await this.#ledger.append({
      type: 'COMMIT_STATE_CHANGED',
      origin: this.#proposal.offer.peerOrigin,
      payload: {
        offer_id: this.#proposal.offer.offerId,
        from,
        to,
        reason,
        ...(extraPayload ?? {}),
      },
      timestamp: at,
    });
  }
}
