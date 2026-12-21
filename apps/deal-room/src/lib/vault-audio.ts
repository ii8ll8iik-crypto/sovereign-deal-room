/**
 * Real-Recording Audio Engine (Web Audio API Buffer Playback — Zero Synthesis).
 * Authentic CC0 recordings mastered in apps/deal-room/public/audio/.
 *
 * Frame-accurate cue timings (fixed real seconds in OneWayChamber3D.tsx, total 2.28s):
 *   insert : 0.51s (key finishes seating in cylinder)
 *   turn   : 0.59s (90° lock-cylinder turn + deadbolt retraction begins)
 *   open   : 1.10s (twin smoked-glass armored doors begin parting)
 */

export type VaultAudioCue = 'insert' | 'turn' | 'open';

export const VAULT_AUDIO_CONFIG = {
  /** 'single' uses the mastered /audio/vault-unlock.mp3 soundtrack synced to UNLOCK_DURATION_SEC. */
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
let resumePromise: Promise<void> | null = null;
let audioMuted = false;
let playbackGen = 0;

const rawBufferCache = new Map<string, ArrayBuffer>();
const inFlightRawFetches = new Map<string, Promise<ArrayBuffer | null>>();
const decodedCache = new Map<string, AudioBuffer>();
const inFlightDecodes = new Map<string, Promise<AudioBuffer | null>>();
const activePlaybacks = new Set<{ source: AudioBufferSourceNode; gain: GainNode }>();

export function isVaultAudioEnabled(): boolean {
  return VAULT_AUDIO_CONFIG.mode !== 'off' && !audioMuted;
}

function getConfiguredUrls(): string[] {
  if (VAULT_AUDIO_CONFIG.mode === 'off') return [];
  if (VAULT_AUDIO_CONFIG.mode === 'single') return [VAULT_AUDIO_CONFIG.singleFile];
  return [
    VAULT_AUDIO_CONFIG.cueFiles.insert,
    VAULT_AUDIO_CONFIG.cueFiles.turn,
    VAULT_AUDIO_CONFIG.cueFiles.open,
  ];
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new Ctor();
      resumePromise = null;
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function resumeContextOnce(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'running') return Promise.resolve(true);
  if (ctx.state === 'closed') return Promise.resolve(false);
  if (!resumePromise) {
    resumePromise = ctx
      .resume()
      .catch(() => {})
      .finally(() => {
        resumePromise = null;
      });
  }
  return resumePromise.then(() => ctx.state === 'running');
}

function fetchRawBytes(url: string): Promise<ArrayBuffer | null> {
  const cached = rawBufferCache.get(url);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightRawFetches.get(url);
  if (existing) return existing;

  const p = fetch(url)
    .then(async (res) => {
      if (!res.ok) return null;
      const raw = await res.arrayBuffer();
      rawBufferCache.set(url, raw);
      return raw;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRawFetches.delete(url);
    });

  inFlightRawFetches.set(url, p);
  return p;
}

function loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const cached = decodedCache.get(url);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightDecodes.get(url);
  if (existing) return existing;

  const p = fetchRawBytes(url)
    .then(async (raw) => {
      if (!raw || ctx.state === 'closed') return null;
      // Slice before decoding so cached ArrayBuffer is never detached across contexts
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      decodedCache.set(url, decoded);
      return decoded;
    })
    .catch(() => null)
    .finally(() => {
      inFlightDecodes.delete(url);
    });

  inFlightDecodes.set(url, p);
  return p;
}

function preloadDecodedFiles(ctx: AudioContext): void {
  for (const url of getConfiguredUrls()) {
    void loadBuffer(ctx, url);
  }
}

function stopActivePlaybacks(): void {
  const ctx = sharedCtx;
  for (const entry of activePlaybacks) {
    try {
      if (ctx && ctx.state === 'running') {
        entry.gain.gain.cancelScheduledValues(ctx.currentTime);
        entry.gain.gain.setValueAtTime(entry.gain.gain.value, ctx.currentTime);
        entry.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.012);
        entry.source.stop(ctx.currentTime + 0.015);
      } else {
        entry.source.stop();
      }
    } catch {
      // Source may have already finished
    }
  }
  activePlaybacks.clear();
}

function playDecodedBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  gainLevel: number,
  offsetSec = 0,
): void {
  if (audioMuted || ctx.state !== 'running') return;
  const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.02)));
  if (safeOffset >= buffer.duration) return;

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainLevel, ctx.currentTime);

  source.connect(gain);
  gain.connect(ctx.destination);

  const entry = { source, gain };
  activePlaybacks.add(entry);
  source.onended = () => {
    activePlaybacks.delete(entry);
    source.disconnect();
    gain.disconnect();
  };

  source.start(ctx.currentTime, safeOffset);
}

function triggerFile(
  url: string,
  options?: {
    gainLevel?: number;
    stopPrevious?: boolean;
    compensateLatency?: boolean;
  },
): void {
  if (audioMuted || VAULT_AUDIO_CONFIG.mode === 'off') return;
  const ctx = ensureContext();
  if (!ctx) return;

  const gainLevel = options?.gainLevel ?? VAULT_AUDIO_CONFIG.masterVolume;
  const myGen = options?.stopPrevious ? ++playbackGen : playbackGen;
  if (options?.stopPrevious) stopActivePlaybacks();
  const triggerAtMs = typeof performance !== 'undefined' ? performance.now() : 0;

  const tryStart = (buffer: AudioBuffer, allowLateComp: boolean) => {
    if (audioMuted || myGen !== playbackGen || ctx.state !== 'running') return;
    let offsetSec = 0;
    if (allowLateComp && options?.compensateLatency && triggerAtMs > 0) {
      const elapsedSec = (performance.now() - triggerAtMs) / 1000;
      // Drop silently if browser blocked/stalled long enough to desync animation
      if (elapsedSec > 0.25) return;
      offsetSec = Math.max(0, elapsedSec);
    }
    playDecodedBuffer(ctx, buffer, gainLevel, offsetSec);
  };

  const cached = decodedCache.get(url);
  if (ctx.state === 'running' && cached) {
    tryStart(cached, false);
    return;
  }

  const readyPromise = resumeContextOnce(ctx);
  const bufferPromise = cached ? Promise.resolve(cached) : loadBuffer(ctx, url);

  void Promise.all([readyPromise, bufferPromise])
    .then(([isRunning, decoded]) => {
      if (!isRunning || !decoded) return;
      tryStart(decoded, true);
    })
    .catch(() => {});
}

/**
 * Eagerly fetch configured audio bytes on mount without creating an AudioContext
 * (avoids Chromium autoplay-policy console warnings before a user gesture).
 */
export function preloadVaultAudio(): void {
  if (VAULT_AUDIO_CONFIG.mode === 'off' || typeof window === 'undefined') return;
  try {
    for (const url of getConfiguredUrls()) {
      void fetchRawBytes(url);
    }
  } catch {
    // Gracefully ignore restricted environments
  }
}

/** Sync mute state cleanly; immediately fades/stops active playback when muted. */
export function setVaultAudioMuted(muted: boolean): void {
  audioMuted = muted;
  if (muted) {
    playbackGen += 1;
    stopActivePlaybacks();
  }
}

/** Stop any in-flight vault unlock audio (e.g. when resetting/locking the vault). */
export function stopVaultAudio(): void {
  playbackGen += 1;
  stopActivePlaybacks();
}

/** Call on user gesture (pointerenter/focus/unmute) to unlock OS audio and decode clips. */
export function warmUpVaultAudio(): void {
  if (VAULT_AUDIO_CONFIG.mode === 'off' || audioMuted) return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void resumeContextOnce(ctx);
    }
    preloadDecodedFiles(ctx);
  } catch {
    // Ignore muted/restricted environments
  }
}

/** Call synchronously inside the Unlock click handler. */
export function playVaultUnlockSound(): void {
  if (VAULT_AUDIO_CONFIG.mode === 'off' || audioMuted) return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    if (VAULT_AUDIO_CONFIG.mode === 'single') {
      triggerFile(VAULT_AUDIO_CONFIG.singleFile, {
        stopPrevious: true,
        compensateLatency: true,
      });
    } else {
      preloadDecodedFiles(ctx);
      if (ctx.state === 'suspended') {
        void resumeContextOnce(ctx);
      }
    }
  } catch {
    // Gracefully ignore in muted/headless environments
  }
}

/** Called frame-accurately by OneWayChamber3D when mode === 'cues'. */
export function playVaultCue(cue: VaultAudioCue): void {
  if (VAULT_AUDIO_CONFIG.mode !== 'cues' || audioMuted) return;
  try {
    triggerFile(VAULT_AUDIO_CONFIG.cueFiles[cue]);
  } catch {
    // Gracefully ignore
  }
}
