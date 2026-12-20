import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { CommitRecord, OfferEvaluationRecord } from '@sovereign-web/core';
import type { PeerEndpointConfig } from '../lib/deal-engine.js';

export interface CrossOriginConsentModalProps {
  readonly open: boolean;
  readonly peers: readonly PeerEndpointConfig[];
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onApprove: () => void;
}

export function CrossOriginConsentModal({
  open,
  peers,
  busy,
  onCancel,
  onApprove,
}: CrossOriginConsentModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-gate-title"
    >
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={() => {
          if (!busy) onCancel();
        }}
      />

      <div
        className="safe-bottom relative z-10 w-full max-w-lg rounded-t-2xl border p-5 sm:rounded-2xl sm:p-6"
        style={{
          backgroundColor: 'var(--surface-card)',
          borderColor: 'var(--hairline-strong)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--seal-amber-bg)',
                color: 'var(--seal-amber)',
                border: '1px solid var(--seal-amber-border)',
              }}
            >
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 id="consent-gate-title" className="text-base font-semibold tracking-tight">
                Approve Cross-Origin Peer Pinning
              </h2>
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                OAW MVP 0.3 §3.2.4 · Explicit consent before outbound fetch
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancel consent"
            className="sdr-btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* High-Signal Cue 1: Exact Origins */}
        <div className="mt-4 space-y-2">
          {peers.map((peer) => (
            <div
              key={peer.id}
              className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                border: '1px solid var(--hairline)',
              }}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold">{peer.label}</div>
                <div
                  className="font-mono-tech truncate text-[11px]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {peer.networkUrl}
                </div>
              </div>
              <span
                className="font-mono-tech shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  border: '1px solid var(--hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                SHA-256 Pin
              </span>
            </div>
          ))}
        </div>

        {/* High-Signal Cue 2: Architectural Guarantee */}
        <div
          className="mt-4 flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--seal-emerald-bg)',
            color: 'var(--seal-emerald)',
            border: '1px solid var(--seal-emerald-border)',
          }}
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>
            Requests use <code className="font-mono-tech">credentials: "omit"</code>. Your
            secret ceiling and API key stay inside local browser RAM (<strong>0 bytes sent</strong>).
          </span>
        </div>

        {/* High-Signal Cue 3: Single Clear Action */}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="sdr-btn-secondary min-h-[42px] rounded-xl px-4 text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onApprove}
            disabled={busy}
            className="sdr-btn-primary min-h-[42px] rounded-xl px-5 text-xs font-semibold"
          >
            {busy ? 'Pinning & Evaluating…' : 'Approve & Pin SHA-256'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface IrreversibleCommitModalProps {
  readonly open: boolean;
  readonly winner: OfferEvaluationRecord | null;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirmCommit: (options: { readonly simulateDropMidCommit: boolean }) => void;
}

export function IrreversibleCommitModal({
  open,
  winner,
  busy,
  onCancel,
  onConfirmCommit,
}: IrreversibleCommitModalProps) {
  const [simulateDrop, setSimulateDrop] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSimulateDrop(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open || !winner) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commit-gate-title"
    >
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={() => {
          if (!busy) onCancel();
        }}
      />

      <div
        className="safe-bottom relative z-10 w-full max-w-lg rounded-t-2xl border p-5 sm:rounded-2xl sm:p-6"
        style={{
          backgroundColor: 'var(--surface-card)',
          borderColor: 'var(--hairline-strong)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--seal-crimson-bg)',
                color: 'var(--seal-crimson)',
                border: '1px solid var(--seal-crimson-border)',
              }}
            >
              <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="commit-gate-title" className="text-base font-semibold tracking-tight">
                  Confirm Binding Order
                </h2>
                <span
                  className="font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--seal-crimson-bg)',
                    color: 'var(--seal-crimson)',
                  }}
                >
                  IRREVERSIBLE
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Mandatory user gate for website_commit_binding_order
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close commit review"
            className="sdr-btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* 3 Anti-Consent-Fatigue Cues */}
        <div
          className="mt-4 space-y-2.5 rounded-xl p-4 text-xs"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            border: '1px solid var(--hairline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ink-muted)' }}>Pinned Supplier Origin</span>
            <span className="font-mono-tech font-medium">{winner.offer.peerOrigin}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ink-muted)' }}>Verified Network SHA-256</span>
            <span className="font-mono-tech text-[11px]">
              {winner.offer.pinnedNetworkSha256.slice(0, 14)}…
            </span>
          </div>
          <div
            className="flex items-center justify-between gap-2 border-t pt-2.5"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <span style={{ color: 'var(--ink-muted)' }}>Binding Settlement Amount</span>
            <span className="font-mono-tech text-base font-semibold tabular-nums">
              ${winner.offer.price} {winner.offer.currency} · {winner.offer.deliveryDays}d
            </span>
          </div>
        </div>

        {/* In-Situ Chaos Test Control */}
        <label
          className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl p-3.5 text-xs"
          style={{
            backgroundColor: simulateDrop ? 'var(--seal-amber-bg)' : 'var(--surface-card)',
            border: simulateDrop
              ? '1px solid var(--seal-amber-border)'
              : '1px dashed var(--hairline-strong)',
          }}
        >
          <input
            type="checkbox"
            checked={simulateDrop}
            onChange={(e) => setSimulateDrop(e.target.checked)}
            disabled={busy}
            className="mt-0.5 h-4 w-4 accent-amber-700"
          />
          <div>
            <div className="flex items-center gap-1.5 font-semibold">
              <WifiOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Chaos Test: Drop Network Mid-Commit</span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              Forces an ambiguous disconnect during dispatch to verify the FSM locks into{' '}
              <code className="font-mono-tech">UNKNOWN_OUTCOME</code> with zero automatic retry.
            </p>
          </div>
        </label>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="sdr-btn-secondary min-h-[42px] rounded-xl px-4 text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirmCommit({ simulateDropMidCommit: simulateDrop })}
            disabled={busy}
            className="sdr-btn-primary min-h-[42px] rounded-xl px-5 text-xs font-semibold"
          >
            {busy
              ? 'Dispatching Commit…'
              : simulateDrop
                ? 'Dispatch & Simulate Drop'
                : 'Sign & Commit Binding Order'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface UnknownOutcomeBannerProps {
  readonly commitRecord: CommitRecord;
  readonly busy: boolean;
  readonly onResolve: (resolution: 'VERIFIED_COMMITTED' | 'FAILED_SAFE') => void;
}

export function UnknownOutcomeBanner({
  commitRecord,
  busy,
  onResolve,
}: UnknownOutcomeBannerProps) {
  if (commitRecord.state !== 'UNKNOWN_OUTCOME') return null;

  return (
    <section
      role="alert"
      className="rounded-2xl p-5"
      style={{
        backgroundColor: 'var(--seal-amber-bg)',
        color: 'var(--seal-amber)',
        border: '1.5px solid var(--seal-amber-border)',
      }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight">
                UNKNOWN_OUTCOME — Automatic Retry Mechanically Locked
              </h3>
              <span className="font-mono-tech rounded bg-black/10 px-2 py-0.5 text-[10px] font-semibold">
                AUTO-RETRY: {commitRecord.autoRetryLocked ? 'LOCKED' : 'OPEN'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed">
              The connection dropped after dispatch began. Per OAW MVP 0.3 §§3.1 & 5, the
              runtime refuses to auto-resend to prevent duplicate orders. Verify with the peer using
              Idempotency-Key{' '}
              <code className="font-mono-tech font-semibold">
                {commitRecord.proposal.idempotencyKey}
              </code>{' '}
              and record your manual resolution:
            </p>
          </div>
        </div>

        <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onResolve('VERIFIED_COMMITTED')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--seal-emerald)',
              color: '#ffffff',
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Peer Confirmed Order</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onResolve('FAILED_SAFE')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--surface-card)',
              color: 'var(--ink-primary)',
              border: '1px solid var(--hairline-strong)',
            }}
          >
            <XCircle className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Mark Failed Safe</span>
          </button>
        </div>
      </div>
    </section>
  );
}
