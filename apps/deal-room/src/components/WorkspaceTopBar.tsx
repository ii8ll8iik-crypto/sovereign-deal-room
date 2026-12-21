import { motion } from 'motion/react';
import { Globe, Lock, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { InferenceMode } from '@sovereign-web/core';

export type WorkspaceTab = 'deal_table' | 'peer_inspector';

export interface WorkspaceTopBarProps {
  readonly activeTab: WorkspaceTab;
  readonly onSelectTab: (tab: WorkspaceTab) => void;
  readonly inferenceMode: InferenceMode;
  readonly activeModelName: string;
  readonly onOpenModelSettings: () => void;
  readonly onLockVault: () => void;
}

function modeLabel(mode: InferenceMode): string {
  switch (mode) {
    case 'instant_live':
      return 'Instant Live';
    case 'mozilla_otari':
      return 'Mozilla Otari';
    case 'byok_worker':
      return 'BYOK Worker';
  }
}

export function WorkspaceTopBar({
  activeTab,
  onSelectTab,
  inferenceMode,
  activeModelName,
  onOpenModelSettings,
  onLockVault,
}: WorkspaceTopBarProps) {
  const secondaryModelLabel =
    inferenceMode === 'instant_live' ? 'Local Arbiter' : activeModelName;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-white/[0.07] bg-[#040507]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3.5 py-2.5 sm:px-8 sm:py-3.5 md:flex-nowrap md:gap-3">
        {/* Row 1 Left: Identity + Lock Vault Return */}
        <div className="order-1 flex min-w-0 flex-1 items-center gap-2 sm:gap-3 md:flex-none">
          <button
            type="button"
            onClick={onLockVault}
            title="Lock Vault and return to 3D Gate"
            aria-label="Lock Vault and return to 3D Gate"
            className="group flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e2c799]/25 bg-white/[0.03] transition hover:border-[#e2c799]/55 hover:bg-[#e2c799]/10"
          >
            <Lock
              className="h-4 w-4 text-[#e2c799] transition-transform group-hover:scale-105"
              strokeWidth={1.75}
            />
          </button>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-medium tracking-tight text-white sm:text-[14px]">
                Sovereign Deal Room
              </span>
              <span className="font-mono-code hidden shrink-0 rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-300 md:inline-block">
                OAW 0.3
              </span>
            </div>
            <p className="hidden truncate text-xs text-zinc-400 sm:block">
              Zero-Server Cryptographic Vault
            </p>
          </div>
        </div>

        {/* Row 2 on mobile (order-3 full width), Center inline on md+ (order-2) */}
        <nav
          aria-label="Clearinghouse Workspace"
          className="order-3 flex w-full items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-0.5 md:order-2 md:w-auto md:p-1"
        >
          {(
            [
              { id: 'deal_table', label: 'Deal Table', icon: ShieldCheck },
              { id: 'peer_inspector', label: 'Inspect Peer', icon: Globe },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className="relative flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-colors md:min-h-[38px] md:flex-none md:px-4"
                style={{ color: active ? '#ffffff' : '#b4b4bc' }}
              >
                {active && (
                  <motion.span
                    layoutId="workspace-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-lg border border-white/12 bg-white/[0.08] shadow-sm"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Row 1 Right: AI Mode / Model + Lock */}
        <div className="order-2 flex shrink-0 items-center gap-1.5 sm:gap-2 md:order-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onOpenModelSettings}
            title={`${modeLabel(inferenceMode)} · ${secondaryModelLabel}`}
            className="btn-titanium flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium whitespace-nowrap sm:min-h-[38px] sm:gap-2 sm:px-3.5"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                inferenceMode === 'instant_live'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                  : 'bg-[#e2c799] shadow-[0_0_8px_rgba(226,199,153,0.75)]'
              }`}
            />
            <SlidersHorizontal
              className="hidden h-3.5 w-3.5 shrink-0 text-zinc-300 sm:block"
              strokeWidth={1.75}
            />
            <span className="hidden sm:inline">{modeLabel(inferenceMode)}</span>
            <span className="sm:hidden">AI Mode</span>
            <span className="font-mono-code hidden text-[11px] text-zinc-300 xl:inline">
              · {secondaryModelLabel}
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onLockVault}
            aria-label="Lock Vault"
            title="Lock Vault"
            className="btn-titanium inline-flex min-h-[36px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs text-zinc-300 hover:text-[#e2c799] sm:min-h-[38px] sm:px-3"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">Lock</span>
          </motion.button>
        </div>
      </div>
    </header>
  );
}
