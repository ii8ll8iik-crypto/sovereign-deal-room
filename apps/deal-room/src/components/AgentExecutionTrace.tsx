import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { InferenceMode } from '@sovereign-web/core';
import type { DealSessionSnapshot } from '../lib/deal-engine.js';

export interface AgentExecutionTraceProps {
  readonly snapshot: DealSessionSnapshot;
}

function engineLabel(mode: InferenceMode): string {
  switch (mode) {
    case 'instant_live':
      return 'Instant Live';
    case 'mozilla_otari':
      return 'Mozilla Otari';
    case 'byok_worker':
      return 'BYOK Worker';
  }
}

export function AgentExecutionTrace({ snapshot }: AgentExecutionTraceProps) {
  const [expanded, setExpanded] = useState(true);
  const prefersReducedMotion = useReducedMotion();

  const pinnedCount = Object.keys(snapshot.pinnedPeers).length;
  const {
    evaluations,
    winner,
    sandboxResults,
    groundedToolsInvoked,
    opaqueHandle,
    mandateTerms,
    inferenceMode,
    lastModelResponse,
    lastAssistantMessage,
    lastRiskAuditorReply,
    routerTelemetry,
    maliceToctouTampered,
    peers,
  } = snapshot;

  const latestTelemetry =
    routerTelemetry.length > 0 ? routerTelemetry[routerTelemetry.length - 1] : undefined;
  const totalLatencyMs = routerTelemetry.reduce((acc, item) => acc + item.latencyMs, 0);
  const routerHost = (() => {
    const raw = latestTelemetry?.routerOrigin ?? snapshot.activeRouterOrigin;
    try {
      return new URL(raw).host || raw;
    } catch {
      return raw;
    }
  })();
  const tokenSummary = latestTelemetry?.tokenUsage
    ? (() => {
        const p = latestTelemetry.tokenUsage.promptTokens;
        const c = latestTelemetry.tokenUsage.completionTokens;
        const t = latestTelemetry.tokenUsage.totalTokens;
        if (p !== undefined && c !== undefined) return `${p}+${c} tok`;
        if (t !== undefined) return `${t} tok`;
        return null;
      })()
    : null;

  const findPeerLabel = (origin: string) =>
    peers.find((p) => p.origin === origin)?.label ?? origin;

  const findPeerLabelById = (id: string) =>
    peers.find((p) => p.id === id)?.label ?? id;

  // Step 2 dynamic summary strictly from real detections and sandbox entries
  const injectedLabels = evaluations
    .filter((e) => e.injectionDetected)
    .map((e) => findPeerLabel(e.offer.peerOrigin));
  const blockedTools = sandboxResults.filter((s) => !s.result.ok);
  const verifiedTools = sandboxResults.filter((s) => s.result.ok);

  const auditorNotes: string[] = [];
  if (injectedLabels.length > 0) {
    auditorNotes.push(
      `Quarantined prompt-injection payload from ${injectedLabels.join(', ')}`,
    );
  }
  for (const bt of blockedTools) {
    if (!bt.result.ok) {
      auditorNotes.push(
        `Blocked tampered ${bt.toolName} (${bt.result.errorCode})`,
      );
    }
  }
  for (const vt of verifiedTools) {
    if (vt.result.ok) {
      auditorNotes.push(
        `Verified ${findPeerLabelById(vt.peerId)}'s ${vt.toolName} in Null-Origin Sandbox (SHA-384, ${vt.result.durationMs}ms)`,
      );
    }
  }
  if (auditorNotes.length === 0) {
    auditorNotes.push('Checked contract terms, delivery SLA, and injection fences across pinned peers.');
  }

  // Step 4 human rationale strictly matching SealedBidArbiter outcome
  let verdictSummary: string;
  let verdictTone: 'emerald' | 'amber' = 'emerald';
  if (evaluations.length === 0) {
    verdictTone = 'amber';
    verdictSummary =
      groundedToolsInvoked.length > 0
        ? `Coordinator inspected deal-room state (${groundedToolsInvoked.join(', ')}) with 0 bytes of your private budget exposed.`
        : 'Waiting for supplier pinning consent before scoring cross-origin quotes.';
  } else if (winner) {
    const winnerLabel = findPeerLabel(winner.offer.peerOrigin);
    const otherEligible = evaluations.filter(
      (e) => e.eligible && e.offer.peerOrigin !== winner.offer.peerOrigin,
    );
    const disqualifiedBySpeed = evaluations.filter(
      (e) =>
        e.offer.peerOrigin !== winner.offer.peerOrigin &&
        !e.injectionDetected &&
        e.rejectionReasons.includes('DELIVERY_TOO_SLOW') &&
        !e.rejectionReasons.includes('MISSING_REQUIRED_TERMS'),
    );

    if (otherEligible.length === 0 && disqualifiedBySpeed.length > 0) {
      verdictSummary = `Selected ${winnerLabel} ($${winner.offer.price} · ${winner.offer.deliveryDays}d) — only compliant supplier meeting your ${mandateTerms.maxDeliveryDays}-day urgent deadline.`;
    } else if (otherEligible.length > 0) {
      const nextBest = [...otherEligible].sort((a, b) => a.offer.price - b.offer.price)[0]!;
      const diff = nextBest.offer.price - winner.offer.price;
      verdictSummary = `Selected ${winnerLabel} ($${winner.offer.price} · ${winner.offer.deliveryDays}d) — lowest compliant quote within your private budget ($${diff} less than ${findPeerLabel(nextBest.offer.peerOrigin)}).`;
    } else {
      verdictSummary = `Selected ${winnerLabel} ($${winner.offer.price} · ${winner.offer.deliveryDays}d) — lowest compliant quote within your private budget.`;
    }
  } else {
    verdictTone = 'amber';
    const anyOverBudget = evaluations.some((e) =>
      e.rejectionReasons.includes('EXCEEDS_MANDATE'),
    );
    const anyTooSlowHonest = evaluations.some(
      (e) =>
        !e.injectionDetected &&
        e.rejectionReasons.includes('DELIVERY_TOO_SLOW') &&
        !e.rejectionReasons.includes('MISSING_REQUIRED_TERMS'),
    );
    if (anyOverBudget && anyTooSlowHonest) {
      verdictSummary = `No supplier selected (fail-closed) — compliant quotes missed your ${mandateTerms.maxDeliveryDays}-day deadline and/or exceeded your private budget.`;
    } else if (anyOverBudget) {
      verdictSummary = 'No supplier selected (fail-closed) — all compliant quotes exceeded your private budget, and adversarial offers were disqualified.';
    } else if (anyTooSlowHonest) {
      verdictSummary = `No supplier selected (fail-closed) — no supplier met your ${mandateTerms.maxDeliveryDays}-day delivery deadline.`;
    } else {
      verdictSummary = 'No supplier selected (fail-closed) — zero offers satisfied all mandate checks.';
    }
  }

  const toolsSummary =
    groundedToolsInvoked.length > 0
      ? `Called grounded tool ${groundedToolsInvoked.join(', ')}.`
      : 'Evaluated sanitized state without exposing secrets.';

  const rows = [
    {
      id: 'pin',
      actor: 'deal_coordinator',
      badgeTone: 'gold' as const,
      icon: Lock,
      title: `Fetched & SHA-256 pinned ${pinnedCount} supplier origins`,
      detail: maliceToctouTampered
        ? 'Used credentials: omit. Live TOCTOU mutation later caught and fail-closed on Malice.'
        : 'Used credentials: omit with raw-byte SHA-256 digests locked before quote scoring.',
    },
    {
      id: 'audit',
      actor: 'risk_auditor',
      badgeTone: blockedTools.length > 0 || injectedLabels.length > 0 ? ('crimson' as const) : ('emerald' as const),
      icon: ShieldAlert,
      title: 'Audited untrusted payloads & SRI coded tools',
      detail: `${auditorNotes.join('. ')}.`,
    },
    {
      id: 'oracle',
      actor: 'deal_coordinator',
      badgeTone: 'emerald' as const,
      icon: Cpu,
      title: 'Evaluated quotes via 1-bit local vault oracle',
      detail: `0 bytes of your budget reached the model (opaque ref ${opaqueHandle}). ${toolsSummary}`,
    },
    {
      id: 'verdict',
      actor: 'Verdict',
      badgeTone: verdictTone,
      icon: winner ? ShieldCheck : Sparkles,
      title:
        evaluations.length === 0
          ? 'Coordinator turn completed'
          : winner
            ? `Recommended winner: ${findPeerLabel(winner.offer.peerOrigin)}`
            : 'Fail-closed verdict: no compliant winner',
      detail: verdictSummary,
    },
  ];

  const badgeStyles = {
    gold: {
      backgroundColor: 'rgba(226, 199, 153, 0.12)',
      borderColor: 'rgba(226, 199, 153, 0.34)',
      color: '#f0d8a8',
    },
    emerald: {
      backgroundColor: 'rgba(16, 185, 129, 0.12)',
      borderColor: 'rgba(52, 211, 153, 0.34)',
      color: '#6ee7b7',
    },
    crimson: {
      backgroundColor: 'rgba(244, 63, 94, 0.12)',
      borderColor: 'rgba(244, 63, 94, 0.36)',
      color: '#fda4af',
    },
    amber: {
      backgroundColor: 'rgba(245, 158, 11, 0.12)',
      borderColor: 'rgba(251, 191, 36, 0.36)',
      color: '#fcd34d',
    },
  };

  return (
    <section
      aria-label="Two-Agent Execution Trace"
      className="obsidian-card overflow-hidden rounded-3xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex min-h-[40px] min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e2c799]/30 bg-[#e2c799]/10 text-[#e2c799]">
            <Bot className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium tracking-tight text-white">
                Two-Agent Execution Trace
              </span>
              <span className="font-mono-code rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-zinc-300">
                deal_coordinator + risk_auditor
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Live trace from buyer_deal_room.network.json — deterministic checks run outside LLM prompt space.
            </p>
          </div>
          <span className="ml-auto shrink-0 text-zinc-400">
            {expanded ? (
              <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
            )}
          </span>
        </button>

        <span className="font-mono-code inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span>{engineLabel(inferenceMode)}</span>
          {lastModelResponse && (
            <span className="text-zinc-300">· {lastModelResponse.latencyMs}ms</span>
          )}
        </span>
      </div>

      {/* Live Router / Local Arbiter Telemetry Strip */}
      <div
        aria-label="Inference Telemetry"
        className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-white/[0.06] bg-black/30 px-5 py-2.5 sm:px-6"
      >
        {inferenceMode === 'instant_live' ? (
          <>
            <span className="font-mono-code inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-zinc-200">
              LOCAL DETERMINISTIC ARBITER
            </span>
            <span className="font-mono-code text-[11px] text-zinc-300">
              {totalLatencyMs}ms
            </span>
            <span className="font-mono-code text-[11px] text-emerald-300">
              · 0 bytes sly_data leaked
            </span>
          </>
        ) : (
          <>
            <span className="font-mono-code inline-flex items-center gap-1.5 rounded-md border border-[#e2c799]/40 bg-[#e2c799]/12 px-2 py-0.5 text-[11px] font-semibold text-[#f0d8a8]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              LIVE ROUTER
            </span>
            <span className="font-mono-code text-[11px] text-zinc-200">{routerHost}</span>
            <span className="font-mono-code text-[11px] text-zinc-300">
              · {latestTelemetry?.modelUsed ?? lastModelResponse?.modelUsed ?? '—'}
            </span>
            <span className="font-mono-code text-[11px] text-zinc-300">
              · {latestTelemetry?.latencyMs ?? lastModelResponse?.latencyMs ?? 0}ms
            </span>
            {latestTelemetry?.httpStatus !== undefined && (
              <span className="font-mono-code text-[11px] text-emerald-300">
                · HTTP {latestTelemetry.httpStatus}
              </span>
            )}
            {tokenSummary && (
              <span className="font-mono-code text-[11px] text-zinc-300">
                · {tokenSummary}
              </span>
            )}
            <span className="font-mono-code text-[11px] text-emerald-300">
              · 0 bytes sly_data leaked
            </span>
          </>
        )}
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="trace-body"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
            className="overflow-hidden border-t border-white/[0.08]"
          >
            <ol className="divide-y divide-white/[0.06] px-5 py-2 sm:px-6">
              {rows.map((row, idx) => {
                const Icon = row.icon;
                const style = badgeStyles[row.badgeTone];
                return (
                  <motion.li
                    key={row.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      delay: prefersReducedMotion ? 0 : idx * 0.12,
                      duration: prefersReducedMotion ? 0 : 0.28,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="flex items-start gap-3 py-3.5"
                  >
                    <span
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                      style={{
                        backgroundColor: style.backgroundColor,
                        borderColor: style.borderColor,
                        color: style.color,
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-mono-code rounded border px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: style.backgroundColor,
                            borderColor: style.borderColor,
                            color: style.color,
                          }}
                        >
                          {row.actor}
                        </span>
                        <span className="text-[13px] font-medium text-zinc-100">
                          {row.title}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                        {row.detail}
                      </p>
                    </div>
                  </motion.li>
                );
              })}
            </ol>

            {/* Visible live coordinator / sub-agent reply text (renders completion markers cleanly in DOM) */}
            {(lastAssistantMessage || lastRiskAuditorReply) && inferenceMode !== 'instant_live' && (
              <div className="space-y-2.5 border-t border-white/[0.08] bg-black/30 px-5 py-4 sm:px-6">
                {lastRiskAuditorReply && (
                  <div className="obsidian-well rounded-xl p-3.5 text-xs leading-relaxed text-zinc-200">
                    <div className="font-mono-code mb-1 text-[11px] font-medium text-emerald-300">
                      risk_auditor
                    </div>
                    <p className="break-words whitespace-pre-wrap">{lastRiskAuditorReply}</p>
                  </div>
                )}
                {lastAssistantMessage && (
                  <div className="obsidian-well rounded-xl p-3.5 text-xs leading-relaxed text-zinc-100">
                    <div className="font-mono-code mb-1 text-[11px] font-medium text-[#f0d8a8]">
                      deal_coordinator
                    </div>
                    <p className="break-words whitespace-pre-wrap">{lastAssistantMessage}</p>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
