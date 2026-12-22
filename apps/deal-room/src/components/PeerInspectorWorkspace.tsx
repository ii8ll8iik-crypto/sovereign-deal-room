import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileCode2,
  Globe,
  Link2,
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
  readonly initialUrl?: string | null;
  readonly report: PeerInspectionReport | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onInspect: (targetUrl: string) => Promise<void> | void;
}

function statusBadgeStyle(status: ConformanceStatus | 'PASS' | 'WARN' | 'FAIL') {
  switch (status) {
    case 'PASS':
      return {
        backgroundColor: 'rgba(16, 185, 129, 0.14)',
        color: '#6ee7b7',
        border: '1px solid rgba(52, 211, 153, 0.36)',
      };
    case 'WARN':
      return {
        backgroundColor: 'rgba(245, 158, 11, 0.14)',
        color: '#fcd34d',
        border: '1px solid rgba(251, 191, 36, 0.38)',
      };
    case 'FAIL':
      return {
        backgroundColor: 'rgba(244, 63, 94, 0.15)',
        color: '#fda4af',
        border: '1px solid rgba(244, 63, 94, 0.42)',
      };
    case 'SKIP':
      return {
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        color: '#d4d4d8',
        border: '1px solid rgba(255, 255, 255, 0.14)',
      };
  }
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildShareableAuditUrl(targetUrl: string): string {
  return `${window.location.origin}/?inspect=${encodeURIComponent(targetUrl)}`;
}

function buildMarkdownReport(report: PeerInspectionReport): string {
  const shareUrl = buildShareableAuditUrl(report.inputUrl);
  const lines: string[] = [
    '# Open Agentic Web Conformance Audit',
    '',
    `- **Target URL:** ${report.inputUrl}`,
    `- **Origin:** ${report.origin ?? 'N/A'}`,
    `- **Overall Verdict:** **${report.overallStatus}**`,
    `- **Score:** ${report.score.pass} PASS / ${report.score.warn} WARN / ${report.score.fail} FAIL / ${report.score.skip} SKIP`,
    `- **Resolution Mode:** \`${report.resolutionMode}\``,
    `- **Network / Agents:** ${report.networkName ?? '—'} (${report.detectedAgents.join(', ') || 'none'})`,
    `- **Prompt-Injection Signals:** ${report.hasPromptInjectionSignals ? 'DETECTED (quarantined)' : 'None detected'}`,
    `- **manifest.sha256:** \`${report.manifestSha256 ?? 'Not fetched'}\``,
    `- **network.sha256:** \`${report.networkSha256 ?? 'Not fetched'}\``,
    '',
    '| ID | Rule | Spec Ref | Status | Detail |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const c of report.checks) {
    lines.push(
      `| \`${escapeMdCell(c.id)}\` | ${escapeMdCell(c.label)} | ${escapeMdCell(c.specRef)} | **${c.status}** | ${escapeMdCell(c.detail)} |`,
    );
  }

  lines.push('');
  lines.push(`---`);
  lines.push(`Audited with [Sovereign Deal Room Peer Inspector](${shareUrl})`);
  return lines.join('\n');
}

export function PeerInspectorWorkspace({
  peers,
  initialUrl,
  report,
  busy,
  error,
  onInspect,
}: PeerInspectorWorkspaceProps) {
  const [targetUrl, setTargetUrl] = useState(initialUrl || peers[0]?.networkUrl || '');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    if (initialUrl) {
      setTargetUrl(initialUrl);
    }
  }, [initialUrl]);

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

  const handleCopyShareLink = async () => {
    if (!report) return;
    const shareUrl = buildShareableAuditUrl(report.inputUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      toast.success('Shareable audit link copied', { description: shareUrl });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Clipboard unavailable — copy URL manually.');
    }
  };

  const handleCopyMarkdown = async () => {
    if (!report) return;
    const md = buildMarkdownReport(report);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      toast.success('Markdown conformance report copied');
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      toast.error('Clipboard unavailable.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="obsidian-card rounded-3xl p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
          <span className="font-mono-code text-xs uppercase tracking-[0.14em] text-[#e2c799]/90">
            Bring Your Own Peer URL · OAW MVP Profile 0.3
          </span>
        </div>
        <h1 className="font-display text-luxury-gradient mt-2 text-3xl font-normal sm:text-5xl">
          Inspect Any Open Agentic Website
        </h1>
        <p className="mt-2.5 max-w-2xl text-[13px] leading-relaxed text-zinc-300">
          Paste any origin or network URL to audit CORS headers, agent-manifest.json schema,
          raw-byte SHA-256 fingerprints, portable network structure, and prompt-injection signals
          directly inside your browser.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="peer-inspector-url" className="sr-only">
            Peer URL to inspect
          </label>
          <input
            id="peer-inspector-url"
            type="text"
            inputMode="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://example-peer.pages.dev/quote_negotiator"
            className="font-mono-code min-h-[48px] min-w-0 flex-1 rounded-xl border border-white/14 bg-black/60 px-4 text-xs text-zinc-100 outline-none transition focus:border-[#e2c799]/60"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            disabled={busy || !targetUrl.trim()}
            className="ignition-actuator min-h-[48px] shrink-0 justify-center px-6 text-[13px] font-medium"
          >
            <Search className="h-4 w-4 shrink-0 text-[#e2c799]" strokeWidth={1.85} />
            <span>{busy ? 'Auditing Peer…' : 'Run Conformance Audit'}</span>
          </motion.button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-400">Live Demo Peers:</span>
          {peers.map((peer) => (
            <button
              key={peer.id}
              type="button"
              disabled={busy}
              onClick={() => handleQuickInspect(peer.networkUrl)}
              className="btn-titanium font-mono-code min-h-[40px] rounded-lg px-3.5 text-xs"
            >
              {peer.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 break-words rounded-xl border border-rose-500/35 bg-rose-500/12 p-3.5 text-xs leading-relaxed text-rose-200">
            {error}
          </div>
        )}
      </section>

      {report && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          aria-label="Peer Conformance Audit Report"
          className="obsidian-card rounded-3xl p-5 sm:p-8"
        >
          <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono-code inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold"
                  style={statusBadgeStyle(report.overallStatus)}
                >
                  {report.overallStatus === 'PASS' ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  ) : report.overallStatus === 'WARN' ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  )}
                  <span>OVERALL: {report.overallStatus}</span>
                </span>
                <span className="font-mono-code text-xs text-zinc-400">
                  {report.resolutionMode}
                </span>
              </div>
              <div className="font-mono-code mt-2 break-words text-[11px] leading-snug font-medium text-white sm:text-sm">
                {report.origin ?? report.inputUrl}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="font-mono-code flex flex-wrap items-center gap-1.5 text-xs">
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
          </div>

          {/* Shareable Audit Link + Markdown Export Bar */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="btn-titanium inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={2} />
                  <span>Copied Link</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
                  <span>Copy Shareable Audit Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="btn-titanium inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium"
            >
              {copiedMd ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={2} />
                  <span>Copied Markdown</span>
                </>
              ) : (
                <>
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#e2c799]" strokeWidth={1.75} />
                  <span>Copy Markdown Report</span>
                </>
              )}
            </button>
          </div>

          {report.hasPromptInjectionSignals && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/12 p-3.5 text-xs leading-relaxed text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
              <span>
                <strong>Adversarial Prompt-Injection Signals Detected:</strong> Instructions from
                this peer are strictly quarantined inside untrusted boundaries and isolated from
                your private budget and Worker credentials.
              </span>
            </div>
          )}

          <dl className="obsidian-well font-mono-code mt-4 grid gap-3.5 rounded-2xl p-4 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-zinc-400">Network Name / Agents</dt>
              <dd className="mt-0.5 break-words text-zinc-100">
                {report.networkName ?? '—'} ({report.detectedAgents.join(', ') || 'none'})
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-400">Declared Router Metadata</dt>
              <dd className="mt-0.5 text-zinc-100">
                {report.hasDeclaredRouterMetadata ? 'Present (blocked from override)' : 'None'}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-400">manifest.sha256</dt>
              <dd className="mt-0.5 break-all text-zinc-200">
                {report.manifestSha256 ?? 'Not fetched'}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-400">network.sha256</dt>
              <dd className="mt-0.5 break-all text-zinc-200">
                {report.networkSha256 ?? 'Not fetched'}
              </dd>
            </div>
          </dl>

          <ul className="mt-5 space-y-2.5">
            {report.checks.map((item) => (
              <li
                key={item.id}
                className="obsidian-well flex flex-col gap-2 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'PASS' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={2} />
                    ) : item.status === 'FAIL' ? (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-400" strokeWidth={2} />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" strokeWidth={2} />
                    )}
                    <span className="text-[13px] font-medium text-zinc-100">{item.label}</span>
                    <span className="font-mono-code text-xs text-zinc-400">{item.specRef}</span>
                  </div>
                  <p className="mt-1 break-words text-xs leading-relaxed text-zinc-300">
                    {item.detail}
                  </p>
                </div>

                <span
                  className="font-mono-code w-fit shrink-0 rounded px-2.5 py-0.5 text-[11px] font-semibold"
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
