import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  KeyRound,
  Lock,
  RotateCcw,
  Terminal,
} from 'lucide-react';
import type { DealSessionSnapshot } from '../lib/deal-engine.js';
import type { MirrorPerspective } from './OneWayMirrorToggle.js';

export interface MandateVaultCardProps {
  readonly snapshot: DealSessionSnapshot;
  readonly secretCeiling: number;
  readonly onChangeCeiling: (nextCeiling: number) => void;
  readonly perspective: MirrorPerspective;
  readonly hasEvaluatedRound: boolean;
  readonly busy: boolean;
  readonly onRequestStart: () => void;
  readonly onOpenCommitModal: () => void;
  readonly onResetSession: () => void;
}

export function MandateVaultCard({
  snapshot,
  secretCeiling,
  onChangeCeiling,
  perspective,
  hasEvaluatedRound,
  busy,
  onRequestStart,
  onOpenCommitModal,
  onResetSession,
}: MandateVaultCardProps) {
  const [showRawContext, setShowRawContext] = useState(false);
  const isMirror = perspective === 'llm_peer';
  const { mandateTerms, winner, commitRecord, lastSanitizedContext, groundedToolsInvoked } =
    snapshot;

  const isCommitted = commitRecord?.state === 'VERIFIED_COMMITTED';
  const isUnknown = commitRecord?.state === 'UNKNOWN_OUTCOME';
  const isFailedSafe = commitRecord?.state === 'FAILED_SAFE';

  return (
    <section
      className="rounded-2xl transition-colors duration-200"
      style={
        isMirror
          ? {
              backgroundColor: 'var(--surface-mirror)',
              color: 'var(--ink-on-dark)',
              border: '1px solid rgba(255,255,255,0.14)',
            }
          : {
              backgroundColor: 'var(--surface-card)',
              color: 'var(--ink-primary)',
              border: '1px solid var(--hairline)',
            }
      }
    >
      {/* Top Editorial Header */}
      <div
        className="flex flex-col gap-4 border-b p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7"
        style={{
          borderColor: isMirror ? 'rgba(255,255,255,0.1)' : 'var(--hairline)',
        }}
      >
        <div className="max-w-xl">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono-tech text-[10px] font-medium uppercase tracking-[0.14em]"
              style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)' }}
            >
              Sealed-Bid Procurement Mandate
            </span>
            <span
              className="font-mono-tech rounded px-1.5 py-0.5 text-[10px]"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      color: 'var(--ink-on-dark-muted)',
                    }
                  : {
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--ink-secondary)',
                    }
              }
            >
              Session {snapshot.sessionId.slice(0, 8)}
            </span>
          </div>

          <h1 className="font-editorial mt-2 text-3xl leading-[1.08] font-normal sm:text-4xl">
            {mandateTerms.itemDescription}
          </h1>

          <div
            className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
            style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-secondary)' }}
          >
            <span className="tabular-nums">
              Qty: <strong className="font-semibold">{mandateTerms.quantity}</strong> units
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Max Lead Time:{' '}
              <strong className="font-semibold">{mandateTerms.maxDeliveryDays} days</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tech text-[11px]">
              Terms: {mandateTerms.requiredTerms.join(' + ')}
            </span>
          </div>
        </div>

        {/* Single Clear Action Slot */}
        <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
          {!hasEvaluatedRound ? (
            <button
              type="button"
              onClick={onRequestStart}
              disabled={busy}
              className="sdr-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold sm:w-auto"
              style={
                isMirror
                  ? { backgroundColor: '#f4f2ec', color: '#121417' }
                  : undefined
              }
            >
              <span>{busy ? 'Negotiating Across 3 Origins…' : 'Begin Sealed Negotiation'}</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onResetSession}
                disabled={busy}
                className="flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition"
                style={
                  isMirror
                    ? {
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        color: 'var(--ink-on-dark)',
                        border: '1px solid rgba(255,255,255,0.14)',
                      }
                    : {
                        backgroundColor: 'var(--surface-card)',
                        color: 'var(--ink-secondary)',
                        border: '1px solid var(--hairline-strong)',
                      }
                }
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>New Session</span>
              </button>

              {winner && !isCommitted && !isUnknown && !isFailedSafe && (
                <button
                  type="button"
                  onClick={onOpenCommitModal}
                  disabled={busy}
                  className="sdr-btn-primary flex min-h-[42px] items-center gap-2 rounded-xl px-5 text-xs font-semibold"
                  style={
                    isMirror
                      ? { backgroundColor: '#34d399', color: '#091510' }
                      : undefined
                  }
                >
                  <span>
                    Review & Commit (${winner.offer.price})
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}

              {isCommitted && (
                <span
                  className="font-mono-tech inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--seal-emerald-bg)',
                    color: 'var(--seal-emerald)',
                    border: '1px solid var(--seal-emerald-border)',
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                  <span>VERIFIED_COMMITTED</span>
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* The Two-Sided Sovereign Boundary Strip */}
      <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-7">
        {/* Vault Box: Secret Ceiling <-> Opaque Handle */}
        <div
          className="rounded-xl p-4"
          style={
            isMirror
              ? {
                  backgroundColor: 'var(--surface-mirror-card)',
                  border: '1px dashed rgba(52, 211, 153, 0.35)',
                }
              : {
                  backgroundColor: 'var(--surface-subtle)',
                  border: '1px solid var(--hairline)',
                }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{isMirror ? 'LLM Token View (sly_data)' : 'Secret Ceiling (sly_data)'}</span>
            </div>
            <span
              className="font-mono-tech rounded px-1.5 py-0.5 text-[10px]"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(52, 211, 153, 0.14)',
                      color: '#6ee7b7',
                    }
                  : {
                      backgroundColor: 'var(--surface-card)',
                      color: 'var(--ink-secondary)',
                      border: '1px solid var(--hairline)',
                    }
              }
            >
              {isMirror ? '1-bit Oracle Only' : '#private RAM'}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-3">
              <div className="font-mono-tech text-lg font-semibold tracking-tight text-emerald-300">
                {snapshot.opaqueHandle}
              </div>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-on-dark-muted)' }}>
                Raw dollar value never enters LLM context or network requests. The arbiter only
                receives <code className="font-mono-tech text-emerald-300">WITHIN_MANDATE</code> or{' '}
                <code className="font-mono-tech text-rose-300">EXCEEDS_MANDATE</code>.
              </p>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono-tech text-2xl font-semibold tabular-nums">
                  ${secretCeiling}
                </span>
                <span className="font-mono-tech text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {mandateTerms.currency} max
                </span>
              </div>

              {!hasEvaluatedRound && (
                <div className="no-print flex items-center gap-2">
                  <label htmlFor="sdr-ceiling-range" className="sr-only">
                    Secret price ceiling
                  </label>
                  <input
                    id="sdr-ceiling-range"
                    type="range"
                    min={360}
                    max={450}
                    step={5}
                    value={secretCeiling}
                    disabled={busy}
                    onChange={(e) => onChangeCeiling(Number(e.target.value))}
                    className="h-1.5 w-28 cursor-pointer accent-emerald-700"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Broker Box: Inference Router & Grounded Site Tools */}
        <div
          className="rounded-xl p-4"
          style={
            isMirror
              ? {
                  backgroundColor: 'var(--surface-mirror-card)',
                  border: '1px dashed rgba(255, 255, 255, 0.2)',
                }
              : {
                  backgroundColor: 'var(--surface-subtle)',
                  border: '1px solid var(--hairline)',
                }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider">
              {isMirror ? (
                <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Cpu className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>
                {isMirror ? 'Credential & Router Boundary' : 'Capability-Broker Worker'}
              </span>
            </div>
            <span
              className="font-mono-tech rounded px-1.5 py-0.5 text-[10px]"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: '#cbd5e1',
                    }
                  : {
                      backgroundColor: 'var(--surface-card)',
                      color: 'var(--ink-secondary)',
                      border: '1px solid var(--hairline)',
                    }
              }
            >
              {isMirror ? 'KEY UNREACHABLE' : snapshot.inferenceMode}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-3">
              <div className="font-mono-tech text-sm font-semibold tracking-tight text-slate-200">
                [API_KEY LOCKED IN WORKER RAM]
              </div>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-on-dark-muted)' }}>
                Pinned router:{' '}
                <span className="font-mono-tech text-slate-200">{snapshot.activeRouterOrigin}</span>
                . Peer sites cannot read credentials or override the router URL.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-1">
              <div className="font-mono-tech truncate text-xs font-medium">
                {snapshot.activeRouterOrigin}
              </div>
              <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {groundedToolsInvoked.length > 0
                  ? `Grounded tools verified: ${groundedToolsInvoked.join(', ')}`
                  : 'Isolated worker ready · website_get_deal_room_state + commit gate armed.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Exact SanitizedContext X-Ray — Only Appears When Mirror Mode Is Active & Round Ran */}
      {isMirror && lastSanitizedContext && (
        <div
          className="border-t px-5 py-4 sm:px-7"
          style={{ borderColor: 'rgba(255,255,255,0.1)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Exact Sanitized Payload Sent to Model</span>
              {snapshot.lastModelResponse && (
                <span className="font-mono-tech text-[10px] text-slate-400">
                  ({snapshot.lastModelResponse.modelUsed} · {snapshot.lastModelResponse.latencyMs}ms)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowRawContext((prev) => !prev)}
              className="font-mono-tech rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-white/10"
            >
              {showRawContext ? 'Hide Raw Tokens' : 'Inspect Exact Tokens'}
            </button>
          </div>

          {showRawContext && (
            <pre className="font-mono-tech mt-3 max-h-60 overflow-auto rounded-xl border border-white/10 bg-black/40 p-3.5 text-[11px] leading-relaxed whitespace-pre-wrap text-slate-200">
              {`[SYSTEM]\n${lastSanitizedContext.systemInstruction}\n\n[USER + QUARANTINED PEERS]\n${lastSanitizedContext.userContent}`}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
