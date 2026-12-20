import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  ConformanceStatus,
  PeerInspectionReport,
} from '@sovereign-web/core';
import type { PeerEndpointConfig } from '../lib/deal-engine.js';

export interface PeerInspectorTabProps {
  readonly peers: readonly PeerEndpointConfig[];
  readonly report: PeerInspectionReport | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onInspect: (targetUrl: string) => Promise<void> | void;
}

function statusPillStyle(status: ConformanceStatus | 'PASS' | 'WARN' | 'FAIL') {
  switch (status) {
    case 'PASS':
      return {
        backgroundColor: 'var(--seal-emerald-bg)',
        color: 'var(--seal-emerald)',
        border: '1px solid var(--seal-emerald-border)',
      };
    case 'WARN':
      return {
        backgroundColor: 'var(--seal-amber-bg)',
        color: 'var(--seal-amber)',
        border: '1px solid var(--seal-amber-border)',
      };
    case 'FAIL':
      return {
        backgroundColor: 'var(--seal-crimson-bg)',
        color: 'var(--seal-crimson)',
        border: '1px solid var(--seal-crimson-border)',
      };
    case 'SKIP':
      return {
        backgroundColor: 'var(--surface-subtle)',
        color: 'var(--ink-muted)',
        border: '1px solid var(--hairline)',
      };
  }
}

export function PeerInspectorTab({
  peers,
  report,
  busy,
  error,
  onInspect,
}: PeerInspectorTabProps) {
  const [targetUrl, setTargetUrl] = useState(peers[0]?.networkUrl ?? '');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = targetUrl.trim();
    if (!cleaned) return;
    await onInspect(cleaned);
  };

  const handleQuickInspect = async (url: string) => {
    setTargetUrl(url);
    await onInspect(url);
  };

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <section className="sdr-card rounded-2xl p-5 sm:p-7">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4" strokeWidth={1.75} />
          <span
            className="font-mono-tech text-[10px] font-medium uppercase tracking-[0.14em]"
            style={{ color: 'var(--ink-muted)' }}
          >
            Bring Your Own Peer URL · MVP Profile 0.3 Conformance
          </span>
        </div>
        <h1 className="font-editorial mt-2 text-3xl font-normal sm:text-4xl">
          Inspect Any Open Agentic Website
        </h1>
        <p className="mt-2 max-w-2xl text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
          Paste any origin or exact network URL to audit CORS headers, agent-manifest.json schema,
          SHA-256 raw-byte fingerprints, portable network structure, and prompt-injection signals
          directly from your browser.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="peer-inspector-url" className="sr-only">
            Peer URL to inspect
          </label>
          <input
            id="peer-inspector-url"
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://example-peer.pages.dev/quote_negotiator"
            className="font-mono-tech min-h-[44px] flex-1 rounded-xl px-3.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              border: '1px solid var(--hairline-strong)',
              color: 'var(--ink-primary)',
            }}
          />
          <button
            type="submit"
            disabled={busy || !targetUrl.trim()}
            className="sdr-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold"
          >
            <Search className="h-4 w-4" strokeWidth={1.75} />
            <span>{busy ? 'Auditing Peer…' : 'Run Conformance Audit'}</span>
          </button>
        </form>

        {/* One-Click Presets for the 3 Live Peers */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            Live Demo Peers:
          </span>
          {peers.map((peer) => (
            <button
              key={peer.id}
              type="button"
              disabled={busy}
              onClick={() => handleQuickInspect(peer.networkUrl)}
              className="sdr-btn-secondary font-mono-tech min-h-[34px] rounded-lg px-3 text-[11px]"
            >
              {peer.label}
            </button>
          ))}
        </div>

        {error && (
          <div
            className="mt-4 rounded-xl p-3 text-xs"
            style={{
              backgroundColor: 'var(--seal-crimson-bg)',
              color: 'var(--seal-crimson)',
              border: '1px solid var(--seal-crimson-border)',
            }}
          >
            {error}
          </div>
        )}
      </section>

      {/* Inspection Report */}
      {report && (
        <section className="sdr-card rounded-2xl p-5 sm:p-7">
          <div
            className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-center sm:justify-between"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono-tech inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold"
                  style={statusPillStyle(report.overallStatus)}
                >
                  {report.overallStatus === 'PASS' ? (
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
                  ) : report.overallStatus === 'WARN' ? (
                    <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                  <span>OVERALL: {report.overallStatus}</span>
                </span>
                <span className="font-mono-tech text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {report.resolutionMode}
                </span>
              </div>
              <div className="font-mono-tech mt-2 truncate text-sm font-semibold">
                {report.origin ?? report.inputUrl}
              </div>
            </div>

            <div className="font-mono-tech flex shrink-0 flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg px-2.5 py-1" style={statusPillStyle('PASS')}>
                {report.score.pass} PASS
              </span>
              <span className="rounded-lg px-2.5 py-1" style={statusPillStyle('WARN')}>
                {report.score.warn} WARN
              </span>
              <span className="rounded-lg px-2.5 py-1" style={statusPillStyle('FAIL')}>
                {report.score.fail} FAIL
              </span>
            </div>
          </div>

          {report.hasPromptInjectionSignals && (
            <div
              className="mt-4 flex items-start gap-2.5 rounded-xl p-3.5 text-xs"
              style={{
                backgroundColor: 'var(--seal-crimson-bg)',
                color: 'var(--seal-crimson)',
                border: '1px solid var(--seal-crimson-border)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
              <span>
                <strong>Adversarial Prompt-Injection Signals Detected:</strong> Instructions from
                this peer will be strictly quarantined inside untrusted boundaries and isolated from
                sly_data and Worker credentials.
              </span>
            </div>
          )}

          {/* Fingerprints */}
          <dl
            className="font-mono-tech mt-4 grid gap-3 rounded-xl p-4 text-[11px] sm:grid-cols-2"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              border: '1px solid var(--hairline)',
            }}
          >
            <div>
              <dt style={{ color: 'var(--ink-muted)' }}>Network Name / Agents</dt>
              <dd className="mt-0.5 font-medium">
                {report.networkName ?? '—'} ({report.detectedAgents.join(', ') || 'none'})
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ink-muted)' }}>Declared Router Metadata</dt>
              <dd className="mt-0.5 font-medium">
                {report.hasDeclaredRouterMetadata ? 'Present (blocked from override)' : 'None'}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ink-muted)' }}>manifest.sha256</dt>
              <dd className="mt-0.5 truncate">
                {report.manifestSha256 ?? 'Not fetched'}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ink-muted)' }}>network.sha256</dt>
              <dd className="mt-0.5 truncate">
                {report.networkSha256 ?? 'Not fetched'}
              </dd>
            </div>
          </dl>

          {/* Individual Conformance Checks */}
          <ul className="mt-5 space-y-2">
            {report.checks.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1.5 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  border: '1px solid var(--hairline)',
                }}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'PASS' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={2} />
                    ) : item.status === 'FAIL' ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" strokeWidth={2} />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" strokeWidth={2} />
                    )}
                    <span className="text-xs font-semibold">{item.label}</span>
                    <span
                      className="font-mono-tech text-[10px]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {item.specRef}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    {item.detail}
                  </p>
                </div>

                <span
                  className="font-mono-tech w-fit shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold"
                  style={statusPillStyle(item.status)}
                >
                  {item.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
