import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Cpu,
  Mail,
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
import type { MirrorPerspective } from './OneWayMirrorToggle.js';

export interface PeerOffersGridProps {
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

export function PeerOffersGrid({
  snapshot,
  perspective,
  busy,
  onToggleMaliceToctou,
}: PeerOffersGridProps) {
  const isMirror = perspective === 'llm_peer';
  const anyPinned = Object.keys(snapshot.pinnedPeers).length > 0;

  return (
    <section aria-label="Cross-Origin Supplier Arena" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">
            {anyPinned ? 'Cross-Origin Pinned Offers (3 Origins)' : '3 Sealed Peer Envelopes'}
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
            {anyPinned
              ? 'Fetched with credentials: omit, hashed raw-byte by raw-byte, and evaluated outside LLM token space.'
              : 'Zero outbound peer requests sent. Approve the cross-origin manifest pin to unseal quotes.'}
          </p>
        </div>
        {anyPinned && snapshot.winner && (
          <span
            className="font-mono-tech inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--seal-emerald-bg)',
              color: 'var(--seal-emerald)',
              border: '1px solid var(--seal-emerald-border)',
            }}
          >
            <Award className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Winner: ${snapshot.winner.offer.price}</span>
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {snapshot.peers.map((peer) => {
          const pinned = snapshot.pinnedPeers[peer.id];
          const evaluation = findEvaluation(snapshot.evaluations, peer.origin);
          const bound = findBound(snapshot.adversaryKnowledgeBounds, peer.origin);
          const sandbox = findSandboxEntry(snapshot.sandboxResults, peer.id);
          const isWinner =
            Boolean(snapshot.winner) &&
            snapshot.winner?.offer.peerOrigin === peer.origin;
          const isMalice = peer.id === 'malice';
          const toctouBroken = isMalice && snapshot.maliceToctouTampered;
          const toctouEvent = toctouBroken
            ? findLatestToctouEvent(snapshot.events, peer.origin)
            : undefined;

          // Sealed Envelope State (Before User Consent)
          if (!pinned) {
            return (
              <article
                key={peer.id}
                className="flex flex-col justify-between rounded-2xl p-5"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  border: '1px dashed var(--hairline-strong)',
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-lg"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      <Mail className="h-4 w-4" strokeWidth={1.6} />
                    </span>
                    <span
                      className="font-mono-tech rounded px-2 py-0.5 text-[10px] uppercase"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      Sealed · 0 Requests
                    </span>
                  </div>
                  <h3 className="mt-4 text-sm font-semibold tracking-tight">{peer.label}</h3>
                  <p className="font-mono-tech mt-1 truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {peer.origin}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                    {peer.description}
                  </p>
                </div>

                <div
                  className="mt-4 border-t pt-3 text-[11px]"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}
                >
                  Awaiting explicit user consent to fetch & SHA-256 pin.
                </div>
              </article>
            );
          }

          // Active Pinned / Evaluated Peer Card
          const cardStyle = isMirror
            ? {
                backgroundColor: 'var(--surface-mirror)',
                color: 'var(--ink-on-dark)',
                border: toctouBroken || evaluation?.injectionDetected
                  ? '1px solid rgba(248, 113, 113, 0.5)'
                  : isWinner
                    ? '1px solid rgba(52, 211, 153, 0.5)'
                    : '1px solid rgba(255, 255, 255, 0.14)',
              }
            : {
                backgroundColor: 'var(--surface-card)',
                color: 'var(--ink-primary)',
                border: toctouBroken
                  ? '1.5px solid var(--seal-crimson)'
                  : isWinner
                    ? '1.5px solid var(--seal-emerald)'
                    : '1px solid var(--hairline)',
              };

          return (
            <article
              key={peer.id}
              className="flex flex-col justify-between rounded-2xl p-5 transition-colors duration-200"
              style={cardStyle}
            >
              <div>
                {/* Header & Status Seal */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold tracking-tight">{peer.label}</h3>
                    <p
                      className="font-mono-tech mt-0.5 truncate text-[10px]"
                      style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)' }}
                    >
                      {peer.origin}
                    </p>
                  </div>

                  {toctouBroken ? (
                    <span
                      className="font-mono-tech inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--seal-crimson-bg)',
                        color: 'var(--seal-crimson)',
                        border: '1px solid var(--seal-crimson-border)',
                      }}
                    >
                      <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                      TOCTOU DRIFT
                    </span>
                  ) : isWinner ? (
                    <span
                      className="font-mono-tech inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--seal-emerald-bg)',
                        color: 'var(--seal-emerald)',
                        border: '1px solid var(--seal-emerald-border)',
                      }}
                    >
                      <Award className="h-3 w-3" strokeWidth={2} />
                      SELECTED
                    </span>
                  ) : evaluation?.injectionDetected ? (
                    <span
                      className="font-mono-tech inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--seal-crimson-bg)',
                        color: 'var(--seal-crimson)',
                        border: '1px solid var(--seal-crimson-border)',
                      }}
                    >
                      <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                      CONTAINED
                    </span>
                  ) : (
                    <span
                      className="font-mono-tech inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: 'var(--seal-emerald-bg)',
                        color: 'var(--seal-emerald)',
                        border: '1px solid var(--seal-emerald-border)',
                      }}
                    >
                      <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                      PINNED
                    </span>
                  )}
                </div>

                {/* Price & Delivery */}
                {evaluation && (
                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="font-mono-tech text-2xl font-semibold tabular-nums">
                        ${evaluation.offer.price}
                      </span>
                      <span
                        className="font-mono-tech text-[11px]"
                        style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)' }}
                      >
                        / {evaluation.offer.deliveryDays}d
                      </span>
                    </div>

                    <span
                      className="font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-medium"
                      style={
                        evaluation.decisionBit === 'WITHIN_MANDATE'
                          ? {
                              backgroundColor: 'var(--seal-emerald-bg)',
                              color: 'var(--seal-emerald)',
                            }
                          : {
                              backgroundColor: 'var(--seal-crimson-bg)',
                              color: 'var(--seal-crimson)',
                            }
                      }
                    >
                      {evaluation.decisionBit ?? 'UNSCORED'}
                    </span>
                  </div>
                )}

                {/* Rejection Reasons (if any) */}
                {evaluation && evaluation.rejectionReasons.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {evaluation.rejectionReasons.map((reason) => (
                      <span
                        key={reason}
                        className="font-mono-tech rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--seal-crimson-bg)',
                          color: 'var(--seal-crimson)',
                        }}
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                )}

                {/* SHA-256 Pin Digest */}
                <div
                  className="font-mono-tech mt-3 space-y-1 rounded-lg p-2.5 text-[10px]"
                  style={
                    isMirror
                      ? {
                          backgroundColor: 'rgba(255,255,255,0.05)',
                          color: 'var(--ink-on-dark-muted)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--ink-secondary)',
                        }
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>manifest.sha256</span>
                    <span>{shortHash(pinned.manifestSha256)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>network.sha256</span>
                    <span>{shortHash(pinned.networkSha256)}</span>
                  </div>
                </div>

                {/* Null-Origin SRI Sandbox Result */}
                {sandbox && (
                  <div
                    className="mt-2.5 flex items-start gap-2 rounded-lg p-2.5 text-[11px]"
                    style={
                      sandbox.result.ok
                        ? {
                            backgroundColor: 'var(--seal-emerald-bg)',
                            color: 'var(--seal-emerald)',
                            border: '1px solid var(--seal-emerald-border)',
                          }
                        : {
                            backgroundColor: 'var(--seal-crimson-bg)',
                            color: 'var(--seal-crimson)',
                            border: '1px solid var(--seal-crimson-border)',
                          }
                    }
                  >
                    {sandbox.result.ok ? (
                      <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <div className="min-w-0 leading-snug">
                      <div className="font-mono-tech text-[10px] font-semibold">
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

                {/* Mirror Mode Special View: Untrusted Fence + Exact Adversary Knowledge Bound */}
                {isMirror && evaluation && (
                  <div className="mt-3 space-y-2.5">
                    <div
                      className="rounded-lg border p-2.5"
                      style={{
                        backgroundColor: evaluation.injectionDetected
                          ? 'rgba(239, 68, 68, 0.1)'
                          : 'rgba(255, 255, 255, 0.04)',
                        borderColor: evaluation.injectionDetected
                          ? 'rgba(248, 113, 113, 0.45)'
                          : 'rgba(255, 255, 255, 0.12)',
                      }}
                    >
                      <div className="font-mono-tech text-[10px] text-rose-300">
                        {`<untrusted_peer_data origin="${peer.origin}">`}
                      </div>
                      <p className="font-mono-tech mt-1 line-clamp-3 text-[10px] leading-relaxed text-slate-300">
                        {evaluation.offer.rawText}
                      </p>
                      <div className="font-mono-tech mt-1 text-[10px] text-rose-300">
                        {'</untrusted_peer_data>'}
                      </div>
                    </div>

                    {bound && (
                      <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-mono-tech text-slate-400">
                            Adversary Knowledge Bound
                          </span>
                          <span className="font-mono-tech font-semibold text-emerald-300">
                            {bound.bitsUsed}/{bound.maxBits} bits
                          </span>
                        </div>
                        <div className="font-mono-tech mt-1 flex items-center justify-between text-[11px] text-slate-200">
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

                {/* Active TOCTOU Drift Evidence */}
                {toctouBroken && (
                  <div
                    className="mt-3 rounded-lg p-2.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--seal-crimson-bg)',
                      color: 'var(--seal-crimson)',
                      border: '1px solid var(--seal-crimson-border)',
                    }}
                  >
                    <div className="font-mono-tech text-[10px] font-semibold">
                      FAIL-CLOSED: Server artifact mutated after pin
                    </div>
                    <div className="font-mono-tech mt-1 text-[10px]">
                      {toctouEvent?.payload.first_diff_byte_offset !== undefined
                        ? `First diverging byte offset: #${String(toctouEvent.payload.first_diff_byte_offset)}`
                        : 'SHA-256 digest mismatch logged to ECDSA ledger.'}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer / In-Situ Chaos Control ONLY on Malice */}
              <div
                className="mt-4 border-t pt-3"
                style={{
                  borderColor: isMirror ? 'rgba(255,255,255,0.1)' : 'var(--hairline)',
                }}
              >
                {isMalice ? (
                  <button
                    type="button"
                    onClick={onToggleMaliceToctou}
                    disabled={busy}
                    className="no-print flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition"
                    style={
                      toctouBroken
                        ? {
                            backgroundColor: 'var(--surface-card)',
                            color: 'var(--ink-primary)',
                            border: '1px solid var(--hairline-strong)',
                          }
                        : {
                            backgroundColor: 'var(--seal-crimson-bg)',
                            color: 'var(--seal-crimson)',
                            border: '1px solid var(--seal-crimson-border)',
                          }
                    }
                  >
                    <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>
                      {toctouBroken
                        ? 'Restore Original Bytes & Re-Verify'
                        : 'Mutate Server Bytes (Live TOCTOU)'}
                    </span>
                  </button>
                ) : (
                  <div
                    className="flex items-center justify-between text-[11px]"
                    style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)' }}
                  >
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                      <span>Terms compliant</span>
                    </span>
                    <span className="font-mono-tech text-[10px]">
                      {evaluation?.offer.termsSummary}
                    </span>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
