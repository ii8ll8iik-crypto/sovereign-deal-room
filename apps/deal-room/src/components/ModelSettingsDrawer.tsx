import { useEffect, useState, type FormEvent } from 'react';
import { Check, Cpu, KeyRound, Lock, Sparkles, X } from 'lucide-react';
import type { InferenceMode } from '@sovereign-web/core';
import type { ModelConfigState } from '../lib/deal-engine.js';

const OTARI_HOSTED_URL = 'https://api.otari.ai/api/v1';
const OTARI_RECOMMENDED_MODEL = 'alibaba/qwen3.8-flash';

export interface ModelSettingsDrawerProps {
  readonly open: boolean;
  readonly config: ModelConfigState;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onApply: (next: ModelConfigState) => Promise<void> | void;
}

const MODE_OPTIONS: readonly {
  readonly id: InferenceMode;
  readonly title: string;
  readonly badge: string;
  readonly summary: string;
}[] = [
  {
    id: 'instant_live',
    title: 'Instant Live',
    badge: '<15s · Zero Key',
    summary:
      'Runs real 3-Origin CORS fetching, SHA-256 pinning, Null-Origin SRI sandbox, and ECDSA v2.0 signing with a local deterministic arbiter.',
  },
  {
    id: 'mozilla_otari',
    title: 'Mozilla Otari',
    badge: 'Hosted Router',
    summary:
      'Connects to hosted Otari (api.otari.ai) using alibaba/qwen3.8-flash by default. Your API key is isolated in a dedicated Web Worker.',
  },
  {
    id: 'byok_worker',
    title: 'BYOK Worker',
    badge: 'OpenAI-Compatible',
    summary:
      'Use any browser-accessible OpenAI-compatible router (OpenRouter, OpenAI, LiteLLM, self-hosted Otari) pinned inside the Worker.',
  },
];

export function ModelSettingsDrawer({
  open,
  config,
  busy,
  onClose,
  onApply,
}: ModelSettingsDrawerProps) {
  const [draftMode, setDraftMode] = useState<InferenceMode>(config.mode);
  const [draftBaseUrl, setDraftBaseUrl] = useState(config.routerBaseUrl);
  const [draftModel, setDraftModel] = useState(config.model);
  const [draftKey, setDraftKey] = useState(config.apiKey);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraftMode(config.mode);
    setDraftBaseUrl(config.routerBaseUrl || OTARI_HOSTED_URL);
    setDraftModel(config.model || OTARI_RECOMMENDED_MODEL);
    setDraftKey(config.apiKey);
    setError(null);
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const handleSelectMode = (mode: InferenceMode) => {
    setDraftMode(mode);
    setError(null);
    if (mode === 'mozilla_otari') {
      setDraftBaseUrl(OTARI_HOSTED_URL);
      setDraftModel(OTARI_RECOMMENDED_MODEL);
    } else if (mode === 'byok_worker' && !draftBaseUrl.trim()) {
      setDraftBaseUrl('https://openrouter.ai/api/v1');
      setDraftModel('openai/gpt-4o-mini');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (draftMode !== 'instant_live') {
      if (!draftBaseUrl.trim()) {
        setError('Please enter a valid router base URL.');
        return;
      }
      if (!draftModel.trim()) {
        setError('Please enter a model identifier.');
        return;
      }
      if (!draftKey.trim()) {
        setError(
          `An API key is required for ${draftMode === 'mozilla_otari' ? 'Mozilla Otari' : 'BYOK Worker'}. Switch to Instant Live to run without a key.`,
        );
        return;
      }
    }

    try {
      await onApply({
        mode: draftMode,
        routerBaseUrl: draftBaseUrl.trim() || OTARI_HOSTED_URL,
        model: draftModel.trim() || OTARI_RECOMMENDED_MODEL,
        apiKey: draftMode === 'instant_live' ? '' : draftKey.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-end sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-settings-title"
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={() => {
          if (!busy) onClose();
        }}
      />

      <div
        className="safe-bottom relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border sm:max-h-none sm:max-w-md sm:rounded-none sm:rounded-l-2xl"
        style={{
          backgroundColor: 'var(--surface-card)',
          borderColor: 'var(--hairline-strong)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--hairline)' }}
        >
          <div>
            <h2 id="model-settings-title" className="text-base font-semibold tracking-tight">
              AI Model Settings
            </h2>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              Pluggable browser inference · OAW MVP 0.3 Section 4
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close AI model settings"
            className="sdr-btn-secondary flex h-9 w-9 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto px-5 py-4">
          <div className="space-y-2.5">
            {MODE_OPTIONS.map((option) => {
              const selected = draftMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleSelectMode(option.id)}
                  className="w-full rounded-xl p-3.5 text-left transition"
                  style={{
                    backgroundColor: selected ? 'var(--surface-subtle)' : 'var(--surface-card)',
                    border: selected
                      ? '1.5px solid var(--ink-primary)'
                      : '1px solid var(--hairline)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {option.id === 'instant_live' ? (
                        <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                      ) : option.id === 'mozilla_otari' ? (
                        <Cpu className="h-4 w-4" strokeWidth={1.75} />
                      ) : (
                        <KeyRound className="h-4 w-4" strokeWidth={1.75} />
                      )}
                      <span className="text-sm font-semibold">{option.title}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="font-mono-tech rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--surface-card)',
                          border: '1px solid var(--hairline)',
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        {option.badge}
                      </span>
                      {selected && <Check className="h-4 w-4" strokeWidth={2} />}
                    </div>
                  </div>
                  <p
                    className="mt-1.5 text-xs leading-relaxed"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {option.summary}
                  </p>
                </button>
              );
            })}
          </div>

          {draftMode !== 'instant_live' && (
            <div
              className="mt-4 space-y-3 rounded-xl p-4"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                border: '1px solid var(--hairline)',
              }}
            >
              <div>
                <label
                  htmlFor="sdr-router-url"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  Provider Base URL
                </label>
                <input
                  id="sdr-router-url"
                  type="url"
                  value={draftBaseUrl}
                  onChange={(e) => setDraftBaseUrl(e.target.value)}
                  placeholder="https://api.otari.ai/api/v1"
                  className="font-mono-tech mt-1 w-full rounded-lg px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    border: '1px solid var(--hairline-strong)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="sdr-model-id"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  Model Identifier
                </label>
                <input
                  id="sdr-model-id"
                  type="text"
                  value={draftModel}
                  onChange={(e) => setDraftModel(e.target.value)}
                  placeholder="alibaba/qwen3.8-flash"
                  className="font-mono-tech mt-1 w-full rounded-lg px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    border: '1px solid var(--hairline-strong)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="sdr-api-key"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  API Key (Worker RAM Only)
                </label>
                <input
                  id="sdr-api-key"
                  type="password"
                  autoComplete="off"
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder={draftMode === 'mozilla_otari' ? 'otari_...' : 'sk-...'}
                  className="font-mono-tech mt-1 w-full rounded-lg px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    border: '1px solid var(--hairline-strong)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div
                className="flex items-start gap-2 rounded-lg p-2.5 text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--seal-emerald-bg)',
                  border: '1px solid var(--seal-emerald-border)',
                  color: 'var(--seal-emerald)',
                }}
              >
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  Delivered straight into the isolated Capability-Broker Web Worker. Never saved to
                  cookies or localStorage, never included in prompts, and never sent to peer origins.
                </span>
              </div>
            </div>
          )}

          {error && (
            <div
              className="mt-3 rounded-lg px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--seal-crimson-bg)',
                border: '1px solid var(--seal-crimson-border)',
                color: 'var(--seal-crimson)',
              }}
            >
              {error}
            </div>
          )}

          <div
            className="mt-5 flex items-center justify-end gap-2 border-t pt-4"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="sdr-btn-secondary min-h-[42px] rounded-lg px-4 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="sdr-btn-primary min-h-[42px] rounded-lg px-5 text-xs font-semibold"
            >
              {busy ? 'Initializing Worker…' : 'Save and start'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
