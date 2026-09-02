/**
 * Zero-asset sound effects: every sound is synthesized from plain oscillators
 * and gain envelopes, so the app ships no audio files and the whole palette is
 * a small data table (SFX_TONES) that tests can read.
 *
 * Policy (Phase 8 plan, "SFX"):
 *  - default ON, muted only by the player's own button (persisted in
 *    localStorage under SFX_STORAGE_KEY; storage failures fall back to ON);
 *  - reduced motion does NOT mute audio - motion and sound are separate
 *    accessibility choices;
 *  - the AudioContext is created lazily, only once a user gesture has
 *    happened (browser autoplay policy), and every Web Audio call is wrapped
 *    so a missing/blocked implementation is silent, never an exception.
 */

export type SfxName = "call" | "daub" | "letter" | "clash" | "win" | "lose";

export const SFX_NAMES: readonly SfxName[] = ["call", "daub", "letter", "clash", "win", "lose"];

/** One oscillator note: `at`/`duration` in seconds relative to play(), `peak` a 0-1 multiplier of SFX_MASTER_GAIN. */
export interface SfxTone {
  readonly wave: OscillatorType;
  readonly freq: number;
  readonly at: number;
  readonly duration: number;
  readonly peak: number;
  /** Cents, for the deliberately dirty two-oscillator clash. */
  readonly detune?: number;
}

/** Master volume for every sound - deliberately quiet, this plays over and over during a match. */
export const SFX_MASTER_GAIN = 0.15;

/** Ramp-up time to a note's peak; long enough to avoid a click, short enough to still read as percussive. */
export const SFX_ATTACK_SECONDS = 0.008;

/**
 * Every note of one play() call is scheduled a hair in the future rather than
 * at exactly `currentTime`, where the browser would start mid-attack and clip
 * the ramp into a click.
 */
export const SFX_LOOKAHEAD_SECONDS = 0.002;

export const SFX_STORAGE_KEY = "thebingofi.sound";

/**
 * The palette. One entry per moment the match produces:
 * call = a number is called (short square blip), daub = one of MY cells gets
 * marked (low sine thump), letter = a BINGO letter lights up (two-note
 * triangle chime), clash = a Nullify (detuned saw hit), win = the four-note
 * arpeggio, lose = a single low note that fades.
 */
export const SFX_TONES: Readonly<Record<SfxName, readonly SfxTone[]>> = {
  call: [{ wave: "square", freq: 880, at: 0, duration: 0.07, peak: 0.45 }],
  daub: [{ wave: "sine", freq: 180, at: 0, duration: 0.16, peak: 1 }],
  letter: [
    { wave: "triangle", freq: 783.99, at: 0, duration: 0.13, peak: 0.7 },
    { wave: "triangle", freq: 1046.5, at: 0.08, duration: 0.18, peak: 0.6 },
  ],
  clash: [
    { wave: "sawtooth", freq: 220, at: 0, duration: 0.28, peak: 0.4 },
    { wave: "sawtooth", freq: 220, at: 0, duration: 0.28, peak: 0.4, detune: 32 },
  ],
  win: [
    { wave: "triangle", freq: 523.25, at: 0, duration: 0.25, peak: 0.6 },
    { wave: "triangle", freq: 659.25, at: 0.1, duration: 0.25, peak: 0.6 },
    { wave: "triangle", freq: 783.99, at: 0.2, duration: 0.25, peak: 0.6 },
    { wave: "triangle", freq: 1046.5, at: 0.3, duration: 0.5, peak: 0.7 },
  ],
  lose: [{ wave: "sine", freq: 196, at: 0, duration: 0.7, peak: 0.6 }],
};

/** When each of a note's three gain points falls, in AudioContext time. */
export interface SfxEnvelope {
  readonly startAt: number;
  readonly peakAt: number;
  readonly endAt: number;
  readonly peakGain: number;
}

/** Pure: places one tone on the context clock. Exported so the schedule is testable without any audio. */
export function envelopeFor(tone: SfxTone, startTime: number): SfxEnvelope {
  const startAt = startTime + tone.at;
  return {
    startAt,
    peakAt: startAt + SFX_ATTACK_SECONDS,
    endAt: startAt + tone.duration,
    peakGain: tone.peak * SFX_MASTER_GAIN,
  };
}

export interface Sfx {
  play(name: SfxName): void;
  setMuted(m: boolean): void;
  muted(): boolean;
  dispose(): void;
}

/** The two `localStorage` methods this module uses - injectable so tests never touch a real one. */
export interface SfxStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SfxOptions {
  /** Injected in tests; production builds one real AudioContext lazily. */
  readonly createContext?: () => AudioContext;
  /** `null` disables persistence entirely; omitted means `window.localStorage` when available. */
  readonly storage?: SfxStorageLike | null;
  /** Autoplay-policy guard - see defaultHasUserGesture. */
  readonly hasUserGesture?: () => boolean;
}

/** exponentialRampToValueAtTime cannot ramp to (or from) exactly 0. */
const SILENCE = 0.0001;

export function createSfx(options: SfxOptions = {}): Sfx {
  armGestureWatch();
  const createContext = options.createContext ?? (() => new AudioContext());
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const hasUserGesture = options.hasUserGesture ?? defaultHasUserGesture;
  let context: AudioContext | null = null;
  let isMuted = readMuted(storage);

  /** Creates the context on first use, but only after a user gesture; returns null while there hasn't been one. */
  function ensureContext(): AudioContext | null {
    try {
      if (!context) {
        if (!hasUserGesture()) return null;
        context = createContext();
      }
      if (context.state === "suspended") void context.resume();
      return context;
    } catch {
      return null;
    }
  }

  return {
    play(name) {
      if (isMuted) return;
      const ctx = ensureContext();
      if (!ctx) return;
      try {
        // One clock read per sound: every tone's `at` offset is relative to
        // the same moment, so a multi-note arpeggio keeps its intervals even
        // if `currentTime` advances between notes.
        const startTime = ctx.currentTime + SFX_LOOKAHEAD_SECONDS;
        for (const tone of SFX_TONES[name]) scheduleTone(ctx, tone, startTime);
      } catch {
        // A blocked/exhausted Web Audio implementation must never break a
        // click handler - the match is played without sound.
      }
    },
    setMuted(m) {
      isMuted = m;
      writeMuted(storage, m);
    },
    muted: () => isMuted,
    dispose() {
      try {
        void context?.close();
      } catch {
        // Already closed or never really opened - nothing to clean up.
      }
      context = null;
    },
  };
}

function scheduleTone(ctx: AudioContext, tone: SfxTone, startTime: number): void {
  const envelope = envelopeFor(tone, startTime);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(SILENCE, envelope.startAt);
  gain.gain.exponentialRampToValueAtTime(envelope.peakGain, envelope.peakAt);
  gain.gain.exponentialRampToValueAtTime(SILENCE, envelope.endAt);
  gain.connect(ctx.destination);

  const oscillator = ctx.createOscillator();
  oscillator.type = tone.wave;
  oscillator.frequency.setValueAtTime(tone.freq, envelope.startAt);
  if (tone.detune) oscillator.detune.setValueAtTime(tone.detune, envelope.startAt);
  oscillator.connect(gain);
  oscillator.onended = () => gain.disconnect();
  oscillator.start(envelope.startAt);
  oscillator.stop(envelope.endAt);
}

function defaultStorage(): SfxStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * True once the page has seen a real user gesture, which is when creating an
 * AudioContext actually yields a running one. `navigator.userActivation`
 * answers directly where it exists; on browsers without the User Activation
 * API (Firefox < 120, Safari < 17.4) we watch for the first pointer/key event
 * ourselves rather than assuming a gesture already happened, so no context is
 * ever constructed before one (Phase 8 plan: "created/resumed only after the
 * first user gesture").
 */
let sawUserGesture = false;

function rememberUserGesture(): void {
  sawUserGesture = true;
  window.removeEventListener("pointerdown", rememberUserGesture, true);
  window.removeEventListener("keydown", rememberUserGesture, true);
}

let gestureWatchArmed = false;

/**
 * Attached on the first createSfx() call, not at import time: a module-level
 * listener would be an import side effect (and a `window` touch in any
 * non-browser context that merely imports this file).
 */
function armGestureWatch(): void {
  if (gestureWatchArmed || typeof window === "undefined") return;
  gestureWatchArmed = true;
  window.addEventListener("pointerdown", rememberUserGesture, true);
  window.addEventListener("keydown", rememberUserGesture, true);
}

function defaultHasUserGesture(): boolean {
  const nav = globalThis.navigator as (Navigator & { userActivation?: { hasBeenActive: boolean } }) | undefined;
  return nav?.userActivation?.hasBeenActive ?? sawUserGesture;
}

/** Sound is ON unless the player explicitly turned it off - an unreadable storage means ON. */
function readMuted(storage: SfxStorageLike | null): boolean {
  try {
    return storage?.getItem(SFX_STORAGE_KEY) === "off";
  } catch {
    return false;
  }
}

function writeMuted(storage: SfxStorageLike | null, muted: boolean): void {
  try {
    storage?.setItem(SFX_STORAGE_KEY, muted ? "off" : "on");
  } catch {
    // Private mode / quota - the toggle still works for this tab session.
  }
}
