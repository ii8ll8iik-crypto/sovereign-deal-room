import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Eye, EyeOff, HelpCircle, ShieldAlert, ShieldCheck } from 'lucide-react';

export type MirrorPerspective = 'sovereign' | 'llm_peer';

export interface OneWayMirrorBarProps {
  readonly perspective: MirrorPerspective;
  readonly onChange: (next: MirrorPerspective) => void;
  readonly hasActiveSession: boolean;
  readonly secretCeiling: number;
}

export function OneWayMirrorBar({
  perspective,
  onChange,
  hasActiveSession,
  secretCeiling,
}: OneWayMirrorBarProps) {
  const [showWhyPopover, setShowWhyPopover] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const isMirror = perspective === 'llm_peer';
  const hikedPrice = Math.max(1, secretCeiling - 1);

  return (
    <div
      className={`no-print relative overflow-hidden rounded-2xl transition-all duration-300 ${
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

      <div className="relative flex flex-col gap-4 p-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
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

          <div className="min-w-0 leading-snug">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium tracking-tight text-white">
                {isMirror
                  ? 'One-Way Mirror · What AI & Suppliers See'
                  : 'Your Sovereign View · Private Browser Memory'}
              </span>
              <span className="font-mono-code rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                0 bytes leaked
              </span>
              <button
                type="button"
                onClick={() => setShowWhyPopover((prev) => !prev)}
                aria-expanded={showWhyPopover}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-white/14 bg-white/[0.04] px-2.5 py-0.5 text-xs text-zinc-300 transition hover:border-[#e2c799]/45 hover:text-[#f0d8a8]"
              >
                <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Why no chatbox?</span>
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">
              {isMirror
                ? hasActiveSession
                  ? 'Inspecting the exact opaque placeholder, quarantined supplier text, and maximum budget bounds leaked.'
                  : 'Previewing how your private budget and API key disappear behind the wall before any supplier is contacted.'
                : 'Flip to "LLM + Peers See" at any time to verify what external AI models and suppliers actually receive.'}
            </p>
          </div>
        </div>

        {/* Spring-Animated Tactile Switch */}
        <div
          role="group"
          aria-label="One-Way Mirror Perspective"
          className="relative flex w-full shrink-0 items-center rounded-xl border border-white/10 bg-black/50 p-1 lg:w-auto"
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
                className="relative flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-[40px] lg:flex-none"
                style={{
                  color: selected
                    ? opt.id === 'llm_peer'
                      ? '#04130d'
                      : '#090b0f'
                    : '#c4c4cc',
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
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Expandable "Why no chatbox?" Comparison */}
      <AnimatePresence initial={false}>
        {showWhyPopover && (
          <motion.div
            key="why-no-chatbox"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
            className="overflow-hidden border-t border-white/[0.08] bg-black/35"
          >
            <div className="grid gap-3 p-4 sm:grid-cols-2 sm:px-5 sm:py-4">
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.07] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>Typical AI Chatbot (Broken)</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-200">
                  Your <span className="font-mono-code text-rose-200">${secretCeiling}</span> budget
                  enters the prompt → Malice&apos;s hidden prompt injection tricks the LLM into
                  leaking it → supplier hikes price to{' '}
                  <span className="font-mono-code text-rose-200">${hikedPrice}</span>.
                </p>
              </div>

              <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/[0.07] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>Sovereign Deal Room (Architectural Wall)</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-200">
                  Your budget stays in{' '}
                  <code className="font-mono-code text-emerald-200">#private</code> browser RAM →
                  the LLM only sees{' '}
                  <code className="font-mono-code text-emerald-200">{'{{SECRET_CEILING_REF}}'}</code>{' '}
                  → Malice&apos;s attack hits an empty wall (
                  <strong className="text-emerald-200">0 bytes leaked</strong>).
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
