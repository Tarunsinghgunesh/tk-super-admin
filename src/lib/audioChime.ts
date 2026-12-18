"use client";

import { AlertTone } from "@/types/vault";

const MUTE_KEY = "tk_vault_sound_muted";
const TONE_KEY = "tk_vault_alert_tone";

export function isSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTE_KEY) === "true";
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MUTE_KEY, muted ? "true" : "false");
}

export function getSavedAlertTone(): AlertTone {
  if (typeof window === "undefined") return "soft-chime";
  const val = window.localStorage.getItem(TONE_KEY);
  if (val === "crisp-bell" || val === "alert-ping" || val === "soft-chime") return val;
  return "soft-chime";
}

export function setSavedAlertTone(tone: AlertTone): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TONE_KEY, tone);
}

/**
 * Synthesizes selectable TK Super Admin OS alert tones using Web Audio API.
 */
export function playAlertChime(force = false, toneOverride?: AlertTone): boolean {
  if (typeof window === "undefined") return false;
  if (!force && isSoundMuted()) return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  const tone = toneOverride ?? getSavedAlertTone();

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const presets: Record<
      AlertTone,
      Array<{ freq: number; start: number; duration: number; peak: number; type: OscillatorType }>
    > = {
      "soft-chime": [
        { freq: 587.33, start: 0, duration: 0.16, peak: 0.14, type: "sine" },
        { freq: 880.0, start: 0.11, duration: 0.24, peak: 0.16, type: "sine" },
        { freq: 1174.66, start: 0.22, duration: 0.34, peak: 0.11, type: "sine" },
      ],
      "crisp-bell": [
        { freq: 987.77, start: 0, duration: 0.18, peak: 0.16, type: "triangle" },
        { freq: 1318.51, start: 0.08, duration: 0.32, peak: 0.14, type: "sine" },
      ],
      "alert-ping": [
        { freq: 783.99, start: 0, duration: 0.1, peak: 0.18, type: "triangle" },
        { freq: 1046.5, start: 0.12, duration: 0.12, peak: 0.18, type: "triangle" },
        { freq: 1567.98, start: 0.24, duration: 0.24, peak: 0.14, type: "sine" },
      ],
    };

    const notes = presets[tone];
    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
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
    }, 950);

    return true;
  } catch {
    return false;
  }
}
