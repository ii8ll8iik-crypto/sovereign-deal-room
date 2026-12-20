import { Eye, EyeOff, ShieldCheck } from 'lucide-react';

export type MirrorPerspective = 'sovereign' | 'llm_peer';

export interface OneWayMirrorToggleProps {
  readonly perspective: MirrorPerspective;
  readonly onChange: (next: MirrorPerspective) => void;
  readonly hasActiveSession: boolean;
}

export function OneWayMirrorToggle({
  perspective,
  onChange,
  hasActiveSession,
}: OneWayMirrorToggleProps) {
  const isMirror = perspective === 'llm_peer';

  return (
    <div
      className="no-print flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-3"
      style={
        isMirror
          ? {
              backgroundColor: 'var(--surface-mirror)',
              color: 'var(--ink-on-dark)',
              border: '1px solid rgba(255,255,255,0.14)',
            }
          : {
              backgroundColor: 'var(--surface-card)',
              color: 'var(--ink-primary)',
              border: '1px solid var(--hairline)',
            }
      }
    >
      <div className="flex items-start gap-2.5 sm:items-center">
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:mt-0"
          style={
            isMirror
              ? {
                  backgroundColor: 'rgba(52, 211, 153, 0.14)',
                  color: '#34d399',
                  border: '1px solid rgba(52, 211, 153, 0.3)',
                }
              : {
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-primary)',
                  border: '1px solid var(--hairline)',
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
            <span className="text-xs font-semibold tracking-tight">
              {isMirror
                ? 'One-Way Mirror Active — LLM & Peer Perspective'
                : 'Sovereign View — Local Browser RAM'}
            </span>
            <span
              className="font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={
                isMirror
                  ? {
                      backgroundColor: 'rgba(52, 211, 153, 0.14)',
                      color: '#6ee7b7',
                      border: '1px solid rgba(52, 211, 153, 0.28)',
                    }
                  : {
                      backgroundColor: 'var(--seal-emerald-bg)',
                      color: 'var(--seal-emerald)',
                      border: '1px solid var(--seal-emerald-border)',
                    }
              }
            >
              0 BYTES SLY_DATA IN TOKENS
            </span>
          </div>
          <p
            className="mt-0.5 text-[11px]"
            style={{ color: isMirror ? 'var(--ink-on-dark-muted)' : 'var(--ink-muted)' }}
          >
            {isMirror
              ? hasActiveSession
                ? 'Inspecting the exact opaque handle, untrusted fences, and adversary bit bounds exposed outside your vault.'
                : 'Previewing how your secret ceiling and API key disappear behind the architectural wall before any call.'
              : 'Flip the glass at any time to verify what external peers and the LLM actually receive.'}
          </p>
        </div>
      </div>

      {/* Tactile Two-State Glass Switch */}
      <div
        role="group"
        aria-label="One-Way Mirror Perspective"
        className="flex shrink-0 items-center rounded-xl p-1"
        style={
          isMirror
            ? {
                backgroundColor: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.12)',
              }
            : {
                backgroundColor: 'var(--surface-subtle)',
                border: '1px solid var(--hairline)',
              }
        }
      >
        <button
          type="button"
          onClick={() => onChange('sovereign')}
          aria-pressed={!isMirror}
          className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:flex-none"
          style={
            !isMirror
              ? {
                  backgroundColor: 'var(--surface-card)',
                  color: 'var(--ink-primary)',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                }
              : { color: 'var(--ink-on-dark-muted)' }
          }
        >
          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Sovereign</span>
        </button>

        <button
          type="button"
          onClick={() => onChange('llm_peer')}
          aria-pressed={isMirror}
          className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:flex-none"
          style={
            isMirror
              ? {
                  backgroundColor: '#f4f2ec',
                  color: '#121417',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.28)',
                }
              : { color: 'var(--ink-secondary)' }
          }
        >
          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>LLM & Peers See</span>
        </button>
      </div>
    </div>
  );
}
