const STORAGE_KEY = "teenpatti_sound_muted";

let audioCtx = null;
let hasUserGesture = false;
let gestureListenerAttached = false;

export function readMutedPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeMutedPreference(muted) {
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? "true" : "false");
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export function attachAudioUnlockListener() {
  if (typeof window === "undefined" || gestureListenerAttached) return () => {};
  gestureListenerAttached = true;

  const unlock = () => {
    hasUserGesture = true;
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });

  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    gestureListenerAttached = false;
  };
}

function getContext(muted) {
  if (muted || !hasUserGesture || typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

let cachedNoiseBuffer = null;
let cachedNoiseRate = 0;

function getNoiseBuffer(ctx) {
  if (cachedNoiseBuffer && cachedNoiseRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * 0.12));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }
  cachedNoiseBuffer = buffer;
  cachedNoiseRate = ctx.sampleRate;
  return buffer;
}

function playNoiseBurst(ctx, startTime, duration, filterFreq, gainVal) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(filterFreq, startTime);
  filter.Q.setValueAtTime(1.8, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainVal, startTime);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(startTime, 0, duration);
}

export function playShuffleRiffle(muted) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const now = ctx.currentTime;
  for (let i = 0; i < 8; i++) {
    playNoiseBurst(ctx, now + 0.25 + i * 0.055, 0.035, 1900 + i * 110, 0.07);
  }
}

export function playCardTick(muted, delaySec = 0) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const t = ctx.currentTime + delaySec;
  playNoiseBurst(ctx, t, 0.028, 2400, 0.055);
}

export function playChipClink(muted, delaySec = 0) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const t = ctx.currentTime + delaySec;
  [1850, 2720].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(idx === 0 ? 0.055 : 0.03, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  });
}

export function playFlipWhoosh(muted) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const t = ctx.currentTime;
  playNoiseBurst(ctx, t, 0.11, 1400, 0.06);
}

export function playWinChime(muted) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const t = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    const start = t + idx * 0.085;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.08, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.38);
  });
}

export function playTurnTick(muted) {
  const ctx = getContext(muted);
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(880, t);
  gain.gain.setValueAtTime(0.035, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.05);
}
