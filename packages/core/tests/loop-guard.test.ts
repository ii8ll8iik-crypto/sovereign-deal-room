import { describe, expect, it } from 'vitest';
import {
  ExecutionLoopGuard,
  LoopGuardError,
  SignedAuditLedger,
  parsePinnedOrigin,
  type BuyerMandateTerms,
} from '../src/index.js';

const MANDATE: BuyerMandateTerms = {
  itemDescription: 'Loop Guard Timer Tests',
  quantity: 10,
  currency: 'USD',
  maxDeliveryDays: 7,
  requiredTerms: ['FOB_DESTINATION', 'NET_30'],
};

describe('ExecutionLoopGuard — Human-Wait Pause / Resume', () => {
  it('excludes human-wait time inside withPausedTimer and nested pause/resume from TIMEOUT_EXCEEDED', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const guard = new ExecutionLoopGuard({
      ledger,
      limits: { maxElapsedMs: 5_000, maxDepth: 6, maxInvocations: 10 },
      nowMs: 1_000,
    });
    const alphaOrigin = parsePinnedOrigin('https://sovereign-peer-alpha.pages.dev');

    // Simulate 1s of active agent execution
    const r1 = await guard.enter({
      agentName: 'deal_coordinator',
      origin: alphaOrigin,
      isRemote: true,
      nowMs: 2_000,
    });
    r1();

    // Simulate user reading ConsentModal for 60 seconds (well over 5s maxElapsedMs)
    let clock = 2_000;
    await guard.withPausedTimer(
      async () => {
        clock += 20_000;
        // Nested pause while commit/sub-dialog is active
        guard.pause(clock);
        clock += 40_000;
        guard.resume(clock);
        // Even checking enter() while paused must stay frozen at 1s elapsed
        const rPaused = await guard.enter({
          agentName: 'during_pause',
          nowMs: clock,
        });
        rPaused();
      },
      { nowMs: () => clock },
    );

    expect(guard.getStats().isPaused).toBe(false);
    expect(guard.getStats().pausedMs).toBe(60_000);

    // 2s more of active execution after resume => 3s effective elapsed (<= 5s) -> PASS
    const r2 = await guard.enter({
      agentName: 'sales_agent',
      origin: alphaOrigin,
      isRemote: true,
      nowMs: 64_000,
    });
    r2();

    // 3s more of active execution => 6s effective elapsed (> 5s) -> MUST throw TIMEOUT_EXCEEDED
    await expect(
      guard.enter({
        agentName: 'sales_agent',
        origin: alphaOrigin,
        isRemote: true,
        nowMs: 67_000,
      }),
    ).rejects.toThrow(LoopGuardError);

    const events = ledger.getEvents();
    const timeoutEv = events.find(
      (e) => e.type === 'LOOP_GUARD_TRIGGERED' && e.payload.code === 'TIMEOUT_EXCEEDED',
    );
    expect(timeoutEv).toBeDefined();
    expect(timeoutEv?.payload.elapsed_ms).toBe(6_000);
    expect(timeoutEv?.payload.paused_ms).toBe(60_000);
  });

  it('clears paused time cleanly when resetElapsedClock is called for a new round', async () => {
    const ledger = await SignedAuditLedger.create({ mandateTerms: MANDATE });
    const guard = new ExecutionLoopGuard({
      ledger,
      limits: { maxElapsedMs: 2_000 },
      nowMs: 100,
    });

    guard.pause(200);
    guard.resume(10_200);
    expect(guard.getStats().pausedMs).toBe(10_000);

    guard.resetElapsedClock(20_000);
    expect(guard.getStats().pausedMs).toBe(0);

    const rOk = await guard.enter({ agentName: 'fresh_round', nowMs: 21_500 });
    rOk();

    await expect(
      guard.enter({ agentName: 'fresh_round_late', nowMs: 22_500 }),
    ).rejects.toThrow(/TIMEOUT_EXCEEDED/);
  });
});
