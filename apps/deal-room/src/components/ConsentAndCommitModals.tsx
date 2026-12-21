import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import type { CommitRecord, OfferEvaluationRecord } from '@sovereign-web/core';
import type { PeerEndpointConfig } from '../lib/deal-engine.js';

export interface CrossOriginConsentModalProps {
  readonly open: boolean;
  readonly peers: readonly PeerEndpointConfig[];
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onApprove: () => Promise<void> | void;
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => {
              if (!busy) onCancel();
            }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="obsidian-card relative z-10 w-full max-w-lg rounded-3xl p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono-code text-[10px] uppercase tracking-[0.16em] text-[#e2c799]">
                  Mandatory Cross-Origin Consent Gate
                </span>
                <h2
                  id="consent-modal-title"
                  className="font-display text-luxury-gradient mt-1.5 text-3xl font-normal"
                >
                  Approve Manifest Pinning
                </h2>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                aria-label="Cancel cross-origin fetch"
                className="btn-titanium flex h-9 w-9 items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-zinc-400">
              Your browser will fetch manifests and portable networks from the 3 origins below using{' '}
              <code className="font-mono-code text-zinc-200">credentials: omit</code>, compute
              raw-byte SHA-256 pins, and run coded tools inside an isolated Null-Origin SRI sandbox.
            </p>

            <ul className="mt-4 space-y-2">
              {peers.map((peer) => (
                <li
                  key={peer.id}
                  className="obsidian-well flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-100">{peer.label}</div>
                    <div className="font-mono-code truncate text-[10px] text-zinc-500">
                      {peer.origin}
                    </div>
                  </div>
                  <span className="font-mono-code shrink-0 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300">
                    SHA-256 Pin
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/10 p-3 text-[11px] leading-relaxed text-emerald-300">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                Your secret ceiling and API key remain isolated in local memory. Zero confidential
                bytes will be transmitted to any supplier origin.
              </span>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="btn-titanium min-h-[42px] rounded-xl px-4 text-xs font-medium"
              >
                Cancel
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={onApprove}
                disabled={busy}
                className="ignition-actuator min-h-[42px] px-5 text-xs font-medium"
              >
                <ShieldCheck className="h-4 w-4 text-[#e2c799]" strokeWidth={1.85} />
                <span>{busy ? 'Pinning & Scoring…' : 'Approve & Pin 3 Origins'}</span>
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface IrreversibleCommitModalProps {
  readonly open: boolean;
  readonly winner: OfferEvaluationRecord | null;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirmCommit: (options: {
    readonly simulateDropMidCommit: boolean;
  }) => Promise<void> | void;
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  return (
    <AnimatePresence>
      {open && winner && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="commit-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => {
              if (!busy) onCancel();
            }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="obsidian-card relative z-10 w-full max-w-lg rounded-3xl p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono-code text-[10px] uppercase tracking-[0.16em] text-amber-300">
                  Irreversible Binding Commit Gate
                </span>
                <h2
                  id="commit-modal-title"
                  className="font-display text-luxury-gradient mt-1.5 text-3xl font-normal"
                >
                  Sign & Dispatch Purchase Order
                </h2>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                aria-label="Cancel commit"
                className="btn-titanium flex h-9 w-9 items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <dl className="obsidian-well font-mono-code mt-4 space-y-2 rounded-2xl p-4 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Selected Origin</dt>
                <dd className="truncate font-medium text-zinc-100">{winner.offer.peerOrigin}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Binding Price</dt>
                <dd className="font-semibold text-emerald-300">
                  ${winner.offer.price} {winner.offer.currency}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Delivery & Terms</dt>
                <dd className="text-zinc-200">
                  {winner.offer.deliveryDays}d · {winner.offer.termsSummary}
                </dd>
              </div>
            </dl>

            {/* In-Situ Chaos Toggle: Test UNKNOWN_OUTCOME fail-closed lock */}
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/10 p-3.5 text-xs text-amber-200">
              <input
                type="checkbox"
                checked={simulateDrop}
                onChange={(e) => setSimulateDrop(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-amber-400"
              />
              <div>
                <div className="font-medium">
                  Simulate Network Drop Mid-Commit (Test Fail-Closed Lock)
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-amber-200/80">
                  Drops connectivity mid-dispatch to prove automatic retries stay mechanically
                  locked in <code className="font-mono-code">UNKNOWN_OUTCOME</code> until manual
                  Idempotency-Key verification.
                </p>
              </div>
            </label>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="btn-titanium min-h-[42px] rounded-xl px-4 text-xs font-medium"
              >
                Abort
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => onConfirmCommit({ simulateDropMidCommit: simulateDrop })}
                disabled={busy}
                className="ignition-actuator min-h-[42px] px-5 text-xs font-medium"
              >
                <CheckCircle2 className="h-4 w-4 text-[#e2c799]" strokeWidth={1.85} />
                <span>
                  {busy
                    ? 'Signing ECDSA Commit…'
                    : simulateDrop
                      ? 'Dispatch & Simulate Drop'
                      : 'Sign & Commit Order'}
                </span>
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface UnknownOutcomeBannerProps {
  readonly commitRecord: CommitRecord;
  readonly busy: boolean;
  readonly onResolve: (resolution: 'VERIFIED_COMMITTED' | 'FAILED_SAFE') => Promise<void> | void;
}

export function UnknownOutcomeBanner({
  commitRecord,
  busy,
  onResolve,
}: UnknownOutcomeBannerProps) {
  if (commitRecord.state !== 'UNKNOWN_OUTCOME') return null;

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      aria-label="Ambiguous Commit Outcome Gate"
      className="rounded-3xl border border-amber-400/40 bg-amber-400/10 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/15 text-amber-300">
            <WifiOff className="h-4 w-4" strokeWidth={2} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code rounded bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                UNKNOWN_OUTCOME · AUTO-RETRY LOCKED
              </span>
              <span className="font-mono-code text-[11px] text-amber-200/80">
                Idempotency-Key: {String((commitRecord as unknown as Record<string, unknown>).idempotency_key ?? (commitRecord as unknown as Record<string, unknown>).idempotencyKey ?? (commitRecord as unknown as Record<string, unknown>).id ?? 'pending')}
              </span>
            </div>
            <h3 className="mt-1.5 text-sm font-semibold text-amber-100">
              Connection dropped mid-commit. Automatic resend is mechanically blocked.
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-amber-200/80">
              Verify order status out-of-band with the supplier using the Idempotency-Key above,
              then record your manual resolution into the signed ECDSA audit ledger.
            </p>
          </div>
        </div>

        <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={busy}
            onClick={() => onResolve('VERIFIED_COMMITTED')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/15 px-3.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-400/25"
          >
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Peer Confirmed Order</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={busy}
            onClick={() => onResolve('FAILED_SAFE')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
          >
            <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Mark Failed Safe</span>
          </motion.button>
        </div>
      </div>
    </motion.section>
  );
}
