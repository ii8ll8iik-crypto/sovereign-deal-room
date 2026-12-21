import { motion } from 'motion/react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';

export type MirrorPerspective = 'sovereign' | 'llm_peer';

export interface OneWayMirrorBarProps {
  readonly perspective: MirrorPerspective;
  readonly onChange: (next: MirrorPerspective) => void;
  readonly hasActiveSession: boolean;
}

export function OneWayMirrorBar({
  perspective,
  onChange,
  hasActiveSession,
}: OneWayMirrorBarProps) {
  const isMirror = perspective === 'llm_peer';

  return (
    <div
      className={`no-print relative flex flex-col gap-4 overflow-hidden rounded-2xl p-4 transition-all duration-300 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
        isMirror ? 'mirror-chamber' : 'obsidian-card'
      }`}
    >
      {/* Optical Sweep Across the Glass on Flip */}
      <div
        key={perspective}
        aria-hidden="true"
        className="animate-mirror-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3"
        style={{
          background: isMirror
            ? 'linear-gradient(90deg, transparent, rgba(52, 211, 153, 0.22), transparent)'
            : 'linear-gradient(90deg, transparent, rgba(226, 199, 153, 0.18), transparent)',
        }}
      />

      <div className="relative flex items-start gap-3 sm:items-center">
        <div
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:mt-0"
          style={
            isMirror
              ? {
                  backgroundColor: 'rgba(52, 211, 153, 0.12)',
                  borderColor: 'rgba(52, 211, 153, 0.35)',
                  color: '#34d399',
                }
              : {
                  backgroundColor: 'rgba(226, 199, 153, 0.08)',
                  borderColor: 'rgba(226, 199, 153, 0.28)',
                  color: '#e2c799',
                }
          }
        >
          {isMirror ? (
            <EyeOff className="h-4 w-4" strokeWidth={1.75} />
          ) : (
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
          )}
        </div>

        <div className="leading-snug">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium tracking-tight text-white">
              {isMirror
                ? 'One-Way Mirror Active · External LLM + Peer View'
                : 'Sovereign View · Local Browser RAM'}
            </span>
            <span className="font-mono-code rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              0 BYTES SLY_DATA IN TOKENS
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            {isMirror
              ? hasActiveSession
                ? 'Showing the exact opaque handle, untrusted fences, and exact adversary bit bounds exposed outside your vault.'
                : 'Previewing how your secret ceiling and API key disappear behind the architectural wall before any peer fetch.'
              : 'Flip the one-way mirror at any moment to verify what external peers and the LLM actually receive.'}
          </p>
        </div>
      </div>

      {/* Spring-Animated Tactile Switch */}
      <div
        role="group"
        aria-label="One-Way Mirror Perspective"
        className="relative flex shrink-0 items-center rounded-xl border border-white/10 bg-black/50 p-1"
      >
        {(
          [
            { id: 'sovereign', label: 'Sovereign', icon: Eye },
            { id: 'llm_peer', label: 'LLM + Peers See', icon: EyeOff },
          ] as const
        ).map((opt) => {
          const Icon = opt.icon;
          const selected = perspective === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={selected}
              className="relative flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors sm:flex-none"
              style={{
                color: selected
                  ? opt.id === 'llm_peer'
                    ? '#04130d'
                    : '#090b0f'
                  : '#a1a1aa',
              }}
            >
              {selected && (
                <motion.span
                  layoutId="one-way-mirror-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute inset-0 rounded-lg"
                  style={{
                    backgroundColor: opt.id === 'llm_peer' ? '#34d399' : '#e2c799',
                  }}
                />
              )}
              <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.9} />
              <span className="relative z-10">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
