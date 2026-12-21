import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCheck2,
  Fingerprint,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import type {
  ReceiptVerificationResult,
  SignedAuditEvent,
} from '@sovereign-web/core';
import type { DealSessionSnapshot } from '../lib/deal-engine.js';

export interface ClearinghouseDossierProps {
  readonly snapshot: DealSessionSnapshot;
  readonly tamperedDemoResult: ReceiptVerificationResult | null;
  readonly busy: boolean;
  readonly onSimulateReceiptTamper: () => void;
  readonly onRestoreReceiptCheck: () => void;
}

const CLI_VERIFY_CMD = 'node scripts/verify-receipt.mjs deal-receipt.json --forensic';

function shortDigest(hex: string | undefined): string {
  if (!hex) return '—';
  return `${hex.slice(0, 12)}…${hex.slice(-8)}`;
}

function summarizePayload(ev: SignedAuditEvent): string {
  const entries = Object.entries(ev.payload).slice(0, 4);
  if (entries.length === 0) return '{}';
  return entries
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' · ');
}

export function ClearinghouseDossier({
  snapshot,
  tamperedDemoResult,
  busy,
  onSimulateReceiptTamper,
  onRestoreReceiptCheck,
}: ClearinghouseDossierProps) {
  const [showChain, setShowChain] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const { receipt, receiptVerification, forensicReplay, events } = snapshot;
  if (!receipt || !receiptVerification) return null;

  const isTamperedDemo = tamperedDemoResult !== null;
  const activeVerification = tamperedDemoResult ?? receiptVerification;
  const cryptoValid = activeVerification.valid;
  const replayPassed = forensicReplay?.passed ?? true;

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(receipt, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deal-receipt-${receipt.session_id.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(CLI_VERIFY_CMD);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      aria-label="Clearinghouse Forensic Dossier"
      className="obsidian-card print-clean overflow-hidden rounded-3xl"
      style={!cryptoValid ? { borderColor: 'rgba(244, 63, 94, 0.65)' } : undefined}
    >
      {/* Dossier Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] p-5 sm:p-8 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileCheck2 className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
            <span className="font-mono-code text-xs uppercase tracking-[0.12em] text-[#e2c799]/90">
              DealReceipt v{receipt.receipt_version} · ECDSA P-256
            </span>
          </div>
          <h2 className="font-display text-luxury-gradient mt-1.5 text-3xl font-normal sm:text-4xl">
            Verifiable Deal Certificate
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-200">
            Tamper-evident proof that no secret leaked and no supplier altered its terms after
            pinning.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Signed locally with a non-extractable Web Crypto ECDSA P-256 key and verifiable offline
            without trusting this page or any server.
          </p>
        </div>

        <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={handleDownloadJson}
            className="btn-titanium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
            <span>deal-receipt.json</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => window.print()}
            className="btn-titanium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
          >
            <Printer className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Print / PDF</span>
          </motion.button>

          {isTamperedDemo ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onRestoreReceiptCheck}
              disabled={busy}
              className="btn-titanium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>Restore Authentic Copy</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onSimulateReceiptTamper}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>Flip 1 Byte</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Two Proof Seals: Cryptographic Authenticity + Deterministic Forensic Replay */}
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-8">
        <div
          className="min-w-0 rounded-2xl border p-5"
          style={
            cryptoValid
              ? {
                  backgroundColor: 'rgba(16, 185, 129, 0.08)',
                  borderColor: 'rgba(52, 211, 153, 0.32)',
                  color: '#6ee7b7',
                }
              : {
                  backgroundColor: 'rgba(244, 63, 94, 0.12)',
                  borderColor: 'rgba(244, 63, 94, 0.44)',
                  color: '#fda4af',
                }
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              {cryptoValid ? (
                <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={2} />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={2} />
              )}
              <span>
                {cryptoValid
                  ? 'ECDSA v2.0 Signature Verified'
                  : 'TAMPER DETECTED — Signature Broken'}
              </span>
            </div>
            <span className="font-mono-code rounded bg-black/30 px-2 py-0.5 text-[11px] font-semibold">
              {cryptoValid ? 'VALID' : 'INVALID'}
            </span>
          </div>

          {activeVerification.valid ? (
            <dl className="font-mono-code mt-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="opacity-80">Algorithms</dt>
                <dd className="break-all font-medium">
                  {activeVerification.verifiedAlgorithms.join(', ')}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="opacity-80">Chain Head</dt>
                <dd className="break-all">{shortDigest(activeVerification.headHash)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="opacity-80">sly_data Disclosed</dt>
                <dd className="font-semibold">
                  {activeVerification.slyDataDisclosed ? 'TRUE (VIOLATION)' : 'false (0 bytes)'}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="font-mono-code mt-3.5 space-y-1.5 text-xs">
              <div>
                Failed at event seq:{' '}
                <strong>
                  {activeVerification.failedAtSeq !== null
                    ? `#${activeVerification.failedAtSeq}`
                    : 'Envelope'}
                </strong>
              </div>
              <div className="break-words leading-relaxed opacity-95">
                {activeVerification.reason}
              </div>
            </div>
          )}
        </div>

        <div
          className="obsidian-well min-w-0 rounded-2xl p-5"
          style={
            !replayPassed
              ? {
                  backgroundColor: 'rgba(244, 63, 94, 0.12)',
                  borderColor: 'rgba(244, 63, 94, 0.4)',
                  color: '#fda4af',
                }
              : undefined
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-100">
              <Fingerprint className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
              <span>Deterministic Forensic Replay</span>
            </div>
            <span
              className="font-mono-code rounded px-2 py-0.5 text-[11px] font-semibold"
              style={
                replayPassed
                  ? {
                      backgroundColor: 'rgba(16, 185, 129, 0.16)',
                      color: '#6ee7b7',
                    }
                  : {
                      backgroundColor: 'rgba(244, 63, 94, 0.2)',
                      color: '#fda4af',
                    }
              }
            >
              {replayPassed ? 'PASS' : `${forensicReplay?.violations.length ?? 0} VIOLATIONS`}
            </span>
          </div>

          <dl className="font-mono-code mt-3.5 space-y-2 text-xs text-zinc-300">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-zinc-400">Events Replayed</dt>
              <dd className="font-medium text-zinc-100">
                {forensicReplay?.checkedEvents ?? events.length}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-zinc-400">Pinned Origins</dt>
              <dd className="font-medium text-zinc-100">
                {forensicReplay?.pinnedOrigins.length ?? 0}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-zinc-400">Final State</dt>
              <dd className="font-semibold text-[#f0d8a8]">{receipt.final_state}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="grid gap-4 border-t border-white/[0.08] px-5 py-4 text-xs sm:grid-cols-3 sm:px-8">
        <div className="min-w-0">
          <div className="text-xs text-zinc-400">Mandate SHA-256</div>
          <div className="font-mono-code mt-0.5 break-all text-xs text-zinc-100">
            {shortDigest(receipt.mandate_hash)}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-zinc-400">Selected Supplier Origin</div>
          <div className="font-mono-code mt-0.5 break-all text-xs text-zinc-100">
            {receipt.winner_origin ?? 'None selected (fail-closed)'}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-zinc-400">Envelope Keys / Signatures</div>
          <div className="font-mono-code mt-0.5 text-xs text-zinc-100">
            {receipt.keys.length} key(s) · {receipt.signatures.length} signature(s)
          </div>
        </div>
      </div>

      {/* Offline Verifier CLI Bar */}
      <div className="no-print flex flex-col gap-2.5 border-t border-white/[0.08] bg-black/35 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto text-xs text-zinc-200">
          <Terminal className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
          <code className="font-mono-code whitespace-nowrap">{CLI_VERIFY_CMD}</code>
        </div>
        <button
          type="button"
          onClick={handleCopyCli}
          className="btn-titanium inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium"
        >
          {copiedCmd ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" strokeWidth={2} />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Copy CLI</span>
            </>
          )}
        </button>
      </div>

      {/* Collapsible Signed Audit Event Chain */}
      <div className="border-t border-white/[0.08] px-5 py-4 sm:px-8">
        <button
          type="button"
          onClick={() => setShowChain((prev) => !prev)}
          aria-expanded={showChain}
          className="no-print flex min-h-[40px] w-full items-center justify-between gap-2 text-left text-[13px] font-medium text-zinc-200 transition hover:text-white"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={1.85} />
            <span>Signed Cryptographic Event Chain ({events.length} immutable events)</span>
          </span>
          {showChain ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
          )}
        </button>

        {showChain && (
          <ol className="mt-3.5 space-y-2">
            {events.map((ev) => (
              <li key={ev.seq} className="obsidian-well rounded-xl p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-mono-code font-semibold text-[#e2c799]">#{ev.seq}</span>
                    <span className="font-mono-code rounded border border-white/12 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-100">
                      {ev.type}
                    </span>
                    {ev.origin && (
                      <span className="font-mono-code break-all text-xs text-zinc-400">
                        {ev.origin}
                      </span>
                    )}
                  </div>
                  <span className="font-mono-code text-[11px] text-zinc-400">
                    H={ev.event_hash.slice(0, 10)}…
                  </span>
                </div>
                <div className="font-mono-code mt-1.5 break-words text-[11px] leading-relaxed text-zinc-300">
                  {summarizePayload(ev)}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </motion.section>
  );
}
