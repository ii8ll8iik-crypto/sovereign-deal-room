import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type {
  PeerInspectionReport,
  ReceiptVerificationResult,
} from '@sovereign-web/core';
import {
  DEFAULT_MANDATE_TERMS,
  DEFAULT_MODEL_CONFIG,
  DEFAULT_SECRET_CEILING,
  DealRoomController,
  getDefaultPeers,
  type DealSessionSnapshot,
  type ModelConfigState,
} from './lib/deal-engine.js';
import { TopBar, type ActiveTab, type ThemeMode } from './components/TopBar.js';
import { ModelSettingsDrawer } from './components/ModelSettingsDrawer.js';
import {
  OneWayMirrorToggle,
  type MirrorPerspective,
} from './components/OneWayMirrorToggle.js';
import { MandateVaultCard } from './components/MandateVaultCard.js';
import { PeerOffersGrid } from './components/PeerOffersGrid.js';
import {
  CrossOriginConsentModal,
  IrreversibleCommitModal,
  UnknownOutcomeBanner,
} from './components/ConsentAndCommitModals.js';
import { ClearinghouseDossier } from './components/ClearinghouseDossier.js';
import { PeerInspectorTab } from './components/PeerInspectorTab.js';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>('paper');
  const [activeTab, setActiveTab] = useState<ActiveTab>('deal_table');
  const [perspective, setPerspective] = useState<MirrorPerspective>('sovereign');

  const [modelConfig, setModelConfig] = useState<ModelConfigState>(DEFAULT_MODEL_CONFIG);
  const [secretCeiling, setSecretCeiling] = useState<number>(DEFAULT_SECRET_CEILING);
  const [appliedCeiling, setAppliedCeiling] = useState<number>(DEFAULT_SECRET_CEILING);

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

  // Sync theme token & mobile browser status-bar color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'paper' ? '#F6F4EF' : '#0B0C0F');
    }
  }, [theme]);

  const initSession = useCallback(
    async (ceiling: number, cfg: ModelConfigState): Promise<DealRoomController> => {
      const previous = controllerRef.current;
      controllerRef.current = null;
      if (previous) {
        await previous.dispose().catch(() => {});
      }

      const nextController = await DealRoomController.create({
        mandateTerms: DEFAULT_MANDATE_TERMS,
        secretCeiling: ceiling,
        modelConfig: cfg,
        peers: getDefaultPeers(),
      });

      controllerRef.current = nextController;
      setAppliedCeiling(ceiling);
      setTamperedDemoResult(null);
      setSnapshot(nextController.getSnapshot());
      return nextController;
    },
    [],
  );

  // Initial zero-network session bootstrap
  useEffect(() => {
    let active = true;
    setBusy(true);
    initSession(DEFAULT_SECRET_CEILING, DEFAULT_MODEL_CONFIG)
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

  const handleApplyModelConfig = async (nextConfig: ModelConfigState) => {
    setBusy(true);
    setErrorBanner(null);
    try {
      setModelConfig(nextConfig);
      await initSession(secretCeiling, nextConfig);
    } finally {
      setBusy(false);
    }
  };

  const handleResetSession = async () => {
    setBusy(true);
    setErrorBanner(null);
    setPerspective('sovereign');
    try {
      await initSession(secretCeiling, modelConfig);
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
      if (!controller || appliedCeiling !== secretCeiling) {
        controller = await initSession(secretCeiling, modelConfig);
      }
      const nextSnapshot = await controller.runFullSealedBidRound(modelConfig.model);
      setSnapshot(nextSnapshot);
      setConsentModalOpen(false);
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
    } catch (err) {
      setInspectorError(err instanceof Error ? err.message : String(err));
    } finally {
      setInspectorBusy(false);
    }
  };

  const hasEvaluatedRound = Boolean(snapshot && snapshot.evaluations.length > 0);
  const peers = snapshot?.peers ?? getDefaultPeers();

  return (
    <div className="min-h-dvh">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        inferenceMode={snapshot?.inferenceMode ?? modelConfig.mode}
        activeModelName={modelConfig.model}
        onOpenModelSettings={() => setModelDrawerOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'paper' ? 'obsidian' : 'paper'))}
      />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-9">
        {errorBanner && (
          <div
            role="alert"
            className="no-print mb-5 flex items-start justify-between gap-3 rounded-2xl p-4 text-xs"
            style={{
              backgroundColor: 'var(--seal-crimson-bg)',
              color: 'var(--seal-crimson)',
              border: '1px solid var(--seal-crimson-border)',
            }}
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="leading-relaxed">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-mono-tech shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'deal_table' ? (
          snapshot ? (
            <div className="space-y-6">
              {/* Signature One-Way Mirror Control */}
              <OneWayMirrorToggle
                perspective={perspective}
                onChange={setPerspective}
                hasActiveSession={hasEvaluatedRound}
              />

              {/* Step 1: Mandate & Sovereign Vault */}
              <MandateVaultCard
                snapshot={snapshot}
                secretCeiling={secretCeiling}
                onChangeCeiling={setSecretCeiling}
                perspective={perspective}
                hasEvaluatedRound={hasEvaluatedRound}
                busy={busy}
                onRequestStart={() => setConsentModalOpen(true)}
                onOpenCommitModal={() => setCommitModalOpen(true)}
                onResetSession={handleResetSession}
              />

              {/* UNKNOWN_OUTCOME Manual Gate (Appears only on Mid-Commit Drop) */}
              {snapshot.commitRecord && (
                <UnknownOutcomeBanner
                  commitRecord={snapshot.commitRecord}
                  busy={busy}
                  onResolve={handleResolveUnknownOutcome}
                />
              )}

              {/* Step 2: Sealed Envelopes -> Cross-Origin Pinned Offers */}
              <PeerOffersGrid
                snapshot={snapshot}
                perspective={perspective}
                busy={busy}
                onToggleMaliceToctou={handleToggleMaliceToctou}
              />

              {/* Step 3: Printable Clearinghouse Forensic Dossier */}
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
            <div className="sdr-card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
              Initializing local Web Crypto ECDSA keypair and isolated Worker…
            </div>
          )
        ) : (
          <PeerInspectorTab
            peers={peers}
            report={inspectorReport}
            busy={inspectorBusy}
            error={inspectorError}
            onInspect={handleInspectExternalPeer}
          />
        )}
      </main>

      {/* Quiet Institutional Footer */}
      <footer
        className="no-print mt-12 border-t py-6 text-center text-[11px]"
        style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}
      >
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          Sovereign Deal Room · Zero-Server Browser Runtime · OAW MVP Profile 0.3 · Non-Extractable
          ECDSA P-256
        </div>
      </footer>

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
