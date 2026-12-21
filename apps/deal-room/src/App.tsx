import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import { AlertCircle, ArrowRight, Lock, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import type {
  PeerInspectionReport,
  ReceiptVerificationResult,
} from '@sovereign-web/core';
import {
  DEFAULT_MODEL_CONFIG,
  DEFAULT_SECRET_CEILING,
  DEFAULT_STRATEGY_ID,
  DealRoomController,
  getDefaultPeers,
  getStrategyDirective,
  type DealSessionSnapshot,
  type ModelConfigState,
  type StrategyDirectiveId,
} from './lib/deal-engine.js';
import {
  playVaultCue,
  playVaultUnlockSound,
  preloadVaultAudio,
  setVaultAudioMuted,
  stopVaultAudio,
  warmUpVaultAudio,
  type VaultAudioCue,
} from './lib/vault-audio.js';
const OneWayChamber3D = lazy(() =>
  import('./components/OneWayChamber3D.js').then((mod) => ({
    default: mod.OneWayChamber3D,
  })),
);
import { WorkspaceTopBar, type WorkspaceTab } from './components/WorkspaceTopBar.js';
import { ModelSettingsDrawer } from './components/ModelSettingsDrawer.js';
import {
  OneWayMirrorBar,
  type MirrorPerspective,
} from './components/OneWayMirrorBar.js';
import { StepProgressStrip } from './components/StepProgressStrip.js';
import { AgentExecutionTrace } from './components/AgentExecutionTrace.js';
import { MandateVaultPanel } from './components/MandateVaultPanel.js';
import { PeerOffersArena } from './components/PeerOffersArena.js';
import {
  CrossOriginConsentModal,
  IrreversibleCommitModal,
  UnknownOutcomeBanner,
} from './components/ConsentAndCommitModals.js';
import { ClearinghouseDossier } from './components/ClearinghouseDossier.js';
import { PeerInspectorWorkspace } from './components/PeerInspectorWorkspace.js';

type StageView = 'vault_gate' | 'workspace';

export function App() {
  // 3D Vault Gate state
  const [view, setView] = useState<StageView>('vault_gate');
  const [armed, setArmed] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const veilRef = useRef<HTMLDivElement | null>(null);
  const unlockActiveRef = useRef(false);

  // Live Deal Room state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('deal_table');
  const [perspective, setPerspective] = useState<MirrorPerspective>('sovereign');
  const [modelConfig, setModelConfig] = useState<ModelConfigState>(DEFAULT_MODEL_CONFIG);
  const [secretCeiling, setSecretCeiling] = useState<number>(DEFAULT_SECRET_CEILING);
  const [appliedCeiling, setAppliedCeiling] = useState<number>(DEFAULT_SECRET_CEILING);
  const [strategyId, setStrategyId] = useState<StrategyDirectiveId>(DEFAULT_STRATEGY_ID);
  const [appliedStrategyId, setAppliedStrategyId] =
    useState<StrategyDirectiveId>(DEFAULT_STRATEGY_ID);

  const [snapshot, setSnapshot] = useState<DealSessionSnapshot | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [modelDrawerOpen, setModelDrawerOpen] = useState<boolean>(false);
  const [consentModalOpen, setConsentModalOpen] = useState<boolean>(false);
  const [commitModalOpen, setCommitModalOpen] = useState<boolean>(false);
  const [tamperedDemoResult, setTamperedDemoResult] =
    useState<ReceiptVerificationResult | null>(null);

  const [inspectorReport, setInspectorReport] = useState<PeerInspectionReport | null>(null);
  const [inspectorBusy, setInspectorBusy] = useState<boolean>(false);
  const [inspectorError, setInspectorError] = useState<string | null>(null);

  const controllerRef = useRef<DealRoomController | null>(null);

  // Bootstrap zero-network session quietly in local RAM
  const initSession = useCallback(
    async (
      ceiling: number,
      cfg: ModelConfigState,
      directiveId: StrategyDirectiveId,
    ): Promise<DealRoomController> => {
      const previous = controllerRef.current;
      controllerRef.current = null;
      if (previous) {
        await previous.dispose().catch(() => {});
      }

      const directive = getStrategyDirective(directiveId);
      const nextController = await DealRoomController.create({
        mandateTerms: directive.mandateTerms,
        secretCeiling: ceiling,
        modelConfig: cfg,
        peers: getDefaultPeers(),
      });

      controllerRef.current = nextController;
      setAppliedCeiling(ceiling);
      setAppliedStrategyId(directiveId);
      setTamperedDemoResult(null);
      setSnapshot(nextController.getSnapshot());
      return nextController;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    setBusy(true);
    initSession(DEFAULT_SECRET_CEILING, DEFAULT_MODEL_CONFIG, DEFAULT_STRATEGY_ID)
      .catch((err) => {
        if (active) {
          setErrorBanner(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => {
      active = false;
      const current = controllerRef.current;
      controllerRef.current = null;
      if (current) {
        void current.dispose().catch(() => {});
      }
    };
  }, [initSession]);

  // 3D Vault Gate transitions
  const handleTriggerUnlock = () => {
    if (unlocking) return;
    setArmed(false);
    if (soundEnabled) playVaultUnlockSound();
    unlockActiveRef.current = true;
    setUnlocking(true);
  };

  const handleUnlockCue = useCallback((cue: VaultAudioCue) => {
    if (!soundEnabledRef.current) return;
    playVaultCue(cue);
  }, []);

  const handleUnlockProgress = useCallback((progress: number) => {
    const el = veilRef.current;
    if (!el || !unlockActiveRef.current) return;
    el.style.transition = 'none';
    // Reach solid obsidian cleanly by progress = 0.98 before swapping views
    const fade = Math.min(1, Math.max(0, (progress - 0.88) / 0.1));
    const eased = fade * fade * (3 - 2 * fade);
    el.style.opacity = String(eased);
  }, []);

  const handleUnlockComplete = useCallback(() => {
    unlockActiveRef.current = false;
    // Keep curtain completely opaque so swap never flashes a reset frame
    if (veilRef.current) {
      veilRef.current.style.transition = 'none';
      veilRef.current.style.opacity = '1';
    }
    // Leave unlocking=true until vault_gate unmounts cleanly
    setView('workspace');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Only reset unlocking & lift the veil AFTER OneWayChamber3D has unmounted
  useEffect(() => {
    if (view !== 'workspace') return;
    setUnlocking(false);

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (veilRef.current) {
          veilRef.current.style.transition = 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)';
          veilRef.current.style.opacity = '0';
        }
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [view]);

  const handleLockVault = () => {
    stopVaultAudio();
    setUnlocking(false);
    setArmed(false);
    unlockActiveRef.current = false;
    if (veilRef.current) {
      veilRef.current.style.transition = 'none';
      veilRef.current.style.opacity = '0';
    }
    setView('vault_gate');
  };

  // Eagerly prefetch mastered vault audio bytes on mount (zero AudioContext warning)
  useEffect(() => {
    setVaultAudioMuted(!soundEnabled);
    if (soundEnabled && view === 'vault_gate') {
      preloadVaultAudio();
    }
  }, [soundEnabled, view]);

  // Live Deal Room handlers
  const handleApplyModelConfig = async (nextConfig: ModelConfigState) => {
    setBusy(true);
    setErrorBanner(null);
    try {
      setModelConfig(nextConfig);
      await initSession(secretCeiling, nextConfig, strategyId);
      toast.success('Isolated AI Broker re-initialized', {
        description: `Mode: ${nextConfig.mode} · Model: ${nextConfig.model}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectStrategy = async (nextStrategyId: StrategyDirectiveId) => {
    if (nextStrategyId === strategyId) return;
    const hadRound = Boolean(snapshot && snapshot.evaluations.length > 0);
    setStrategyId(nextStrategyId);
    setBusy(true);
    setErrorBanner(null);
    try {
      await initSession(secretCeiling, modelConfig, nextStrategyId);
      const directive = getStrategyDirective(nextStrategyId);
      if (hadRound) {
        toast.message(`Strategy updated: ${directive.label}`, {
          description: 'Session reset with a new mandate_hash. Ready to run sealed negotiation.',
        });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetSession = async () => {
    setBusy(true);
    setErrorBanner(null);
    setPerspective('sovereign');
    try {
      await initSession(secretCeiling, modelConfig, strategyId);
      toast.message('Fresh ECDSA P-256 session initialized', {
        description: 'Zero outbound peer requests sent.',
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndRunRound = async () => {
    setBusy(true);
    setErrorBanner(null);
    setTamperedDemoResult(null);
    try {
      let controller = controllerRef.current;
      if (!controller || appliedCeiling !== secretCeiling || appliedStrategyId !== strategyId) {
        controller = await initSession(secretCeiling, modelConfig, strategyId);
      }
      const nextSnapshot = await controller.runFullSealedBidRound(modelConfig.model);
      setSnapshot(nextSnapshot);
      setConsentModalOpen(false);
      toast.success('3 Origins SHA-256 Pinned & Scored', {
        description: nextSnapshot.winner
          ? `Winner: ${nextSnapshot.winner.offer.peerOrigin} ($${nextSnapshot.winner.offer.price}) · 0 bytes sly_data leaked.`
          : 'Round completed and signed to local ECDSA ledger.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorBanner(
        msg.toLowerCase().includes('fetch')
          ? `${msg} — Ensure the 3 local peer servers are running (node scripts/serve-peers.mjs).`
          : msg,
      );
      setConsentModalOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMaliceToctou = async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setBusy(true);
    setErrorBanner(null);
    setTamperedDemoResult(null);
    try {
      const nextSnapshot = await controller.toggleMaliceToctouAndReverify();
      setSnapshot(nextSnapshot);
      if (nextSnapshot.maliceToctouTampered) {
        toast.error('TOCTOU Byte Drift Caught (Fail-Closed)', {
          description: 'Malice server bytes diverged from pinned SHA-256 digest.',
        });
      } else {
        toast.success('Original Malice Bytes Restored & Re-Verified');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCommit = async (options: { readonly simulateDropMidCommit: boolean }) => {
    const controller = controllerRef.current;
    if (!controller) return;
    setBusy(true);
    setErrorBanner(null);
    setTamperedDemoResult(null);
    try {
      const nextSnapshot = await controller.approveAndDispatchCommit({
        simulateDropMidCommit: options.simulateDropMidCommit,
      });
      setSnapshot(nextSnapshot);
      setCommitModalOpen(false);
      if (nextSnapshot.commitRecord?.state === 'UNKNOWN_OUTCOME') {
        toast.warning('Commit Halted in UNKNOWN_OUTCOME', {
          description: 'Automatic retry locked. Verify Idempotency-Key manually.',
        });
      } else {
        toast.success('Binding Order Signed & Sealed (VERIFIED_COMMITTED)');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
      setCommitModalOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleResolveUnknownOutcome = async (
    resolution: 'VERIFIED_COMMITTED' | 'FAILED_SAFE',
  ) => {
    const controller = controllerRef.current;
    if (!controller) return;
    setBusy(true);
    setErrorBanner(null);
    setTamperedDemoResult(null);
    try {
      const nextSnapshot = await controller.resolveUnknownCommitManually({
        resolution,
        note:
          resolution === 'VERIFIED_COMMITTED'
            ? 'Manually verified with peer via Idempotency-Key.'
            : 'Manually marked failed safe after peer confirmation.',
      });
      setSnapshot(nextSnapshot);
      toast.success(`Manual Resolution Logged: ${resolution}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateReceiptTamper = async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setBusy(true);
    try {
      const res = await controller.verifyTamperedCopyDemo();
      setTamperedDemoResult(res);
      toast.error('1-Byte Tamper Detected by ECDSA Verifier');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInspectExternalPeer = async (targetUrl: string) => {
    setInspectorBusy(true);
    setInspectorError(null);
    try {
      const report = await DealRoomController.inspectExternalPeer(targetUrl);
      setInspectorReport(report);
      toast.message(`Peer Audit Complete: ${report.overallStatus}`, {
        description: report.origin ?? targetUrl,
      });
    } catch (err) {
      setInspectorError(err instanceof Error ? err.message : String(err));
    } finally {
      setInspectorBusy(false);
    }
  };

  const hasEvaluatedRound = Boolean(snapshot && snapshot.evaluations.length > 0);
  const peers = snapshot?.peers ?? getDefaultPeers();

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-[#040507] text-zinc-100">
      <Toaster theme="dark" position="bottom-right" />

      {/* Frame-Synced Dark Obsidian + Antique Gold Cinema Dissolve */}
      <div
        ref={veilRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50 transition-opacity duration-150"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle at 50% 50%, rgba(28, 22, 12, 0.96) 0%, #040507 66%)',
        }}
      />

      <AnimatePresence mode="wait">
        {view === 'vault_gate' ? (
          <motion.section
            key="vault-gate"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0 } }}
            transition={{ duration: 0.3 }}
            aria-label="Sovereign Deal Room Vault Gate"
            className="relative flex min-h-[100dvh] flex-col overflow-hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 46% 58% at 68% 52%, rgba(201, 150, 52, 0.1) 0%, rgba(255, 255, 255, 0.022) 42%, transparent 74%), radial-gradient(ellipse 38% 36% at 18% 32%, rgba(255, 255, 255, 0.03), transparent 68%)',
              }}
            />
            <div aria-hidden="true" className="hero-film-grain absolute inset-0" />
            <div aria-hidden="true" className="hero-horizon-arc" />

            {/* Unclipped Full-Viewport 3D Vault Stage (code-split chunk) */}
            <Suspense
              fallback={
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed inset-0 z-10 bg-[#050507]"
                />
              }
            >
              <OneWayChamber3D
                armed={armed}
                unlocking={unlocking}
                onUnlockProgress={handleUnlockProgress}
                onUnlockCue={handleUnlockCue}
                onUnlockComplete={handleUnlockComplete}
              />
            </Suspense>

            <motion.header
              animate={{ opacity: unlocking ? 0 : 1, y: unlocking ? -12 : 0 }}
              transition={{ duration: 0.55 }}
              className="safe-top pointer-events-none relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-5 sm:px-8 sm:pt-8"
            >
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e2c799]/25 bg-white/[0.03] sm:h-8 sm:w-8">
                  <Lock className="h-3.5 w-3.5 text-[#e2c799]" strokeWidth={1.75} />
                </span>
                <span className="truncate text-[14px] font-medium tracking-tight text-zinc-100">
                  Sovereign Deal Room
                </span>
              </div>

              <div className="pointer-events-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundEnabled;
                    setVaultAudioMuted(!next);
                    setSoundEnabled(next);
                    if (next) warmUpVaultAudio();
                  }}
                  title={soundEnabled ? 'Mute vault mechanics' : 'Enable vault mechanics sound'}
                  aria-label={soundEnabled ? 'Mute vault mechanics' : 'Enable vault mechanics sound'}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-zinc-300 transition hover:border-[#e2c799]/40 hover:text-[#e2c799] sm:h-8 sm:w-8"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
                <div className="font-mono-code hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-zinc-300 sm:inline-flex">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.75} />
                  <span>OAW 0.3 · Zero-Server</span>
                </div>
              </div>
            </motion.header>

            <div className="safe-bottom pointer-events-none relative z-20 mx-auto grid w-full max-w-7xl items-start gap-8 px-5 pt-6 pb-[300px] sm:px-8 sm:pt-10 sm:pb-[360px] lg:my-auto lg:grid-cols-12 lg:items-center lg:gap-4 lg:py-0">
              <motion.div
                animate={{ opacity: unlocking ? 0 : 1, x: unlocking ? -28 : 0 }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="lg:col-span-5"
              >
                <div className="font-mono-code mb-3.5 inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#e2c799]/90 sm:mb-5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#e2c799]" />
                  <span>One-Way Cryptographic Vault</span>
                </div>

                <h1 className="font-display text-luxury-gradient text-[2.5rem] leading-[1.04] font-normal tracking-[-0.02em] sm:text-[3.85rem] lg:text-[4.55rem]">
                  Sealed deals.
                  <br />
                  <span className="text-champagne-gradient italic">Sovereign</span> memory.
                </h1>

                <p className="mt-4 max-w-md text-[14px] leading-[1.62] text-zinc-300 sm:mt-5 sm:text-[15px] sm:leading-[1.68]">
                  Compare live cross-origin quotes inside your browser while your price ceiling,
                  API keys, and ECDSA keys never leave local memory.
                </p>

                <div className="mt-6 sm:mt-9">
                  <div className="ignition-housing pointer-events-auto inline-block w-full sm:w-auto">
                    <motion.button
                      type="button"
                      onClick={handleTriggerUnlock}
                      onPointerEnter={() => { if (soundEnabled) warmUpVaultAudio(); setArmed(true); }}
                      onPointerLeave={() => setArmed(false)}
                      onFocus={() => { if (soundEnabled) warmUpVaultAudio(); setArmed(true); }}
                      onBlur={() => setArmed(false)}
                      disabled={unlocking}
                      whileTap={{ scale: 0.985, y: 1 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                      className="ignition-actuator min-h-[52px] w-full px-5 py-3.5 text-left sm:min-w-[300px] sm:px-6 sm:py-4"
                    >
                      <span className="flex items-center gap-3.5">
                        <span
                          className={`flex h-2.5 w-2.5 rounded-full transition-all duration-300 ${
                            armed
                              ? 'bg-[#e2c799] shadow-[0_0_12px_rgba(226,199,153,0.95)]'
                              : 'bg-emerald-400/80 shadow-[0_0_8px_rgba(52,211,153,0.65)]'
                          }`}
                        />
                        <span className="flex flex-col leading-tight">
                          <span className="text-[15px] font-medium tracking-wide text-white">
                            Unlock Deal Room
                          </span>
                          <span className="font-mono-code mt-0.5 text-[11px] uppercase tracking-[0.12em] text-zinc-300">
                            {armed ? 'Key aligned · Press to turn lock' : 'Enter live clearinghouse'}
                          </span>
                        </span>
                      </span>

                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e2c799]/40 bg-[#e2c799]/12">
                        <ArrowRight
                          className={`h-4 w-4 text-[#e2c799] transition-transform duration-300 ${
                            armed ? 'translate-x-0.5' : ''
                          }`}
                          strokeWidth={1.85}
                        />
                      </span>
                    </motion.button>
                  </div>
                </div>

                <div className="font-mono-code mt-7 grid max-w-md grid-cols-3 gap-3 border-t border-white/[0.12] pt-5 sm:mt-10 sm:gap-5 sm:pt-6">
                  <div>
                    <div className="text-[14px] font-semibold tracking-tight text-[#e6cb96] sm:text-[15px]">
                      0 Bytes
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-300">in AI prompts</div>
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold tracking-tight text-emerald-400 sm:text-[15px]">
                      64-Hex
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-300">SHA-256 Pin</div>
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold tracking-tight text-zinc-100 sm:text-[15px]">
                      ECDSA
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-300">Signed Proof</div>
                  </div>
                </div>
              </motion.div>

              <div aria-hidden="true" className="hidden lg:col-span-7 lg:block" />
            </div>
          </motion.section>
        ) : (
          <motion.div
            key="live-workspace"
            initial={{ opacity: 1, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="relative min-h-dvh"
          >
            {/* Quiet Ambient Vault Ceiling Glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-x-0 top-0 h-[420px]"
              style={{
                background:
                  'radial-gradient(ellipse 68% 55% at 50% 0%, rgba(226, 199, 153, 0.065), transparent 72%)',
              }}
            />

            <WorkspaceTopBar
              activeTab={activeTab}
              onSelectTab={(tab) => {
                setActiveTab(tab);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              inferenceMode={snapshot?.inferenceMode ?? modelConfig.mode}
              activeModelName={modelConfig.model}
              onOpenModelSettings={() => setModelDrawerOpen(true)}
              onLockVault={handleLockVault}
            />

            <main className="relative z-10 mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-10">
              {errorBanner && (
                <div
                  role="alert"
                  className="no-print mb-6 flex items-start justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/12 p-4 text-xs text-rose-300"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                    <span className="leading-relaxed">{errorBanner}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setErrorBanner(null)}
                    className="font-mono-code min-h-[32px] shrink-0 text-xs font-semibold underline"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {activeTab === 'deal_table' ? (
                snapshot ? (
                  <div className="space-y-5 sm:space-y-6">
                    <StepProgressStrip
                      hasEvaluatedRound={hasEvaluatedRound}
                      isApproving={consentModalOpen || (busy && !hasEvaluatedRound)}
                      isCommitted={snapshot.commitRecord?.state === 'VERIFIED_COMMITTED'}
                    />

                    <OneWayMirrorBar
                      perspective={perspective}
                      onChange={setPerspective}
                      hasActiveSession={hasEvaluatedRound}
                      secretCeiling={secretCeiling}
                    />

                    <MandateVaultPanel
                      snapshot={snapshot}
                      secretCeiling={secretCeiling}
                      onChangeCeiling={setSecretCeiling}
                      strategyId={strategyId}
                      onSelectStrategy={handleSelectStrategy}
                      perspective={perspective}
                      hasEvaluatedRound={hasEvaluatedRound}
                      busy={busy}
                      onRequestStart={() => setConsentModalOpen(true)}
                      onOpenCommitModal={() => setCommitModalOpen(true)}
                      onResetSession={handleResetSession}
                    />

                    {snapshot.commitRecord && (
                      <UnknownOutcomeBanner
                        commitRecord={snapshot.commitRecord}
                        busy={busy}
                        onResolve={handleResolveUnknownOutcome}
                      />
                    )}

                    {hasEvaluatedRound && <AgentExecutionTrace snapshot={snapshot} />}

                    <PeerOffersArena
                      snapshot={snapshot}
                      perspective={perspective}
                      busy={busy}
                      onToggleMaliceToctou={handleToggleMaliceToctou}
                    />

                    {hasEvaluatedRound && (
                      <ClearinghouseDossier
                        snapshot={snapshot}
                        tamperedDemoResult={tamperedDemoResult}
                        busy={busy}
                        onSimulateReceiptTamper={handleSimulateReceiptTamper}
                        onRestoreReceiptCheck={() => setTamperedDemoResult(null)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="obsidian-card rounded-3xl p-10 text-center text-xs text-zinc-400">
                    Initializing local Web Crypto ECDSA P-256 keypair and isolated Worker…
                  </div>
                )
              ) : (
                <PeerInspectorWorkspace
                  peers={peers}
                  report={inspectorReport}
                  busy={inspectorBusy}
                  error={inspectorError}
                  onInspect={handleInspectExternalPeer}
                />
              )}
            </main>

            <footer className="no-print mt-12 border-t border-white/[0.06] py-7 text-center text-xs text-zinc-400">
              <div className="mx-auto max-w-7xl px-4 sm:px-8">
                Sovereign Deal Room · Zero-Server Browser Runtime · OAW MVP Profile 0.3 ·
                Non-Extractable ECDSA P-256
              </div>
            </footer>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals & Drawers */}
      <ModelSettingsDrawer
        open={modelDrawerOpen}
        config={modelConfig}
        busy={busy}
        onClose={() => setModelDrawerOpen(false)}
        onApply={handleApplyModelConfig}
      />

      <CrossOriginConsentModal
        open={consentModalOpen}
        peers={peers}
        busy={busy}
        onCancel={() => setConsentModalOpen(false)}
        onApprove={handleApproveAndRunRound}
      />

      <IrreversibleCommitModal
        open={commitModalOpen}
        winner={snapshot?.winner ?? null}
        busy={busy}
        onCancel={() => setCommitModalOpen(false)}
        onConfirmCommit={handleConfirmCommit}
      />
    </div>
  );
}

export default App;
