import type { PinnedOrigin } from '../types/index.js';
import type { SignedAuditLedger } from '../receipt/index.js';

export type LoopGuardViolationCode =
  | 'CYCLE_DETECTED'
  | 'MAX_DEPTH_EXCEEDED'
  | 'MAX_INVOCATIONS_EXCEEDED'
  | 'MAX_REMOTE_CALLS_EXCEEDED'
  | 'TIMEOUT_EXCEEDED';

export class LoopGuardError extends Error {
  public readonly code: LoopGuardViolationCode;
  public readonly nodeId: string;

  public constructor(code: LoopGuardViolationCode, nodeId: string, message: string) {
    super(message);
    this.name = 'LoopGuardError';
    this.code = code;
    this.nodeId = nodeId;
  }
}

export interface LoopGuardLimits {
  readonly maxDepth: number;
  readonly maxInvocations: number;
  readonly maxRemoteCalls: number;
  readonly maxElapsedMs: number;
  readonly maxSelfReentry: number;
}

export const DEFAULT_LOOP_GUARD_LIMITS: LoopGuardLimits = {
  maxDepth: 6,
  maxInvocations: 20,
  maxRemoteCalls: 10,
  maxElapsedMs: 30_000,
  maxSelfReentry: 2,
};

/**
 * Bounded Execution & Cycle Guard (MVP Profile 0.3 §§3.1, 3.2.9 & 6).
 * - Blocks mutual/indirect cycles (A -> B -> A while A is active).
 * - Permits legitimate repeated sibling invocations (A -> B, return, A -> B).
 * - Permits bounded direct self-reentry when allowSelfReentry is explicitly enabled.
 */
export class ExecutionLoopGuard {
  readonly #limits: LoopGuardLimits;
  readonly #ledger: SignedAuditLedger;
  readonly #stack: string[] = [];
  readonly #selfReentryCounts = new Map<string, number>();
  #startedAtMs: number;
  #invocations = 0;
  #remoteCalls = 0;

  public constructor(params: {
    readonly ledger: SignedAuditLedger;
    readonly limits?: Partial<LoopGuardLimits>;
    readonly nowMs?: number;
  }) {
    this.#ledger = params.ledger;
    this.#limits = {
      ...DEFAULT_LOOP_GUARD_LIMITS,
      ...(params.limits ?? {}),
    };
    this.#startedAtMs = params.nowMs ?? Date.now();
  }

  /** Resets the elapsed execution timer when a user-initiated round starts. */
  public resetElapsedClock(nowMs?: number): void {
    this.#startedAtMs = nowMs ?? Date.now();
  }

  public getStats(): {
    readonly activeDepth: number;
    readonly totalInvocations: number;
    readonly remoteCalls: number;
    readonly limits: LoopGuardLimits;
  } {
    return {
      activeDepth: this.#stack.length,
      totalInvocations: this.#invocations,
      remoteCalls: this.#remoteCalls,
      limits: { ...this.#limits },
    };
  }

  public async enter(params: {
    readonly agentName: string;
    readonly origin?: PinnedOrigin;
    readonly isRemote?: boolean;
    readonly allowSelfReentry?: boolean;
    readonly nowMs?: number;
  }): Promise<() => void> {
    const nodeId = `${params.origin ?? 'local'}::${params.agentName}`;
    const now = params.nowMs ?? Date.now();

    if (now - this.#startedAtMs > this.#limits.maxElapsedMs) {
      await this.#trip('TIMEOUT_EXCEEDED', nodeId, params.origin, {
        elapsed_ms: now - this.#startedAtMs,
        max_elapsed_ms: this.#limits.maxElapsedMs,
      });
    }

    if (this.#invocations + 1 > this.#limits.maxInvocations) {
      await this.#trip('MAX_INVOCATIONS_EXCEEDED', nodeId, params.origin, {
        invocations: this.#invocations + 1,
        max_invocations: this.#limits.maxInvocations,
      });
    }

    if (params.isRemote && this.#remoteCalls + 1 > this.#limits.maxRemoteCalls) {
      await this.#trip('MAX_REMOTE_CALLS_EXCEEDED', nodeId, params.origin, {
        remote_calls: this.#remoteCalls + 1,
        max_remote_calls: this.#limits.maxRemoteCalls,
      });
    }

    if (this.#stack.length + 1 > this.#limits.maxDepth) {
      await this.#trip('MAX_DEPTH_EXCEEDED', nodeId, params.origin, {
        depth: this.#stack.length + 1,
        max_depth: this.#limits.maxDepth,
      });
    }

    const activeIndex = this.#stack.indexOf(nodeId);
    const isDirectSelfReentry =
      activeIndex !== -1 && activeIndex === this.#stack.length - 1;
    let incrementedSelfReentry = false;

    if (activeIndex !== -1) {
      if (isDirectSelfReentry && params.allowSelfReentry) {
        const count = this.#selfReentryCounts.get(nodeId) ?? 0;
        if (count >= this.#limits.maxSelfReentry) {
          await this.#trip('CYCLE_DETECTED', nodeId, params.origin, {
            reason: 'SELF_REENTRY_LIMIT_EXCEEDED',
            count: count + 1,
            max_self_reentry: this.#limits.maxSelfReentry,
          });
        }
        this.#selfReentryCounts.set(nodeId, count + 1);
        incrementedSelfReentry = true;
      } else {
        await this.#trip('CYCLE_DETECTED', nodeId, params.origin, {
          active_stack: [...this.#stack, nodeId],
        });
      }
    }

    this.#invocations += 1;
    if (params.isRemote) {
      this.#remoteCalls += 1;
    }
    this.#stack.push(nodeId);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const idx = this.#stack.lastIndexOf(nodeId);
      if (idx !== -1) {
        this.#stack.splice(idx, 1);
      }
      if (incrementedSelfReentry) {
        const current = this.#selfReentryCounts.get(nodeId) ?? 0;
        if (current <= 1) {
          this.#selfReentryCounts.delete(nodeId);
        } else {
          this.#selfReentryCounts.set(nodeId, current - 1);
        }
      }
    };
  }

  public async runWithGuard<T>(
    params: {
      readonly agentName: string;
      readonly origin?: PinnedOrigin;
      readonly isRemote?: boolean;
      readonly allowSelfReentry?: boolean;
    },
    fn: () => Promise<T>,
  ): Promise<T> {
    const release = await this.enter(params);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async #trip(
    code: LoopGuardViolationCode,
    nodeId: string,
    origin: PinnedOrigin | undefined,
    details: Readonly<Record<string, unknown>>,
  ): Promise<never> {
    await this.#ledger.append({
      type: 'LOOP_GUARD_TRIGGERED',
      ...(origin !== undefined ? { origin } : {}),
      payload: {
        code,
        node_id: nodeId,
        ...details,
      },
    });
    throw new LoopGuardError(
      code,
      nodeId,
      `Execution guard halted "${nodeId}" (${code}).`,
    );
  }
}
