"use client";

const MUTE_KEY = "tk_vault_sound_muted";

export function isSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTE_KEY) === "true";
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MUTE_KEY, muted ? "true" : "false");
}

/**
 * Synthesizes a crisp, warm two-tone royal alert chime using Web Audio API.
 * Respects mute preference and safely handles browser autoplay restrictions.
 */
export function playAlertChime(force = false): boolean {
  if (typeof window === "undefined") return false;
  if (!force && isSoundMuted()) return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [
      { freq: 587.33, start: 0, duration: 0.16, peak: 0.16 }, // D5
      { freq: 880.0, start: 0.11, duration: 0.24, peak: 0.18 }, // A5
      { freq: 1174.66, start: 0.22, duration: 0.34, peak: 0.12 }, // D6
    ];

    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
    });

    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 900);

    return true;
  } catch {
    return false;
  }
}
