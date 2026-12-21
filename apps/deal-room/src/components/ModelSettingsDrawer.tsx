import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
    badge: 'Zero Key · Local',
    summary:
      'Runs real 3-Origin CORS fetching, SHA-256 pinning, Null-Origin SRI sandbox, and ECDSA v2.0 signing with a deterministic local arbiter.',
  },
  {
    id: 'mozilla_otari',
    title: 'Mozilla Otari',
    badge: 'Hosted Router',
    summary:
      'Connects to hosted Otari (api.otari.ai) using alibaba/qwen3.8-flash by default. Your API key lives strictly inside dedicated Web Worker RAM.',
  },
  {
    id: 'byok_worker',
    title: 'BYOK Worker',
    badge: 'OpenAI-Compatible',
    summary:
      'Connect any browser-accessible OpenAI-compatible router (OpenRouter, OpenAI, LiteLLM, self-hosted Otari) pinned inside the Worker.',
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const handleSelectMode = (mode: InferenceMode) => {
    setDraftMode(mode);
    setError(null);
    if (mode === 'mozilla_otari') {
      setDraftBaseUrl(OTARI_HOSTED_URL);
      setDraftModel(OTARI_RECOMMENDED_MODEL);
    } else if (mode === 'byok_worker' && (!draftBaseUrl.trim() || draftBaseUrl === OTARI_HOSTED_URL)) {
      setDraftBaseUrl('https://openrouter.ai/api/v1');
      setDraftModel('openai/gpt-4o-mini');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedKey = draftKey.trim();
    const effectiveMode: InferenceMode =
      draftMode === 'instant_live' && trimmedKey.length > 0
        ? 'mozilla_otari'
        : draftMode;
    const effectiveBaseUrl =
      draftMode === 'instant_live' && trimmedKey.length > 0
        ? OTARI_HOSTED_URL
        : draftBaseUrl.trim() || OTARI_HOSTED_URL;
    const effectiveModel = draftModel.trim() || OTARI_RECOMMENDED_MODEL;

    if (effectiveMode !== 'instant_live') {
      if (!effectiveBaseUrl) {
        setError('Please enter a valid router base URL.');
        return;
      }
      if (!effectiveModel) {
        setError('Please enter a model identifier.');
        return;
      }
      if (!trimmedKey) {
        setError(
          `An API key is required for ${effectiveMode === 'mozilla_otari' ? 'Mozilla Otari' : 'BYOK Worker'}. Switch to Instant Live to run without a key.`,
        );
        return;
      }
    }

    try {
      await onApply({
        mode: effectiveMode,
        routerBaseUrl: effectiveBaseUrl,
        model: effectiveModel,
        apiKey: effectiveMode === 'instant_live' ? '' : trimmedKey,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end justify-end sm:items-stretch"
          role="dialog"
          aria-modal="true"
          aria-labelledby="model-drawer-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => {
              if (!busy) onClose();
            }}
          />

          <motion.div
            initial={{ opacity: 0, x: 36 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 36 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="obsidian-card safe-bottom relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-h-none sm:max-w-md sm:rounded-none sm:rounded-l-3xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-5">
              <div>
                <h2 id="model-drawer-title" className="text-base font-medium tracking-tight text-white">
                  AI Model Settings
                </h2>
                <p className="font-mono-code mt-0.5 text-xs text-zinc-400">
                  Pluggable Browser Inference · OAW 0.3 Section 4
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                aria-label="Close AI model settings"
                className="btn-titanium flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto px-6 py-5">
              <div className="space-y-3">
                {MODE_OPTIONS.map((option) => {
                  const selected = draftMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleSelectMode(option.id)}
                      className="w-full rounded-2xl p-4 text-left transition-all"
                      style={{
                        backgroundColor: selected ? 'rgba(226, 199, 153, 0.06)' : 'rgba(255,255,255,0.02)',
                        border: selected
                          ? '1px solid rgba(226, 199, 153, 0.45)'
                          : '1px solid rgba(255, 255, 255, 0.08)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          {option.id === 'instant_live' ? (
                            <Sparkles className="h-4 w-4 text-emerald-400" strokeWidth={1.75} />
                          ) : option.id === 'mozilla_otari' ? (
                            <Cpu className="h-4 w-4 text-[#e2c799]" strokeWidth={1.75} />
                          ) : (
                            <KeyRound className="h-4 w-4 text-[#e2c799]" strokeWidth={1.75} />
                          )}
                          <span className="text-sm font-medium text-white">{option.title}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-code rounded border border-white/12 bg-black/40 px-2 py-0.5 text-[11px] text-zinc-300">
                            {option.badge}
                          </span>
                          {selected && <Check className="h-4 w-4 text-[#e2c799]" strokeWidth={2} />}
                        </div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">{option.summary}</p>
                    </button>
                  );
                })}
              </div>

              <div className="obsidian-well mt-4 space-y-3.5 rounded-2xl p-4">
                {(draftMode !== 'instant_live' || draftKey.trim().length > 0) && (
                  <>
                    <div>
                      <label
                        htmlFor="sdr-router-url"
                        className="block text-xs font-medium text-zinc-300"
                      >
                        Provider Base URL
                      </label>
                      <input
                        id="sdr-router-url"
                        type="url"
                        value={draftBaseUrl}
                        onChange={(e) => setDraftBaseUrl(e.target.value)}
                        placeholder="https://api.otari.ai/api/v1"
                        className="font-mono-code mt-1.5 w-full rounded-xl border border-white/12 bg-black/60 px-3.5 py-2.5 text-xs text-zinc-100 outline-none transition focus:border-[#e2c799]/50"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="sdr-model-id"
                        className="block text-xs font-medium text-zinc-300"
                      >
                        Model Identifier
                      </label>
                      <input
                        id="sdr-model-id"
                        type="text"
                        value={draftModel}
                        onChange={(e) => setDraftModel(e.target.value)}
                        placeholder="alibaba/qwen3.8-flash"
                        className="font-mono-code mt-1.5 w-full rounded-xl border border-white/12 bg-black/60 px-3.5 py-2.5 text-xs text-zinc-100 outline-none transition focus:border-[#e2c799]/50"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="sdr-api-key"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {draftMode === 'instant_live'
                      ? 'Optional API Key (switches to Mozilla Otari · Worker RAM)'
                      : 'API Key (Worker RAM Only)'}
                  </label>
                  <input
                    id="sdr-api-key"
                    type="password"
                    data-agent-check="key"
                    autoComplete="off"
                    value={draftKey}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setDraftKey(nextVal);
                      if (draftMode === 'instant_live' && nextVal.trim().length > 0) {
                        setDraftMode('mozilla_otari');
                        setDraftBaseUrl(OTARI_HOSTED_URL);
                        setDraftModel(OTARI_RECOMMENDED_MODEL);
                      }
                    }}
                    placeholder={draftMode === 'byok_worker' ? 'sk-...' : 'otari_...'}
                    className="font-mono-code mt-1.5 w-full rounded-xl border border-white/12 bg-black/60 px-3.5 py-2.5 text-xs text-zinc-100 outline-none transition focus:border-[#e2c799]/50"
                  />
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/10 p-3 text-xs leading-relaxed text-emerald-200">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    Delivered directly into the isolated Capability-Broker Web Worker. Never stored
                    in localStorage or cookies, never included in prompts, and never sent to peer
                    origins.
                  </span>
                </div>
              </div>

              {error && (
                <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              <div className="mt-6 flex flex-col-reverse gap-2.5 border-t border-white/[0.08] pt-5 sm:flex-row sm:items-center sm:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="btn-titanium min-h-[44px] w-full rounded-xl px-4 text-xs font-medium sm:w-auto"
                >
                  Cancel
                </button>
                <motion.button
                  type="submit"
                  data-agent-check="key-save"
                  disabled={busy}
                  whileTap={{ scale: 0.98 }}
                  className="ignition-actuator min-h-[44px] w-full justify-center px-5 text-xs font-medium sm:w-auto"
                >
                  {busy ? 'Initializing Worker…' : 'Save & Apply'}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
