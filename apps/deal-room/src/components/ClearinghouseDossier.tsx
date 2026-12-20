import { useState } from 'react';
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
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <section
      aria-label="Clearinghouse Forensic Dossier"
      className="print-only-clean rounded-2xl"
      style={{
        backgroundColor: 'var(--surface-card)',
        border: cryptoValid
          ? '1px solid var(--hairline-strong)'
          : '1.5px solid var(--seal-crimson)',
      }}
    >
      {/* Dossier Header */}
      <div
        className="flex flex-col gap-4 border-b p-5 sm:flex-row sm:items-start sm:justify-between sm:p-7"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <FileCheck2 className="h-4 w-4" strokeWidth={1.75} />
            <span
              className="font-mono-tech text-[10px] font-medium uppercase tracking-[0.14em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              Clearinghouse Forensic Dossier · DealReceipt v{receipt.receipt_version}
            </span>
          </div>
          <h2 className="font-editorial mt-1.5 text-2xl font-normal sm:text-3xl">
            Verifiable Deal Certificate
          </h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            Signed locally with a non-extractable Web Crypto ECDSA P-256 key. Verifiable offline
            without trusting this page or any server.
          </p>
        </div>

        {/* Certificate Action Buttons */}
        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadJson}
            className="sdr-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>deal-receipt.json</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="sdr-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
          >
            <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Print / PDF</span>
          </button>

          {isTamperedDemo ? (
            <button
              type="button"
              onClick={onRestoreReceiptCheck}
              disabled={busy}
              className="sdr-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Restore Authentic Copy</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSimulateReceiptTamper}
              disabled={busy}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition"
              style={{
                backgroundColor: 'var(--seal-crimson-bg)',
                color: 'var(--seal-crimson)',
                border: '1px solid var(--seal-crimson-border)',
              }}
            >
              <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Flip 1 Byte</span>
            </button>
          )}
        </div>
      </div>

      {/* Two Proof Seals: Cryptographic Authenticity + Deterministic Forensic Replay */}
      <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-7">
        {/* Seal 1: ECDSA v2.0 Verification */}
        <div
          className="rounded-xl p-4"
          style={
            cryptoValid
              ? {
                  backgroundColor: 'var(--seal-emerald-bg)',
                  border: '1px solid var(--seal-emerald-border)',
                  color: 'var(--seal-emerald)',
                }
              : {
                  backgroundColor: 'var(--seal-crimson-bg)',
                  border: '1px solid var(--seal-crimson-border)',
                  color: 'var(--seal-crimson)',
                }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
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
            <span className="font-mono-tech rounded bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold">
              {cryptoValid ? 'VALID' : 'INVALID'}
            </span>
          </div>

          {activeVerification.valid ? (
            <dl className="font-mono-tech mt-3 space-y-1 text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="opacity-75">Algorithms</dt>
                <dd className="font-medium">{activeVerification.verifiedAlgorithms.join(', ')}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="opacity-75">Chain Head</dt>
                <dd>{shortDigest(activeVerification.headHash)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="opacity-75">sly_data Disclosed</dt>
                <dd className="font-semibold">
                  {activeVerification.slyDataDisclosed ? 'TRUE (VIOLATION)' : 'false (0 bytes)'}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="font-mono-tech mt-3 space-y-1 text-[11px]">
              <div>
                Failed at event seq:{' '}
                <strong>
                  {activeVerification.failedAtSeq !== null
                    ? `#${activeVerification.failedAtSeq}`
                    : 'Envelope'}
                </strong>
              </div>
              <div className="leading-relaxed opacity-90">{activeVerification.reason}</div>
            </div>
          )}
        </div>

        {/* Seal 2: Deterministic Forensic Execution Replay */}
        <div
          className="rounded-xl p-4"
          style={
            replayPassed
              ? {
                  backgroundColor: 'var(--surface-subtle)',
                  border: '1px solid var(--hairline)',
                  color: 'var(--ink-primary)',
                }
              : {
                  backgroundColor: 'var(--seal-crimson-bg)',
                  border: '1px solid var(--seal-crimson-border)',
                  color: 'var(--seal-crimson)',
                }
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Fingerprint className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>Deterministic Forensic Replay</span>
            </div>
            <span
              className="font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={
                replayPassed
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
              {replayPassed ? 'PASS' : `${forensicReplay?.violations.length ?? 0} VIOLATIONS`}
            </span>
          </div>

          <dl
            className="font-mono-tech mt-3 space-y-1 text-[11px]"
            style={{ color: replayPassed ? 'var(--ink-secondary)' : 'inherit' }}
          >
            <div className="flex justify-between gap-2">
              <dt>Events Replayed</dt>
              <dd className="font-medium">{forensicReplay?.checkedEvents ?? events.length}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Pinned Origins</dt>
              <dd className="font-medium">{forensicReplay?.pinnedOrigins.length ?? 0}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Final State</dt>
              <dd className="font-semibold">{receipt.final_state}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Summary Metadata Grid */}
      <div
        className="grid gap-3 border-t px-5 py-4 text-xs sm:grid-cols-3 sm:px-7"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            Mandate SHA-256
          </div>
          <div className="font-mono-tech mt-0.5 text-[11px] font-medium">
            {shortDigest(receipt.mandate_hash)}
          </div>
        </div>
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            Selected Supplier Origin
          </div>
          <div className="font-mono-tech mt-0.5 truncate text-[11px] font-medium">
            {receipt.winner_origin ?? 'None selected'}
          </div>
        </div>
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            Envelope Keys / Signatures
          </div>
          <div className="font-mono-tech mt-0.5 text-[11px] font-medium">
            {receipt.keys.length} key(s) · {receipt.signatures.length} signature(s)
          </div>
        </div>
      </div>

      {/* Offline Verifier Command */}
      <div
        className="no-print flex flex-col gap-2 border-t px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7"
        style={{
          borderColor: 'var(--hairline)',
          backgroundColor: 'var(--surface-subtle)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2 text-[11px]">
          <Terminal className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <code className="font-mono-tech truncate">{CLI_VERIFY_CMD}</code>
        </div>
        <button
          type="button"
          onClick={handleCopyCli}
          className="sdr-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium"
        >
          {copiedCmd ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={2} />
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

      {/* Collapsible Signed Audit Trail (Progressive Disclosure) */}
      <div className="border-t px-5 py-3.5 sm:px-7" style={{ borderColor: 'var(--hairline)' }}>
        <button
          type="button"
          onClick={() => setShowChain((prev) => !prev)}
          className="no-print flex w-full items-center justify-between gap-2 text-left text-xs font-medium"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
            <span>Signed Cryptographic Event Chain ({events.length} immutable events)</span>
          </span>
          {showChain ? (
            <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
          ) : (
            <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
          )}
        </button>

        {showChain && (
          <ol className="mt-3 space-y-2">
            {events.map((ev) => (
              <li
                key={ev.seq}
                className="rounded-xl p-3 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  border: '1px solid var(--hairline)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tech font-semibold">#{ev.seq}</span>
                    <span
                      className="font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: 'var(--surface-card)',
                        border: '1px solid var(--hairline)',
                      }}
                    >
                      {ev.type}
                    </span>
                    {ev.origin && (
                      <span
                        className="font-mono-tech text-[10px]"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {ev.origin}
                      </span>
                    )}
                  </div>
                  <span
                    className="font-mono-tech text-[10px]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    H={ev.event_hash.slice(0, 10)}…
                  </span>
                </div>
                <div
                  className="font-mono-tech mt-1.5 truncate text-[10px]"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  {summarizePayload(ev)}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
