import { Globe, Moon, ShieldCheck, SlidersHorizontal, Sun } from 'lucide-react';
import type { InferenceMode } from '@sovereign-web/core';

export type ActiveTab = 'deal_table' | 'peer_inspector';
export type ThemeMode = 'paper' | 'obsidian';

export interface TopBarProps {
  readonly activeTab: ActiveTab;
  readonly onSelectTab: (tab: ActiveTab) => void;
  readonly inferenceMode: InferenceMode;
  readonly activeModelName: string;
  readonly onOpenModelSettings: () => void;
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
}

function formatModeBadge(mode: InferenceMode): string {
  switch (mode) {
    case 'instant_live':
      return 'Instant Live';
    case 'mozilla_otari':
      return 'Mozilla Otari';
    case 'byok_worker':
      return 'BYOK Worker';
  }
}

export function TopBar({
  activeTab,
  onSelectTab,
  inferenceMode,
  activeModelName,
  onOpenModelSettings,
  theme,
  onToggleTheme,
}: TopBarProps) {
  return (
    <header
      className="no-print sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface-canvas) 88%, transparent)',
        borderColor: 'var(--hairline)',
      }}
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand & Custom Sovereign Geometric Seal */}
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--hairline-strong)',
            }}
            aria-hidden="true"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <rect
                x="3"
                y="3"
                width="18"
                height="18"
                rx="3"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <line
                x1="12"
                y1="3"
                x2="12"
                y2="21"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="2 2"
              />
              <circle cx="7.5" cy="12" r="2" fill="currentColor" />
              <path
                d="M15.5 9.5L18 12L15.5 14.5"
                stroke="var(--seal-emerald)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight">Sovereign Deal Room</span>
              <span
                className="font-mono-tech hidden rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider sm:inline-block"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-secondary)',
                  border: '1px solid var(--hairline)',
                }}
              >
                OAW 0.3
              </span>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              Zero-Server Cryptographic Arbiter
            </p>
          </div>
        </div>

        {/* Quiet 2-Tab Navigation */}
        <nav
          aria-label="Primary Workspace"
          className="order-3 flex w-full items-center rounded-lg p-1 sm:order-2 sm:w-auto"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            border: '1px solid var(--hairline)',
          }}
        >
          <button
            type="button"
            onClick={() => onSelectTab('deal_table')}
            className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition sm:flex-none"
            style={
              activeTab === 'deal_table'
                ? {
                    backgroundColor: 'var(--surface-card)',
                    color: 'var(--ink-primary)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                  }
                : { color: 'var(--ink-secondary)' }
            }
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Deal Table</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('peer_inspector')}
            className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition sm:flex-none"
            style={
              activeTab === 'peer_inspector'
                ? {
                    backgroundColor: 'var(--surface-card)',
                    color: 'var(--ink-primary)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                  }
                : { color: 'var(--ink-secondary)' }
            }
          >
            <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Inspect Peer</span>
          </button>
        </nav>

        {/* Right Controls: AI Model Settings + Theme */}
        <div className="order-2 flex items-center gap-2 sm:order-3">
          <button
            type="button"
            onClick={onOpenModelSettings}
            aria-label="AI model settings"
            className="sdr-btn-secondary flex min-h-[40px] items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  inferenceMode === 'instant_live'
                    ? 'var(--seal-emerald)'
                    : 'var(--seal-amber)',
              }}
            />
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden md:inline">{formatModeBadge(inferenceMode)}</span>
            <span className="md:hidden">AI Model</span>
            <span
              className="font-mono-tech hidden max-w-[110px] truncate text-[10px] lg:inline"
              style={{ color: 'var(--ink-muted)' }}
            >
              {activeModelName}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === 'paper'
                ? 'Switch to Matte Obsidian dark theme'
                : 'Switch to Bone Paper light theme'
            }
            title={theme === 'paper' ? 'Matte Obsidian' : 'Bone Paper'}
            className="sdr-btn-secondary flex h-10 w-10 items-center justify-center rounded-lg"
          >
            {theme === 'paper' ? (
              <Moon className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Sun className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
