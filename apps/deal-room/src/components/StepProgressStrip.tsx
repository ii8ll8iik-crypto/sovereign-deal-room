import { CheckCircle2, ChevronRight } from 'lucide-react';

export interface StepProgressStripProps {
  readonly hasEvaluatedRound: boolean;
  readonly isApproving: boolean;
  readonly isCommitted: boolean;
}

interface StepItem {
  readonly num: number;
  readonly label: string;
  readonly status: 'done' | 'active' | 'pending';
}

export function StepProgressStrip({
  hasEvaluatedRound,
  isApproving,
  isCommitted,
}: StepProgressStripProps) {
  const steps: readonly StepItem[] = [
    {
      num: 1,
      label: 'Set Private Budget & Goal',
      status: hasEvaluatedRound || isApproving ? 'done' : 'active',
    },
    {
      num: 2,
      label: 'Pin 3 Suppliers & Run Agents',
      status: hasEvaluatedRound ? 'done' : isApproving ? 'active' : 'pending',
    },
    {
      num: 3,
      label: 'Inspect Mirror, Attack & Signed Proof',
      status: isCommitted ? 'done' : hasEvaluatedRound ? 'active' : 'pending',
    },
  ];

  return (
    <nav
      aria-label="Deal Room Workflow Progress"
      className="no-print obsidian-card rounded-2xl px-4 py-3 sm:px-5"
    >
      <ol className="flex flex-wrap items-center gap-x-2.5 gap-y-2 lg:flex-nowrap lg:justify-between">
        {steps.map((step, idx) => {
          const isDone = step.status === 'done';
          const isActive = step.status === 'active';

          return (
            <li key={step.num} className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-colors"
                style={
                  isDone
                    ? {
                        backgroundColor: 'rgba(16, 185, 129, 0.16)',
                        border: '1px solid rgba(52, 211, 153, 0.4)',
                        color: '#6ee7b7',
                      }
                    : isActive
                      ? {
                          backgroundColor: 'rgba(226, 199, 153, 0.16)',
                          border: '1px solid rgba(226, 199, 153, 0.52)',
                          color: '#f2dfb9',
                        }
                      : {
                          backgroundColor: 'rgba(255, 255, 255, 0.04)',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          color: '#a1a1aa',
                        }
                }
                aria-current={isActive ? 'step' : undefined}
              >
                {isDone ? (
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.2} />
                ) : (
                  step.num
                )}
              </span>

              <span
                className={`text-xs leading-snug sm:text-[13px] ${
                  isDone
                    ? 'font-medium text-emerald-300'
                    : isActive
                      ? 'font-medium text-zinc-100'
                      : 'text-zinc-400'
                }`}
              >
                <span className="font-mono-code mr-1 text-zinc-400">{step.num}.</span>
                {step.label}
              </span>

              {idx < steps.length - 1 && (
                <ChevronRight
                  aria-hidden="true"
                  className="hidden h-3.5 w-3.5 shrink-0 text-zinc-600 lg:block"
                  strokeWidth={2}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
