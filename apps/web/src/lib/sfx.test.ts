import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createSfx,
  envelopeFor,
  SFX_ATTACK_SECONDS,
  SFX_LOOKAHEAD_SECONDS,
  SFX_MASTER_GAIN,
  SFX_NAMES,
  SFX_STORAGE_KEY,
  SFX_TONES,
  type SfxName,
} from "./sfx.ts";

/**
 * The stub records the two halves of a scheduled note separately - each node
 * writes only into its OWN record - so the assertions cannot silently depend
 * on the order in which scheduleTone creates the gain and the oscillator.
 */
interface StubGain {
  gainPoints: { value: number; when: number }[];
}

interface StubOscillator {
  wave: string;
  freq: number;
  detune: number;
  startAt: number;
  stopAt: number;
}

interface StubContext {
  currentTime: number;
  state: string;
  gains: StubGain[];
  oscillators: StubOscillator[];
  resumed: number;
  closed: number;
}

/** `driftPerRead` advances the clock on every `currentTime` read, so a per-note read is visible as drift. */
function stubContext(state = "running", driftPerRead = 0): { ctx: StubContext; audio: AudioContext } {
  const ctx: StubContext = { currentTime: 10, state, gains: [], oscillators: [], resumed: 0, closed: 0 };
  const audio = {
    get currentTime() {
      const now = ctx.currentTime;
      ctx.currentTime += driftPerRead;
      return now;
    },
    get state() {
      return ctx.state;
    },
    destination: {},
    resume() {
      ctx.resumed++;
      return Promise.resolve();
    },
    close() {
      ctx.closed++;
      return Promise.resolve();
    },
    createGain() {
      const record: StubGain = { gainPoints: [] };
      ctx.gains.push(record);
      const point = (value: number, when: number) => record.gainPoints.push({ value, when });
      return {
        gain: { setValueAtTime: point, exponentialRampToValueAtTime: point },
        connect() {},
        disconnect() {},
      };
    },
    createOscillator() {
      const record: StubOscillator = { wave: "", freq: 0, detune: 0, startAt: 0, stopAt: 0 };
      ctx.oscillators.push(record);
      return {
        set type(value: string) {
          record.wave = value;
        },
        frequency: {
          setValueAtTime(value: number) {
            record.freq = value;
          },
        },
        detune: {
          setValueAtTime(value: number) {
            record.detune = value;
          },
        },
        connect() {},
        start(when: number) {
          record.startAt = when;
        },
        stop(when: number) {
          record.stopAt = when;
        },
      };
    },
  };
  return { ctx, audio: audio as unknown as AudioContext };
}

/** One scheduled note = the i-th oscillator with the i-th gain envelope. */
function notes(ctx: StubContext): readonly (StubOscillator & { gainPoints: StubGain["gainPoints"] })[] {
  assert.equal(ctx.oscillators.length, ctx.gains.length, "every note is exactly one oscillator and one gain node");
  return ctx.oscillators.map((oscillator, i) => ({ ...oscillator, gainPoints: ctx.gains[i]!.gainPoints }));
}

function memoryStorage(initial?: string) {
  const store = new Map<string, string>();
  if (initial !== undefined) store.set(SFX_STORAGE_KEY, initial);
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

const throwingStorage = {
  getItem(): string | null {
    throw new Error("storage disabled");
  },
  setItem(): void {
    throw new Error("storage disabled");
  },
};

test("SFX_TONES defines a playable note table for every sound", () => {
  assert.deepEqual([...SFX_NAMES], ["call", "daub", "letter", "clash", "win", "lose"]);

  for (const name of SFX_NAMES) {
    const tones = SFX_TONES[name];
    assert.ok(tones.length > 0, `${name} has no tones`);
    for (const tone of tones) {
      assert.ok(tone.freq >= 20 && tone.freq <= 20000, `${name}: ${tone.freq}Hz is out of the audible range`);
      assert.ok(tone.at >= 0, `${name}: negative offset`);
      assert.ok(tone.duration > SFX_ATTACK_SECONDS, `${name}: a tone must outlast its attack`);
      assert.ok(tone.peak > 0 && tone.peak <= 1, `${name}: peak must be a 0-1 multiplier of the master gain`);
    }
    // Readability rule (plan's design system): a sound effect must not outlast
    // the moment it comments on.
    const end = Math.max(...tones.map((tone) => tone.at + tone.duration));
    assert.ok(end <= 1.2, `${name} runs ${end}s, too long for in-match feedback`);
  }
});

test("SFX_MASTER_GAIN stays quiet: this plays dozens of times per match", () => {
  // The plan's design system says "volume master ~ 0.15"; the ceiling is here
  // so nobody can raise the whole palette without the suite noticing.
  assert.ok(SFX_MASTER_GAIN > 0 && SFX_MASTER_GAIN <= 0.2, `master gain ${SFX_MASTER_GAIN} is too loud`);
});

test("SFX_TONES: win is a four-note ascending arpeggio, clash is a detuned pair", () => {
  const winFrequencies = SFX_TONES.win.map((tone) => tone.freq);
  assert.equal(winFrequencies.length, 4);
  for (let i = 1; i < winFrequencies.length; i++) assert.ok(winFrequencies[i]! > winFrequencies[i - 1]!);

  assert.equal(SFX_TONES.clash.length, 2);
  assert.notEqual(SFX_TONES.clash[0]!.detune ?? 0, SFX_TONES.clash[1]!.detune ?? 0);
});

test("envelopeFor: attack from the tone's offset, decay to its end, peak scaled by the master gain", () => {
  const tone = { wave: "sine" as const, freq: 440, at: 0.25, duration: 0.5, peak: 0.5 };
  const envelope = envelopeFor(tone, 10);

  assert.equal(envelope.startAt, 10.25);
  assert.equal(envelope.peakAt, 10.25 + SFX_ATTACK_SECONDS);
  assert.equal(envelope.endAt, 10.75);
  assert.equal(envelope.peakGain, 0.5 * SFX_MASTER_GAIN);
});

test("createSfx: sound is on by default, and when storage is unavailable", () => {
  assert.equal(createSfx({ storage: memoryStorage() }).muted(), false);
  assert.equal(createSfx({ storage: throwingStorage }).muted(), false);
  assert.equal(createSfx({ storage: null }).muted(), false);
});

test("createSfx: the stored preference is honoured and written back", () => {
  assert.equal(createSfx({ storage: memoryStorage("off") }).muted(), true);
  assert.equal(createSfx({ storage: memoryStorage("on") }).muted(), false);

  const storage = memoryStorage();
  const sfx = createSfx({ storage });
  sfx.setMuted(true);
  assert.equal(sfx.muted(), true);
  assert.equal(storage.store.get(SFX_STORAGE_KEY), "off");
  sfx.setMuted(false);
  assert.equal(storage.store.get(SFX_STORAGE_KEY), "on");
});

test("createSfx: a storage that throws on write never breaks the toggle", () => {
  const sfx = createSfx({ storage: throwingStorage });
  assert.doesNotThrow(() => sfx.setMuted(true));
  assert.equal(sfx.muted(), true);
});

test("createSfx: play() before the first user gesture creates no AudioContext and stays silent", () => {
  let created = 0;
  const sfx = createSfx({
    storage: null,
    hasUserGesture: () => false,
    createContext: () => {
      created++;
      return stubContext().audio;
    },
  });

  assert.doesNotThrow(() => sfx.play("call"));
  assert.equal(created, 0);
});

test("createSfx: play() schedules one note per tone, once the context exists", () => {
  const { ctx, audio } = stubContext();
  let created = 0;
  const sfx = createSfx({
    storage: null,
    hasUserGesture: () => true,
    createContext: () => {
      created++;
      return audio;
    },
  });

  sfx.play("letter");
  sfx.play("letter");

  assert.equal(created, 1, "the AudioContext is created once and reused");
  const scheduled = notes(ctx);
  assert.equal(scheduled.length, SFX_TONES.letter.length * 2);

  const tone = SFX_TONES.letter[0]!;
  const envelope = envelopeFor(tone, ctx.currentTime + SFX_LOOKAHEAD_SECONDS);
  const first = scheduled[0]!;
  assert.equal(first.wave, tone.wave);
  assert.equal(first.freq, tone.freq);
  assert.equal(first.startAt, envelope.startAt);
  assert.equal(first.stopAt, envelope.endAt);
  assert.deepEqual(
    first.gainPoints.map((point) => point.when),
    [envelope.startAt, envelope.peakAt, envelope.endAt],
  );
  assert.equal(first.gainPoints[1]!.value, envelope.peakGain);
});

test("createSfx: every note of one sound is anchored to a single clock read", () => {
  // The clock advances a full second on every read: if scheduleTone read
  // `currentTime` per tone, the arpeggio would smear across four seconds.
  const { ctx, audio } = stubContext("running", 1);
  const base = ctx.currentTime;
  const sfx = createSfx({ storage: null, hasUserGesture: () => true, createContext: () => audio });

  sfx.play("win");

  assert.deepEqual(
    notes(ctx).map((note) => note.startAt),
    SFX_TONES.win.map((tone) => base + SFX_LOOKAHEAD_SECONDS + tone.at),
  );
});

test("createSfx: a note never starts exactly at currentTime (the attack would click)", () => {
  const { ctx, audio } = stubContext();
  const base = ctx.currentTime;
  const sfx = createSfx({ storage: null, hasUserGesture: () => true, createContext: () => audio });

  sfx.play("call");

  assert.ok(SFX_LOOKAHEAD_SECONDS > 0 && SFX_LOOKAHEAD_SECONDS <= 0.005);
  assert.equal(notes(ctx)[0]!.startAt, base + SFX_LOOKAHEAD_SECONDS);
});

test("createSfx: a suspended context is resumed on first use", () => {
  const { ctx, audio } = stubContext("suspended");
  const sfx = createSfx({ storage: null, hasUserGesture: () => true, createContext: () => audio });

  sfx.play("call");

  assert.equal(ctx.resumed, 1);
});

test("createSfx: muting stops the schedule and unmuting starts it again", () => {
  const { ctx, audio } = stubContext();
  const sfx = createSfx({ storage: null, hasUserGesture: () => true, createContext: () => audio });

  sfx.setMuted(true);
  sfx.play("win");
  assert.equal(notes(ctx).length, 0);

  sfx.setMuted(false);
  sfx.play("win");
  assert.equal(notes(ctx).length, SFX_TONES.win.length);
});

test("createSfx: an unusable Web Audio implementation never throws at the call site", () => {
  const sfx = createSfx({
    storage: null,
    hasUserGesture: () => true,
    createContext: () => {
      throw new Error("AudioContext is not defined");
    },
  });

  for (const name of SFX_NAMES) assert.doesNotThrow(() => sfx.play(name as SfxName));
});

test("createSfx: dispose() closes the context and is safe when nothing was created", () => {
  const { ctx, audio } = stubContext();
  const sfx = createSfx({ storage: null, hasUserGesture: () => true, createContext: () => audio });

  sfx.play("daub");
  sfx.dispose();
  assert.equal(ctx.closed, 1);

  assert.doesNotThrow(() => createSfx({ storage: null }).dispose());
});

test("createSfx: play() after dispose() opens a fresh context instead of throwing", () => {
  // dispose() is a release, not a kill switch: a remounted hook keeps working.
  let created = 0;
  const sfx = createSfx({
    storage: null,
    hasUserGesture: () => true,
    createContext: () => {
      created++;
      return stubContext().audio;
    },
  });

  sfx.play("call");
  sfx.dispose();
  assert.doesNotThrow(() => sfx.play("call"));
  assert.equal(created, 2);
});
