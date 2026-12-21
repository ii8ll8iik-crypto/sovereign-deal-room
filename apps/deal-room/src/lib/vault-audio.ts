/**
 * Real-Recording Audio Engine (Web Audio API Buffer Playback — Zero Synthesis).
 * Drop authentic CC0 / royalty-free .mp3 recordings into apps/deal-room/public/audio/
 * and flip `mode` from 'off' to 'single' or 'cues' below.
 *
 * Frame-accurate cue timings (fixed real seconds in OneWayChamber3D.tsx, total 2.28s):
 *   insert : 0.51s (key finishes seating in cylinder)
 *   turn   : 0.59s (90° lock-cylinder turn + deadbolt retraction begins)
 *   open   : 1.10s (twin smoked-glass armored doors begin parting)
 */

export type VaultAudioCue = 'insert' | 'turn' | 'open';

export const VAULT_AUDIO_CONFIG = {
  /** Keep 'off' until real audio files exist in public/audio/ to prevent 404 console errors. */
  mode: 'off' as 'off' | 'single' | 'cues',
  singleFile: '/audio/vault-unlock.mp3',
  cueFiles: {
    insert: '/audio/key-seat.mp3',
    turn: '/audio/lock-turn.mp3',
    open: '/audio/door-open.mp3',
  },
  masterVolume: 0.85,
} as const;

let sharedCtx: AudioContext | null = null;
const bufferCache = new Map<string, AudioBuffer>();
let preloadStarted = false;

export function isVaultAudioEnabled(): boolean {
  return VAULT_AUDIO_CONFIG.mode !== 'off';
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

async function loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(url);
  if (cached) return cached;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const raw = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw);
    bufferCache.set(url, decoded);
    return decoded;
  } catch {
    return null;
  }
}

function preloadConfiguredFiles(ctx: AudioContext): void {
  if (preloadStarted || VAULT_AUDIO_CONFIG.mode === 'off') return;
  preloadStarted = true;
  if (VAULT_AUDIO_CONFIG.mode === 'single') {
    void loadBuffer(ctx, VAULT_AUDIO_CONFIG.singleFile);
  } else {
    void loadBuffer(ctx, VAULT_AUDIO_CONFIG.cueFiles.insert);
    void loadBuffer(ctx, VAULT_AUDIO_CONFIG.cueFiles.turn);
    void loadBuffer(ctx, VAULT_AUDIO_CONFIG.cueFiles.open);
  }
}

function playDecodedBuffer(ctx: AudioContext, buffer: AudioBuffer, gainLevel: number): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainLevel, ctx.currentTime);

  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(ctx.currentTime);
}

function triggerFile(url: string, gainLevel = VAULT_AUDIO_CONFIG.masterVolume): void {
  const ctx = ensureContext();
  if (!ctx) return;

  const run = () => {
    const cached = bufferCache.get(url);
    if (cached) {
      playDecodedBuffer(ctx, cached, gainLevel);
      return;
    }
    void loadBuffer(ctx, url).then((decoded) => {
      if (decoded) playDecodedBuffer(ctx, decoded, gainLevel);
    });
  };

  if (ctx.state === 'running') {
    run();
  } else {
    void ctx.resume().then(run).catch(() => {});
  }
}

/** Call on button hover/focus to unlock OS audio and preload real clips before clicking */
export function warmUpVaultAudio(): void {
  if (VAULT_AUDIO_CONFIG.mode === 'off') return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    preloadConfiguredFiles(ctx);
  } catch {
    // Ignore muted/restricted environments
  }
}

/** Call synchronously inside the Unlock click handler */
export function playVaultUnlockSound(): void {
  if (VAULT_AUDIO_CONFIG.mode === 'off') return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    preloadConfiguredFiles(ctx);
    if (VAULT_AUDIO_CONFIG.mode === 'single') {
      triggerFile(VAULT_AUDIO_CONFIG.singleFile);
    }
  } catch {
    // Gracefully ignore in muted/headless environments
  }
}

/** Called frame-accurately by OneWayChamber3D when mode === 'cues' */
export function playVaultCue(cue: VaultAudioCue): void {
  if (VAULT_AUDIO_CONFIG.mode !== 'cues') return;
  try {
    const url = VAULT_AUDIO_CONFIG.cueFiles[cue];
    triggerFile(url);
  } catch {
    // Gracefully ignore
  }
}
