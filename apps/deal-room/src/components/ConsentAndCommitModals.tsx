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
  readonly purpose?: string;
  readonly approveLabel?: string;
  readonly onCancel: () => void;
  readonly onApprove: () => Promise<void> | void;
}

export function CrossOriginConsentModal({
  open,
  peers,
  busy,
  purpose,
  approveLabel,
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
            className="obsidian-card safe-bottom relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="font-mono-code text-xs uppercase tracking-[0.12em] text-[#e2c799]">
                  Cross-Origin Consent Gate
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
                className="btn-titanium flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <p className="mt-3 text-[13px] leading-relaxed text-zinc-300">
              {purpose ?? (
                <>
                  Your browser will fetch manifests and portable networks from the {peers.length}{' '}
                  origin{peers.length === 1 ? '' : 's'} below using{' '}
                  <code className="font-mono-code text-zinc-100">credentials: omit</code>, compute
                  raw-byte SHA-256 pins, and run coded tools inside an isolated Null-Origin SRI
                  sandbox.
                </>
              )}
            </p>

            <ul className="mt-4 space-y-2">
              {peers.map((peer) => (
                <li
                  key={peer.id}
                  className="obsidian-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-100">{peer.label}</div>
                    <div className="font-mono-code break-all text-xs text-zinc-400">
                      {peer.origin}
                    </div>
                  </div>
                  <span className="font-mono-code shrink-0 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] text-emerald-300">
                    SHA-256 Pin
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/10 p-3.5 text-xs leading-relaxed text-emerald-200">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                Your private budget and API key stay locked in local memory. Zero confidential bytes
                will be sent to any supplier origin.
              </span>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="btn-titanium min-h-[44px] w-full rounded-xl px-4 text-xs font-medium sm:w-auto"
              >
                Cancel
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={onApprove}
                disabled={busy}
                className="ignition-actuator min-h-[44px] w-full justify-center px-5 text-xs font-medium sm:w-auto"
              >
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.85} />
                <span>
                  {busy
                    ? 'Pinning & Scoring…'
                    : (approveLabel ?? 'Approve & Pin 3 Origins')}
                </span>
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface PendingIrreversibleAction {
  readonly toolName: string;
  readonly destinationOrigin: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface IrreversibleCommitModalProps {
  readonly open: boolean;
  readonly winner: OfferEvaluationRecord | null;
  readonly pendingAction?: PendingIrreversibleAction | null;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirmCommit: (options: {
    readonly simulateDropMidCommit: boolean;
  }) => Promise<void> | void;
}

export function IrreversibleCommitModal({
  open,
  winner,
  pendingAction,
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

  const showModal = open && Boolean(winner || pendingAction);

  return (
    <AnimatePresence>
      {showModal && (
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
            className="obsidian-card safe-bottom relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="font-mono-code text-xs uppercase tracking-[0.12em] text-amber-300">
                  Irreversible Binding Commit Gate
                </span>
                <h2
                  id="commit-modal-title"
                  className="font-display text-luxury-gradient mt-1.5 text-3xl font-normal"
                >
                  Sign &amp; Dispatch Purchase Order
                </h2>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                aria-label="Cancel commit"
                className="btn-titanium flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {winner ? (
              <dl className="obsidian-well font-mono-code mt-4 space-y-2.5 rounded-2xl p-4 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-zinc-400">Selected Origin</dt>
                  <dd className="break-all font-medium text-zinc-100">{winner.offer.peerOrigin}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-zinc-400">Binding Price</dt>
                  <dd className="font-semibold text-emerald-300">
                    ${winner.offer.price} {winner.offer.currency}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-zinc-400">Delivery &amp; Terms</dt>
                  <dd className="text-zinc-100">
                    {winner.offer.deliveryDays}d · {winner.offer.termsSummary}
                  </dd>
                </div>
              </dl>
            ) : null}

            {pendingAction ? (
              <div className="obsidian-well font-mono-code mt-4 space-y-2 rounded-2xl p-4 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-zinc-400">Action</span>
                  <span className="font-medium text-amber-200">{pendingAction.toolName}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-zinc-400">Destination</span>
                  <span className="break-all text-zinc-100">{pendingAction.destinationOrigin}</span>
                </div>
                <div>
                  <div className="text-zinc-400">Arguments</div>
                  <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-black/50 p-2.5 text-[11px] text-zinc-100">
                    {JSON.stringify(pendingAction.args, null, 2)}
                  </pre>
                </div>
              </div>
            ) : null}

            {/* In-Situ Chaos Toggle: Test UNKNOWN_OUTCOME fail-closed lock */}
            {winner && !pendingAction && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-400/28 bg-amber-400/10 p-3.5 text-xs text-amber-100">
                <input
                  type="checkbox"
                  checked={simulateDrop}
                  onChange={(e) => setSimulateDrop(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-amber-400"
                />
                <div>
                  <div className="font-medium">
                    Simulate Network Drop Mid-Commit (Test Fail-Closed Lock)
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-amber-200/90">
                    Drops connectivity mid-dispatch to prove automatic retries stay mechanically
                    locked in <code className="font-mono-code">UNKNOWN_OUTCOME</code> until manual
                    Idempotency-Key verification.
                  </p>
                </div>
              </label>
            )}

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="btn-titanium min-h-[44px] w-full rounded-xl px-4 text-xs font-medium sm:w-auto"
              >
                {pendingAction ? 'Cancel' : 'Abort'}
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => onConfirmCommit({ simulateDropMidCommit: simulateDrop })}
                disabled={busy}
                className="ignition-actuator min-h-[44px] w-full justify-center px-5 text-xs font-medium sm:w-auto"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.85} />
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
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/15 text-amber-300">
            <WifiOff className="h-4 w-4" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code rounded bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
                UNKNOWN_OUTCOME · AUTO-RETRY LOCKED
              </span>
              <span className="font-mono-code break-all text-xs text-amber-200">
                Idempotency-Key: {commitRecord.proposal.idempotencyKey}
              </span>
            </div>
            <h3 className="mt-1.5 text-sm font-semibold text-amber-100">
              Connection dropped mid-commit. Automatic resend is mechanically blocked.
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-amber-100/90">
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
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/15 px-3.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-400/25"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>Peer Confirmed Order</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={busy}
            onClick={() => onResolve('FAILED_SAFE')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>Mark Failed Safe</span>
          </motion.button>
        </div>
      </div>
    </motion.section>
  );
}
