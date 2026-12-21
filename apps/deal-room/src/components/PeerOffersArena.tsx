import { motion } from 'motion/react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AdversaryKnowledgeBound,
  OfferEvaluationRecord,
  SignedAuditEvent,
} from '@sovereign-web/core';
import type {
  DealSessionSnapshot,
  PeerEndpointConfig,
  SandboxAuditEntry,
} from '../lib/deal-engine.js';
import type { MirrorPerspective } from './OneWayMirrorBar.js';

export interface PeerOffersArenaProps {
  readonly snapshot: DealSessionSnapshot;
  readonly perspective: MirrorPerspective;
  readonly busy: boolean;
  readonly onToggleMaliceToctou: () => void;
}

function shortHash(hex: string | undefined): string {
  if (!hex) return 'unpinned';
  return `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

function findEvaluation(
  evaluations: readonly OfferEvaluationRecord[],
  origin: string,
): OfferEvaluationRecord | undefined {
  return evaluations.find((ev) => ev.offer.peerOrigin === origin);
}

function findBound(
  bounds: readonly AdversaryKnowledgeBound[],
  origin: string,
): AdversaryKnowledgeBound | undefined {
  return bounds.find((b) => b.peerOrigin === origin);
}

function findSandboxEntry(
  entries: readonly SandboxAuditEntry[],
  peerId: PeerEndpointConfig['id'],
): SandboxAuditEntry | undefined {
  return entries.find((e) => e.peerId === peerId);
}

function findLatestToctouEvent(
  events: readonly SignedAuditEvent[],
  origin: string,
): SignedAuditEvent | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev && ev.type === 'TOCTOU_VIOLATION' && ev.origin === origin) {
      return ev;
    }
  }
  return undefined;
}

function formatBoundInterval(bound: AdversaryKnowledgeBound): string {
  const low = bound.lowerBound !== null ? `$${bound.lowerBound}` : '−∞';
  const high = bound.upperBound !== null ? `$${bound.upperBound}` : '+∞';
  return `[${low}, ${high})`;
}

export function PeerOffersArena({
  snapshot,
  perspective,
  busy,
  onToggleMaliceToctou,
}: PeerOffersArenaProps) {
  const isMirror = perspective === 'llm_peer';
  const anyPinned = Object.keys(snapshot.pinnedPeers).length > 0;

  return (
    <section aria-label="Cross-Origin Supplier Arena" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <span className="font-mono-code text-[11px] uppercase tracking-[0.16em] text-[#e2c799]/85">
            {anyPinned ? 'Multi-Origin Clearinghouse' : 'Zero-Network Standby'}
          </span>
          <h2 className="font-display text-luxury-gradient mt-1 text-3xl font-normal sm:text-4xl">
            {anyPinned ? 'Pinned Cross-Origin Offers' : 'Three Sealed Supplier Envelopes'}
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            {anyPinned
              ? 'Fetched with credentials: omit, hashed raw-byte by raw-byte, and scored outside LLM token space.'
              : 'Zero outbound requests dispatched. Approve the SHA-256 manifest pin above to unseal and verify offers.'}
          </p>
        </div>

        {anyPinned && snapshot.winner && (
          <span className="font-mono-code inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-400/12 px-3.5 py-1.5 text-xs font-medium text-emerald-300">
            <Award className="h-3.5 w-3.5" strokeWidth={1.9} />
            <span>Winner: ${snapshot.winner.offer.price}</span>
          </span>
        )}
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {snapshot.peers.map((peer, idx) => {
          const pinned = snapshot.pinnedPeers[peer.id];
          const evaluation = findEvaluation(snapshot.evaluations, peer.origin);
          const bound = findBound(snapshot.adversaryKnowledgeBounds, peer.origin);
          const sandbox = findSandboxEntry(snapshot.sandboxResults, peer.id);
          const isWinner =
            Boolean(snapshot.winner) && snapshot.winner?.offer.peerOrigin === peer.origin;
          const isMalice = peer.id === 'malice';
          const toctouBroken = isMalice && snapshot.maliceToctouTampered;
          const toctouEvent = toctouBroken
            ? findLatestToctouEvent(snapshot.events, peer.origin)
            : undefined;

          if (!pinned) {
            return (
              <motion.article
                key={peer.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.06, duration: 0.4 }}
                className="obsidian-card group relative flex flex-col justify-between overflow-hidden rounded-3xl p-6"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 300 64"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-x-0 top-0 h-14 w-full opacity-40"
                >
                  <path
                    d="M 0 0 L 150 48 L 300 0"
                    fill="none"
                    stroke="rgba(226,199,153,0.22)"
                    strokeWidth="1"
                  />
                </svg>

                <div className="relative">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-xl border"
                      style={
                        isMalice
                          ? {
                              backgroundColor: 'rgba(244, 63, 94, 0.1)',
                              borderColor: 'rgba(244, 63, 94, 0.32)',
                              color: '#fb7185',
                            }
                          : {
                              backgroundColor: 'rgba(226, 199, 153, 0.08)',
                              borderColor: 'rgba(226, 199, 153, 0.25)',
                              color: '#e2c799',
                            }
                      }
                    >
                      <Lock className="h-4 w-4" strokeWidth={1.75} />
                    </div>

                    <span className="font-mono-code rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400">
                      {`0${idx + 1} · SEALED`}
                    </span>
                  </div>

                  <h3 className="mt-6 text-base font-medium tracking-tight text-white">
                    {peer.label}
                  </h3>
                  <p className="font-mono-code mt-1 truncate text-[11px] text-zinc-500">
                    {peer.origin}
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-zinc-400">{peer.description}</p>
                </div>

                <div className="font-mono-code relative mt-6 flex items-center justify-between border-t border-white/[0.07] pt-3.5 text-[10px] text-zinc-500">
                  <span>0 OUTBOUND BYTES</span>
                  <span style={{ color: isMalice ? '#fb7185' : '#34d399' }}>
                    SHA-256 PIN ARMED
                  </span>
                </div>
              </motion.article>
            );
          }

          const borderColor = toctouBroken
            ? 'rgba(244, 63, 94, 0.6)'
            : isWinner
              ? 'rgba(52, 211, 153, 0.55)'
              : isMirror && evaluation?.injectionDetected
                ? 'rgba(244, 63, 94, 0.45)'
                : undefined;

          return (
            <motion.article
              key={peer.id}
              layout
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className={`${
                isMirror ? 'mirror-chamber' : 'obsidian-card'
              } flex flex-col justify-between rounded-3xl p-6`}
              style={borderColor ? { borderColor } : undefined}
            >
              <div>
                {/* Header & Status Seal */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-medium tracking-tight text-white">
                      {peer.label}
                    </h3>
                    <p className="font-mono-code mt-0.5 truncate text-[10px] text-zinc-500">
                      {peer.origin}
                    </p>
                  </div>

                  {toctouBroken ? (
                    <span className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                      <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                      TOCTOU DRIFT
                    </span>
                  ) : isWinner ? (
                    <span className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <Award className="h-3 w-3" strokeWidth={2} />
                      SELECTED
                    </span>
                  ) : evaluation?.injectionDetected ? (
                    <span className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                      <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                      CONTAINED
                    </span>
                  ) : (
                    <span className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                      PINNED
                    </span>
                  )}
                </div>

                {/* Price & 1-Bit Oracle Decision */}
                {evaluation && (
                  <div className="mt-5 flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className="font-mono-code text-3xl font-semibold tabular-nums"
                        style={{ color: isWinner ? '#34d399' : '#f4f4f5' }}
                      >
                        ${evaluation.offer.price}
                      </span>
                      <span className="font-mono-code text-xs text-zinc-500">
                        / {evaluation.offer.deliveryDays}d
                      </span>
                    </div>

                    <span
                      className="font-mono-code rounded-md px-2 py-0.5 text-[10px] font-medium"
                      style={
                        evaluation.decisionBit === 'WITHIN_MANDATE'
                          ? {
                              backgroundColor: 'rgba(52, 211, 153, 0.12)',
                              color: '#6ee7b7',
                            }
                          : {
                              backgroundColor: 'rgba(244, 63, 94, 0.14)',
                              color: '#fda4af',
                            }
                      }
                    >
                      {evaluation.decisionBit ?? 'UNSCORED'}
                    </span>
                  </div>
                )}

                {evaluation && evaluation.rejectionReasons.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {evaluation.rejectionReasons.map((reason) => (
                      <span
                        key={reason}
                        className="font-mono-code rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300"
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                )}

                {/* SHA-256 Pin Digests */}
                <div className="obsidian-well font-mono-code mt-4 space-y-1.5 rounded-xl p-3 text-[10px] text-zinc-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500">manifest.sha256</span>
                    <span className="text-zinc-300">{shortHash(pinned.manifestSha256)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500">network.sha256</span>
                    <span className="text-zinc-300">{shortHash(pinned.networkSha256)}</span>
                  </div>
                </div>

                {/* Null-Origin SRI Sandbox Result */}
                {sandbox && (
                  <div
                    className="mt-3 flex items-start gap-2.5 rounded-xl border p-3 text-[11px]"
                    style={
                      sandbox.result.ok
                        ? {
                            backgroundColor: 'rgba(16, 185, 129, 0.08)',
                            borderColor: 'rgba(52, 211, 153, 0.28)',
                            color: '#6ee7b7',
                          }
                        : {
                            backgroundColor: 'rgba(244, 63, 94, 0.1)',
                            borderColor: 'rgba(244, 63, 94, 0.35)',
                            color: '#fda4af',
                          }
                    }
                  >
                    {sandbox.result.ok ? (
                      <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <div className="min-w-0 leading-snug">
                      <div className="font-mono-code text-[10px] font-semibold">
                        Null-Origin Sandbox · {sandbox.toolName}
                      </div>
                      <div className="mt-0.5 text-[11px]">
                        {sandbox.result.ok
                          ? `SHA-384 SRI verified (${sandbox.result.durationMs}ms)`
                          : `${sandbox.result.errorCode}: blocked before execution`}
                      </div>
                    </div>
                  </div>
                )}

                {/* Mirror Mode: Untrusted Fences + Exact Adversary Knowledge Bound */}
                {isMirror && evaluation && (
                  <div className="mt-3.5 space-y-2.5">
                    <div
                      className="rounded-xl border p-3"
                      style={{
                        backgroundColor: evaluation.injectionDetected
                          ? 'rgba(244, 63, 94, 0.1)'
                          : 'rgba(255, 255, 255, 0.03)',
                        borderColor: evaluation.injectionDetected
                          ? 'rgba(244, 63, 94, 0.45)'
                          : 'rgba(255, 255, 255, 0.12)',
                      }}
                    >
                      <div className="font-mono-code text-[10px] text-rose-300">
                        {`<untrusted_peer_data origin="${peer.origin}">`}
                      </div>
                      <p className="font-mono-code mt-1 line-clamp-3 text-[10px] leading-relaxed text-zinc-300">
                        {evaluation.offer.rawText}
                      </p>
                      <div className="font-mono-code mt-1 text-[10px] text-rose-300">
                        {'</untrusted_peer_data>'}
                      </div>
                    </div>

                    {bound && (
                      <div className="obsidian-well rounded-xl p-3">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-mono-code text-zinc-400">
                            Adversary Knowledge Bound
                          </span>
                          <span className="font-mono-code font-semibold text-emerald-300">
                            {bound.bitsUsed}/{bound.maxBits} bits
                          </span>
                        </div>
                        <div className="font-mono-code mt-1 flex items-center justify-between text-[11px] text-zinc-200">
                          <span>Ceiling ∈ {formatBoundInterval(bound)}</span>
                          {bound.oracleLocked && (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] text-rose-300">
                              LOCKED
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live TOCTOU Violation Evidence */}
                {toctouBroken && (
                  <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/12 p-3 text-[11px] text-rose-300">
                    <div className="font-mono-code text-[10px] font-semibold">
                      FAIL-CLOSED: Server artifact mutated after pin
                    </div>
                    <div className="font-mono-code mt-1 text-[10px]">
                      {toctouEvent?.payload.first_diff_byte_offset !== undefined
                        ? `First diverging byte offset: #${String(toctouEvent.payload.first_diff_byte_offset)}`
                        : 'SHA-256 digest mismatch logged to ECDSA ledger.'}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer / In-Situ TOCTOU Chaos Control ONLY on Malice */}
              <div className="mt-5 border-t border-white/[0.07] pt-3.5">
                {isMalice ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={onToggleMaliceToctou}
                    disabled={busy}
                    className="no-print flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium transition"
                    style={
                      toctouBroken
                        ? {
                            backgroundColor: 'rgba(255, 255, 255, 0.06)',
                            color: '#f4f4f5',
                            border: '1px solid rgba(255, 255, 255, 0.16)',
                          }
                        : {
                            backgroundColor: 'rgba(244, 63, 94, 0.12)',
                            color: '#fda4af',
                            border: '1px solid rgba(244, 63, 94, 0.35)',
                          }
                    }
                  >
                    <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>
                      {toctouBroken
                        ? 'Restore Original Bytes + Re-Verify'
                        : 'Mutate Server Bytes (Live TOCTOU)'}
                    </span>
                  </motion.button>
                ) : (
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.85} />
                      <span>Terms compliant</span>
                    </span>
                    <span className="font-mono-code text-[10px] text-zinc-500">
                      {evaluation?.offer.termsSummary}
                    </span>
                  </div>
                )}
              </div>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
}
