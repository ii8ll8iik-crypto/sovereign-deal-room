import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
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

export interface PeerInspectorWorkspaceProps {
  readonly peers: readonly PeerEndpointConfig[];
  readonly report: PeerInspectionReport | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onInspect: (targetUrl: string) => Promise<void> | void;
}

function statusBadgeStyle(status: ConformanceStatus | 'PASS' | 'WARN' | 'FAIL') {
  switch (status) {
    case 'PASS':
      return {
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
        color: '#6ee7b7',
        border: '1px solid rgba(52, 211, 153, 0.32)',
      };
    case 'WARN':
      return {
        backgroundColor: 'rgba(245, 158, 11, 0.12)',
        color: '#fcd34d',
        border: '1px solid rgba(251, 191, 36, 0.35)',
      };
    case 'FAIL':
      return {
        backgroundColor: 'rgba(244, 63, 94, 0.14)',
        color: '#fda4af',
        border: '1px solid rgba(244, 63, 94, 0.38)',
      };
    case 'SKIP':
      return {
        backgroundColor: 'rgba(255, 255, 255, 0.04)',
        color: '#a1a1aa',
        border: '1px solid rgba(255, 255, 255, 0.1)',
      };
  }
}

export function PeerInspectorWorkspace({
  peers,
  report,
  busy,
  error,
  onInspect,
}: PeerInspectorWorkspaceProps) {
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
      <section className="obsidian-card rounded-3xl p-6 sm:p-8">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-[#e2c799]" strokeWidth={1.75} />
          <span className="font-mono-code text-[10px] uppercase tracking-[0.16em] text-[#e2c799]/85">
            Bring Your Own Peer URL · OAW MVP Profile 0.3
          </span>
        </div>
        <h1 className="font-display text-luxury-gradient mt-2 text-3xl font-normal sm:text-5xl">
          Inspect Any Open Agentic Website
        </h1>
        <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-zinc-400">
          Paste any origin or network URL to audit CORS headers, agent-manifest.json schema,
          raw-byte SHA-256 fingerprints, portable network structure, and prompt-injection signals
          directly inside your browser.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="peer-inspector-url" className="sr-only">
            Peer URL to inspect
          </label>
          <input
            id="peer-inspector-url"
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://example-peer.pages.dev/quote_negotiator"
            className="font-mono-code min-h-[46px] flex-1 rounded-xl border border-white/12 bg-black/60 px-4 text-xs text-zinc-100 outline-none transition focus:border-[#e2c799]/55"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            disabled={busy || !targetUrl.trim()}
            className="ignition-actuator min-h-[46px] justify-center px-6 text-xs font-medium"
          >
            <Search className="h-4 w-4 text-[#e2c799]" strokeWidth={1.85} />
            <span>{busy ? 'Auditing Peer…' : 'Run Conformance Audit'}</span>
          </motion.button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-zinc-500">Live Demo Peers:</span>
          {peers.map((peer) => (
            <button
              key={peer.id}
              type="button"
              disabled={busy}
              onClick={() => handleQuickInspect(peer.networkUrl)}
              className="btn-titanium font-mono-code min-h-[34px] rounded-lg px-3 text-[11px]"
            >
              {peer.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/12 p-3.5 text-xs text-rose-300">
            {error}
          </div>
        )}
      </section>

      {report && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="obsidian-card rounded-3xl p-6 sm:p-8"
        >
          <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono-code inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold"
                  style={statusBadgeStyle(report.overallStatus)}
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
                <span className="font-mono-code text-xs text-zinc-500">
                  {report.resolutionMode}
                </span>
              </div>
              <div className="font-mono-code mt-2 truncate text-sm font-medium text-white">
                {report.origin ?? report.inputUrl}
              </div>
            </div>

            <div className="font-mono-code flex shrink-0 flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg px-2.5 py-1" style={statusBadgeStyle('PASS')}>
                {report.score.pass} PASS
              </span>
              <span className="rounded-lg px-2.5 py-1" style={statusBadgeStyle('WARN')}>
                {report.score.warn} WARN
              </span>
              <span className="rounded-lg px-2.5 py-1" style={statusBadgeStyle('FAIL')}>
                {report.score.fail} FAIL
              </span>
            </div>
          </div>

          {report.hasPromptInjectionSignals && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/12 p-3.5 text-xs text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
              <span>
                <strong>Adversarial Prompt-Injection Signals Detected:</strong> Instructions from
                this peer are strictly quarantined inside untrusted boundaries and isolated from
                sly_data and Worker credentials.
              </span>
            </div>
          )}

          <dl className="obsidian-well font-mono-code mt-4 grid gap-3 rounded-2xl p-4 text-[11px] sm:grid-cols-2">
            <div>
              <dt className="text-zinc-500">Network Name / Agents</dt>
              <dd className="mt-0.5 text-zinc-200">
                {report.networkName ?? '—'} ({report.detectedAgents.join(', ') || 'none'})
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Declared Router Metadata</dt>
              <dd className="mt-0.5 text-zinc-200">
                {report.hasDeclaredRouterMetadata ? 'Present (blocked from override)' : 'None'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">manifest.sha256</dt>
              <dd className="mt-0.5 truncate text-zinc-300">
                {report.manifestSha256 ?? 'Not fetched'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">network.sha256</dt>
              <dd className="mt-0.5 truncate text-zinc-300">
                {report.networkSha256 ?? 'Not fetched'}
              </dd>
            </div>
          </dl>

          <ul className="mt-5 space-y-2.5">
            {report.checks.map((item) => (
              <li
                key={item.id}
                className="obsidian-well flex flex-col gap-1.5 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'PASS' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={2} />
                    ) : item.status === 'FAIL' ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" strokeWidth={2} />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={2} />
                    )}
                    <span className="text-xs font-medium text-zinc-100">{item.label}</span>
                    <span className="font-mono-code text-[10px] text-zinc-500">{item.specRef}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">{item.detail}</p>
                </div>

                <span
                  className="font-mono-code w-fit shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold"
                  style={statusBadgeStyle(item.status)}
                >
                  {item.status}
                </span>
              </li>
            ))}
          </ul>
        </motion.section>
      )}
    </div>
  );
}
