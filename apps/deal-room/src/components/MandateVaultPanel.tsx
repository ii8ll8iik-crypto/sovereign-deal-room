import { useState } from 'react';
import { motion } from 'motion/react';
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
import type { MirrorPerspective } from './OneWayMirrorBar.js';

export interface MandateVaultPanelProps {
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

export function MandateVaultPanel({
  snapshot,
  secretCeiling,
  onChangeCeiling,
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

  return (
    <section
      className={`overflow-hidden rounded-3xl transition-all duration-300 ${
        isMirror ? 'mirror-chamber' : 'obsidian-card'
      }`}
    >
      {/* Top Mandate Header */}
      <div className="flex flex-col gap-6 border-b border-white/[0.08] p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="font-mono-code text-[11px] uppercase tracking-[0.16em]"
              style={{ color: isMirror ? '#6ee7b7' : '#e2c799' }}
            >
              Sealed-Bid Procurement Mandate
            </span>
            <span className="font-mono-code rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-[10px] text-zinc-400">
              Session {snapshot.sessionId.slice(0, 8)}
            </span>
          </div>

          <h1 className="font-display text-luxury-gradient mt-2.5 text-3xl leading-[1.06] font-normal sm:text-5xl">
            {mandateTerms.itemDescription}
          </h1>

          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
            <span className="tabular-nums">
              Qty: <strong className="font-medium text-zinc-200">{mandateTerms.quantity}</strong> units
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Max Lead Time:{' '}
              <strong className="font-medium text-zinc-200">
                {mandateTerms.maxDeliveryDays} days
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-code text-[11px] text-zinc-300">
              {mandateTerms.requiredTerms.join(' + ')}
            </span>
          </div>
        </div>

        {/* Single Clear Mechanical Action Slot */}
        <div className="no-print flex shrink-0 flex-wrap items-center gap-3">
          {!hasEvaluatedRound ? (
            <div className="ignition-housing w-full sm:w-auto">
              <motion.button
                type="button"
                onClick={onRequestStart}
                disabled={busy}
                whileTap={{ scale: 0.985, y: 1 }}
                transition={{ type: 'spring', stiffness: 440, damping: 28 }}
                className="ignition-actuator w-full px-6 py-3.5 text-xs font-medium tracking-wide sm:w-auto"
              >
                <span>{busy ? 'Pinning 3 Origins…' : 'Begin Sealed Negotiation'}</span>
                <ArrowRight className="h-4 w-4 text-[#e2c799]" strokeWidth={1.85} />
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
                <div className="ignition-housing">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.985, y: 1 }}
                    onClick={onOpenCommitModal}
                    disabled={busy}
                    className="ignition-actuator px-5 py-3 text-xs font-medium"
                  >
                    <span>{`Review and Commit ($${winner.offer.price})`}</span>
                    <ArrowRight className="h-4 w-4 text-[#e2c799]" strokeWidth={1.85} />
                  </motion.button>
                </div>
              )}

              {isCommitted && (
                <span className="font-mono-code inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-400/12 px-4 text-xs font-medium text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.9} />
                  <span>VERIFIED_COMMITTED</span>
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Two-Sided Sovereign Boundary Wells */}
      <div className="grid gap-4 p-6 sm:grid-cols-2 sm:p-8">
        {/* Vault Box: Secret Ceiling <-> Opaque Handle */}
        <div
          className="obsidian-well rounded-2xl p-5"
          style={
            isMirror
              ? { border: '1px dashed rgba(52, 211, 153, 0.4)' }
              : { border: '1px solid rgba(226, 199, 153, 0.2)' }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-400">
              <Lock
                className="h-3.5 w-3.5"
                style={{ color: isMirror ? '#34d399' : '#e2c799' }}
                strokeWidth={1.75}
              />
              <span>{isMirror ? 'LLM Token View (sly_data)' : 'Secret Ceiling (sly_data)'}</span>
            </div>
            <span
              className="font-mono-code rounded-md px-2 py-0.5 text-[10px]"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(52, 211, 153, 0.12)',
                      color: '#6ee7b7',
                    }
                  : {
                      backgroundColor: 'rgba(226, 199, 153, 0.1)',
                      color: '#e2c799',
                    }
              }
            >
              {isMirror ? '1-bit Oracle Only' : '#private RAM'}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-4">
              <div className="font-mono-code text-xl font-medium tracking-tight text-emerald-300">
                {snapshot.opaqueHandle}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                Raw ceiling never enters LLM context or peer network payloads. Arbiter receives
                strictly <code className="font-mono-code text-emerald-300">WITHIN_MANDATE</code> or{' '}
                <code className="font-mono-code text-rose-300">EXCEEDS_MANDATE</code>.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-baseline gap-2">
                <span className="font-mono-code text-champagne-gradient text-3xl font-semibold tabular-nums">
                  ${secretCeiling}
                </span>
                <span className="font-mono-code text-xs text-zinc-400">
                  {mandateTerms.currency} max
                </span>
              </div>

              {!hasEvaluatedRound && (
                <div className="no-print flex items-center gap-3">
                  <label htmlFor="sdr-ceiling-slider" className="sr-only">
                    Secret price ceiling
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
                    className="h-1.5 w-36 cursor-pointer accent-[#e2c799]"
                  />
                  <label htmlFor="sdr-ceiling-input" className="sr-only">
                    Exact secret price ceiling
                  </label>
                  <input
                    id="sdr-ceiling-input"
                    type="number"
                    min={1}
                    max={100000}
                    step={5}
                    value={secretCeiling}
                    disabled={busy}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next >= 1 && next <= 100000) {
                        onChangeCeiling(next);
                      }
                    }}
                    className="font-mono-code w-20 rounded-md border border-white/15 bg-black/50 px-2 py-1 text-right text-xs text-zinc-100 outline-none focus:border-[#e2c799]/60"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Capability-Broker Worker Box */}
        <div
          className="obsidian-well rounded-2xl p-5"
          style={
            isMirror
              ? { border: '1px dashed rgba(255, 255, 255, 0.2)' }
              : { border: '1px solid rgba(255, 255, 255, 0.08)' }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-400">
              {isMirror ? (
                <KeyRound className="h-3.5 w-3.5 text-zinc-300" strokeWidth={1.75} />
              ) : (
                <Cpu className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.75} />
              )}
              <span>
                {isMirror ? 'Credential + Router Boundary' : 'Capability-Broker Worker'}
              </span>
            </div>
            <span className="font-mono-code rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300">
              {isMirror ? 'KEY UNREACHABLE' : snapshot.inferenceMode}
            </span>
          </div>

          {isMirror ? (
            <div className="mt-4">
              <div className="font-mono-code text-sm font-medium tracking-tight text-zinc-200">
                [API_KEY LOCKED IN WORKER RAM]
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                Pinned router:{' '}
                <span className="font-mono-code text-zinc-200">{snapshot.activeRouterOrigin}</span>.
                Untrusted peer manifests cannot extract keys or hijack the router endpoint.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-1.5">
              <div className="font-mono-code truncate text-sm font-medium text-zinc-100">
                {snapshot.activeRouterOrigin}
              </div>
              <p className="text-xs leading-relaxed text-zinc-500">
                {groundedToolsInvoked.length > 0
                  ? `Grounded tools verified: ${groundedToolsInvoked.join(', ')}`
                  : 'Isolated worker ready · website_get_deal_room_state + mandatory commit gate armed.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Exact SanitizedContext X-Ray */}
      {isMirror && lastSanitizedContext && (
        <div className="border-t border-white/[0.08] px-6 py-4 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Exact Sanitized Payload Sent to Model</span>
              {snapshot.lastModelResponse && (
                <span className="font-mono-code text-[10px] text-zinc-500">
                  ({snapshot.lastModelResponse.modelUsed} · {snapshot.lastModelResponse.latencyMs}ms)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowRawContext((prev) => !prev)}
              className="btn-titanium font-mono-code rounded-lg px-3 py-1.5 text-[11px]"
            >
              {showRawContext ? 'Hide Raw Tokens' : 'Inspect Exact Tokens'}
            </button>
          </div>

          {showRawContext && (
            <pre className="font-mono-code mt-3 max-h-64 overflow-auto rounded-2xl border border-white/10 bg-black/70 p-4 text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-300">
              {`[SYSTEM]\n${lastSanitizedContext.systemInstruction}\n\n[USER + QUARANTINED PEERS]\n${lastSanitizedContext.userContent}`}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
