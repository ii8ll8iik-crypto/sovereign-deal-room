import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  KeyRound,
  Lock,
  RotateCcw,
  Target,
  Terminal,
} from 'lucide-react';
import type { InferenceMode } from '@sovereign-web/core';
import {
  STRATEGY_DIRECTIVES,
  type DealSessionSnapshot,
  type StrategyDirectiveId,
} from '../lib/deal-engine.js';
import type { MirrorPerspective } from './OneWayMirrorBar.js';

export interface MandateVaultPanelProps {
  readonly snapshot: DealSessionSnapshot;
  readonly secretCeiling: number;
  readonly onChangeCeiling: (nextCeiling: number) => void;
  readonly strategyId: StrategyDirectiveId;
  readonly onSelectStrategy: (nextId: StrategyDirectiveId) => void;
  readonly perspective: MirrorPerspective;
  readonly hasEvaluatedRound: boolean;
  readonly busy: boolean;
  readonly onRequestStart: () => void;
  readonly onOpenCommitModal: () => void;
  readonly onResetSession: () => void;
}

function brokerModeStatus(mode: InferenceMode): string {
  switch (mode) {
    case 'instant_live':
      return 'Instant Live (local arbiter)';
    case 'mozilla_otari':
      return 'Mozilla Otari (Worker RAM)';
    case 'byok_worker':
      return 'BYOK Worker (Worker RAM)';
  }
}

export function MandateVaultPanel({
  snapshot,
  secretCeiling,
  onChangeCeiling,
  strategyId,
  onSelectStrategy,
  perspective,
  hasEvaluatedRound,
  busy,
  onRequestStart,
  onOpenCommitModal,
  onResetSession,
}: MandateVaultPanelProps) {
  const [showRawContext, setShowRawContext] = useState(false);
  const isMirror = perspective === 'llm_peer';
  const { mandateTerms, winner, commitRecord, lastSanitizedContext, groundedToolsInvoked } =
    snapshot;

  const isCommitted = commitRecord?.state === 'VERIFIED_COMMITTED';
  const isUnknown = commitRecord?.state === 'UNKNOWN_OUTCOME';
  const isFailedSafe = commitRecord?.state === 'FAILED_SAFE';
  const activeStrategy =
    STRATEGY_DIRECTIVES.find((d) => d.id === strategyId) ?? STRATEGY_DIRECTIVES[0]!;

  const [editingCeiling, setEditingCeiling] = useState(false);
  const [ceilingDraft, setCeilingDraft] = useState<string>(String(secretCeiling));

  useEffect(() => {
    if (!editingCeiling) {
      setCeilingDraft(String(secretCeiling));
    }
  }, [secretCeiling, editingCeiling]);

  const commitCeilingDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setCeilingDraft(String(secretCeiling));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setCeilingDraft(String(secretCeiling));
      return;
    }
    const clamped = Math.round(Math.min(100000, Math.max(1, parsed)));
    setCeilingDraft(String(clamped));
    if (clamped !== secretCeiling) {
      onChangeCeiling(clamped);
    }
  };

  return (
    <section
      className={`overflow-hidden rounded-3xl transition-all duration-300 ${
        isMirror ? 'mirror-chamber' : 'obsidian-card'
      }`}
    >
      {/* Top Mandate Header */}
      <div className="flex flex-col gap-6 border-b border-white/[0.08] p-5 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="font-mono-code text-xs uppercase tracking-[0.14em]"
              style={{ color: isMirror ? '#6ee7b7' : '#e2c799' }}
            >
              Sealed-Bid Purchase Goal
            </span>
            <span className="font-mono-code rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-zinc-300">
              Session {snapshot.sessionId.slice(0, 8)}
            </span>
          </div>

          <h1 className="font-display text-luxury-gradient mt-2.5 text-3xl leading-[1.08] font-normal sm:text-5xl">
            {mandateTerms.itemDescription}
          </h1>

          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-zinc-300">
            <span className="tabular-nums">
              Qty: <strong className="font-medium text-white">{mandateTerms.quantity}</strong> units
            </span>
            <span aria-hidden="true" className="text-zinc-600">
              ·
            </span>
            <span className="tabular-nums">
              Max Lead Time:{' '}
              <strong className="font-medium text-white">
                {mandateTerms.maxDeliveryDays} days
              </strong>
            </span>
            <span aria-hidden="true" className="text-zinc-600">
              ·
            </span>
            <span className="font-mono-code text-xs text-zinc-200">
              {mandateTerms.requiredTerms.join(' + ')}
            </span>
          </div>
        </div>

        {/* Single Clear Mechanical Action Slot */}
        <div className="no-print flex w-full shrink-0 flex-wrap items-center gap-3 lg:w-auto lg:justify-end">
          {!hasEvaluatedRound ? (
            <div className="ignition-housing w-full sm:w-auto">
              <motion.button
                type="button"
                data-agent-check="start"
                onClick={onRequestStart}
                disabled={busy}
                whileTap={{ scale: 0.985, y: 1 }}
                transition={{ type: 'spring', stiffness: 440, damping: 28 }}
                className="ignition-actuator min-h-[48px] w-full px-6 py-3.5 text-[13px] font-medium tracking-wide sm:w-auto"
              >
                <span>{busy ? 'Pinning 3 Origins…' : 'Begin Sealed Negotiation'}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.85} />
              </motion.button>
            </div>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onResetSession}
                disabled={busy}
                className="btn-titanium inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>New Session</span>
              </motion.button>

              {winner && !isCommitted && !isUnknown && !isFailedSafe && (
                <div className="ignition-housing w-full sm:w-auto">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985, y: 1 }}
                    onClick={onOpenCommitModal}
                    disabled={busy}
                    className="ignition-actuator min-h-[44px] w-full px-5 py-3 text-xs font-medium sm:w-auto"
                  >
                    <span>{`Review and Commit ($${winner.offer.price})`}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.85} />
                  </motion.button>
                </div>
              )}

              {!winner && (
                <span className="font-mono-code inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-400/12 px-4 text-xs font-medium text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>No Eligible Quote</span>
                </span>
              )}

              {isCommitted && (
                <span className="font-mono-code inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-400/12 px-4 text-xs font-medium text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>VERIFIED_COMMITTED</span>
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Real Strategy Directive Pills (updates BuyerMandateTerms + mandate_hash) */}
      <div className="no-print border-b border-white/[0.08] bg-black/25 px-5 py-4 sm:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Target className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
            <span className="text-xs font-medium text-zinc-200">Negotiation Strategy</span>
            <span className="font-mono-code rounded border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-zinc-300">
              Updates mandate_hash
            </span>
          </div>

          <div
            role="group"
            aria-label="Negotiation Strategy Directives"
            className="flex flex-wrap gap-2"
          >
            {STRATEGY_DIRECTIVES.map((directive) => {
              const selected = directive.id === strategyId;
              return (
                <button
                  key={directive.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onSelectStrategy(directive.id)}
                  aria-pressed={selected}
                  className="inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50"
                  style={
                    selected
                      ? {
                          backgroundColor: 'rgba(226, 199, 153, 0.16)',
                          borderColor: 'rgba(226, 199, 153, 0.62)',
                          color: '#fcf0d6',
                        }
                      : {
                          backgroundColor: 'rgba(255, 255, 255, 0.03)',
                          borderColor: 'rgba(255, 255, 255, 0.12)',
                          color: '#d4d4d8',
                        }
                  }
                >
                  {directive.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          {activeStrategy.description}
          {hasEvaluatedRound &&
            ' Selecting a different strategy starts a fresh signed session with the new mandate.'}
        </p>
      </div>

      {/* Two-Sided Sovereign Boundary Wells */}
      <div className="grid gap-4 p-5 sm:p-8 lg:grid-cols-2">
        {/* Vault Box: Private Budget <-> Hidden Behind One-Way Wall */}
        <div
          className="obsidian-well min-w-0 rounded-2xl p-5"
          style={
            isMirror
              ? { border: '1px dashed rgba(52, 211, 153, 0.45)' }
              : { border: '1px solid rgba(226, 199, 153, 0.24)' }
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              <Lock
                className="h-4 w-4 shrink-0"
                style={{ color: isMirror ? '#34d399' : '#e2c799' }}
                strokeWidth={1.75}
              />
              <span>
                {isMirror ? 'Hidden Behind One-Way Wall' : 'Your Private Max Budget'}
              </span>
            </div>
            <span
              className="font-mono-code rounded-md px-2 py-0.5 text-[11px]"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(52, 211, 153, 0.12)',
                      color: '#6ee7b7',
                    }
                  : {
                      backgroundColor: 'rgba(226, 199, 153, 0.12)',
                      color: '#f0d8a8',
                    }
              }
            >
              {isMirror ? '1-bit Oracle Only' : 'sly_data · #private RAM'}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-4">
              <div className="font-mono-code break-all text-xl font-medium tracking-tight text-emerald-300">
                {snapshot.opaqueHandle}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                The AI only receives a yes/no signal (Within budget / Over budget) — never your
                dollar amount.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono-code text-champagne-gradient text-3xl font-semibold tabular-nums">
                    ${secretCeiling}
                  </span>
                  <span className="font-mono-code text-xs text-zinc-300">
                    {mandateTerms.currency} max
                  </span>
                </div>

                {!hasEvaluatedRound && (
                  <div className="no-print flex w-full items-center gap-3 sm:w-auto">
                    <label htmlFor="sdr-ceiling-slider" className="sr-only">
                      Your private maximum budget slider
                    </label>
                    <input
                      id="sdr-ceiling-slider"
                      type="range"
                      min={300}
                      max={1000}
                      step={5}
                      value={Math.min(1000, Math.max(300, secretCeiling))}
                      disabled={busy}
                      onChange={(e) => onChangeCeiling(Number(e.target.value))}
                      className="h-2 min-w-0 flex-1 cursor-pointer accent-[#e2c799] sm:w-36 sm:flex-none"
                    />
                    <label htmlFor="sdr-ceiling-input" className="sr-only">
                      Exact private maximum budget
                    </label>
                    <input
                      id="sdr-ceiling-input"
                      type="number"
                      min={1}
                      max={100000}
                      step={5}
                      value={ceilingDraft}
                      disabled={busy}
                      onFocus={() => setEditingCeiling(true)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCeilingDraft(raw);
                        if (raw.trim() === '') return;
                        const next = Number(raw);
                        if (Number.isFinite(next) && next >= 1 && next <= 100000) {
                          onChangeCeiling(Math.round(next));
                        }
                      }}
                      onBlur={() => {
                        setEditingCeiling(false);
                        commitCeilingDraft(ceilingDraft);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitCeilingDraft(ceilingDraft);
                        }
                      }}
                      className="font-mono-code min-h-[40px] w-24 shrink-0 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-right text-xs text-zinc-100 outline-none focus:border-[#e2c799]/60"
                    />
                  </div>
                )}
              </div>

              <p className="text-xs leading-relaxed text-zinc-300">
                Stays locked in your browser memory. Suppliers and external AI models never see
                this number.
              </p>
            </div>
          )}
        </div>

        {/* Isolated AI Broker Box */}
        <div
          className="obsidian-well min-w-0 rounded-2xl p-5"
          style={
            isMirror
              ? { border: '1px dashed rgba(255, 255, 255, 0.24)' }
              : { border: '1px solid rgba(255, 255, 255, 0.1)' }
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              {isMirror ? (
                <KeyRound className="h-4 w-4 shrink-0 text-zinc-300" strokeWidth={1.75} />
              ) : (
                <Cpu className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={1.75} />
              )}
              <span>
                {isMirror ? 'Credential & Router Boundary' : 'Isolated AI Broker'}
              </span>
            </div>
            <span className="font-mono-code rounded-md border border-white/12 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-200">
              {isMirror ? 'KEY UNREACHABLE' : 'Worker RAM'}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-4">
              <div className="font-mono-code break-words text-sm font-medium tracking-tight text-zinc-100">
                [API_KEY LOCKED IN WORKER RAM]
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                Pinned endpoint:{' '}
                <span className="font-mono-code break-all text-zinc-100">
                  {snapshot.activeRouterOrigin}
                </span>
                . Supplier manifests cannot read your key or hijack the model router.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {brokerModeStatus(snapshot.inferenceMode)}
                </span>
              </div>
              <div className="font-mono-code break-all text-xs text-zinc-300">
                {snapshot.activeRouterOrigin}
              </div>
              <p className="text-xs leading-relaxed text-zinc-300">
                {groundedToolsInvoked.length > 0
                  ? `Grounded tools verified: ${groundedToolsInvoked.join(', ')}.`
                  : 'Ready to score quotes safely with mandatory human approval before any purchase order.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Exact SanitizedContext X-Ray */}
      {isMirror && lastSanitizedContext && (
        <div className="border-t border-white/[0.08] px-5 py-4 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-medium text-emerald-300">
              <Terminal className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>Exact Sanitized Payload Sent to Model</span>
              {snapshot.lastModelResponse && (
                <span className="font-mono-code text-xs text-zinc-300">
                  ({snapshot.lastModelResponse.modelUsed} · {snapshot.lastModelResponse.latencyMs}ms)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowRawContext((prev) => !prev)}
              className="btn-titanium font-mono-code min-h-[40px] rounded-lg px-3.5 text-xs"
            >
              {showRawContext ? 'Hide Raw Tokens' : 'Inspect Exact Tokens'}
            </button>
          </div>

          {showRawContext && (
            <pre className="font-mono-code mt-3 max-h-64 overflow-auto rounded-2xl border border-white/10 bg-black/70 p-4 text-xs leading-relaxed whitespace-pre-wrap break-words text-zinc-200">
              {`[SYSTEM]\n${lastSanitizedContext.systemInstruction}\n\n[USER + QUARANTINED PEERS]\n${lastSanitizedContext.userContent}`}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
