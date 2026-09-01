"use client";

import { LEAD, LRU_MAX, WATCHDOG_MS } from "@/lib/hero";
import { lruPlan, nearestIndex } from "@/lib/scrub";

/**
 * The frame bank (reference §5e): the hero film decoded once, up front, into a
 * list of WebP stills, so scrubbing is a `drawImage` instead of a seek.
 *
 * `video.currentTime = t` on a long-GOP h264 file is a decode from the previous
 * keyframe every time; at scroll speed the element coalesces the requests and
 * the picture lurches. So this module pulls the whole MP4 down, hands it to
 * MP4Box for demuxing, feeds the samples through `VideoDecoder`, and stores
 * every frame as a WebP blob. Painting is then a nearest-timestamp lookup plus
 * a blit from a small pool of live `ImageBitmap`s.
 *
 * Everything here is best-effort. A browser without WebCodecs, a CDN that will
 * not talk to us, a codec the decoder refuses, a machine that is simply too
 * slow — every one of those ends in `revert()`, which hides the canvas and
 * leaves the `<video>` element's own seeking in charge. The hero works either
 * way; the bank only makes it smooth.
 */

/* -------------------------------------------------------------- MP4Box types */

/**
 * The slice of MP4Box 0.5.2's UMD global that this module actually calls.
 * MP4Box ships no types and is loaded as a `<script>` rather than a dependency
 * (phase plan, "Dependency rules"), so the surface is declared by hand and kept
 * as narrow as the pipeline needs — nothing untyped escapes this file.
 */
interface Mp4boxDataStream {
  readonly buffer: ArrayBuffer;
}

interface Mp4boxDataStreamConstructor {
  new (buffer: ArrayBuffer | undefined, byteOffset: number, endianness: boolean): Mp4boxDataStream;
  readonly BIG_ENDIAN: boolean;
}

/** A codec-configuration box (`avcC` and friends) that can write itself to a stream. */
interface Mp4boxBox {
  write(stream: Mp4boxDataStream): void;
}

interface Mp4boxSampleEntry {
  readonly avcC?: Mp4boxBox;
  readonly hvcC?: Mp4boxBox;
  readonly vpcC?: Mp4boxBox;
  readonly av1C?: Mp4boxBox;
}

interface Mp4boxTrak {
  readonly mdia: { readonly minf: { readonly stbl: { readonly stsd: { readonly entries: Mp4boxSampleEntry[] } } } };
}

interface Mp4boxVideoTrack {
  readonly id: number;
  readonly codec: string;
  readonly video: { readonly width: number; readonly height: number };
}

interface Mp4boxSample {
  readonly cts: number;
  readonly duration: number;
  readonly timescale: number;
  readonly is_sync: boolean;
  readonly data: Uint8Array;
}

interface Mp4boxFile {
  onReady: ((info: { readonly videoTracks: readonly Mp4boxVideoTrack[] }) => void) | null;
  onError: ((error: unknown) => void) | null;
  onSamples: ((id: number, user: unknown, samples: readonly Mp4boxSample[]) => void) | null;
  appendBuffer(buffer: ArrayBuffer): void;
  flush(): void;
  start(): void;
  getTrackById(id: number): Mp4boxTrak | undefined;
  setExtractionOptions(id: number, user: unknown, options: { nbSamples: number }): void;
}

/**
 * What `mp4box.all.min.js` actually leaves on `window`: the `MP4Box` object is
 * only `{ createFile }`, and `DataStream` — which the codec description has to
 * be written through — is a second, separate global of its own.
 */
interface Mp4boxNamespace {
  readonly createFile: () => Mp4boxFile;
  readonly DataStream: Mp4boxDataStreamConstructor;
}

declare global {
  interface Window {
    MP4Box?: { createFile(): Mp4boxFile };
    DataStream?: Mp4boxDataStreamConstructor;
  }
}

/* ------------------------------------------------------------- public shape */

export interface FrameBankOptions {
  /** Same-origin path the bytes are read from (the Next rewrite, plan Adaptation 7). */
  readonly fetchUrl: string;
  /** The CDN URL, tried once if the proxy answers badly. Cross-origin, so CORS may end the build here. */
  readonly fallbackUrl: string;
  /** The film's duration in seconds, from the `<video>` element. */
  readonly duration: number;
  /** The canvas the bank owns: it paints it, fades it in, and hides it again on revert. */
  readonly canvas: HTMLCanvasElement;
  /** Called once the bank can paint; the host should draw the current time immediately. */
  readonly onReady: () => void;
  /** Called once if the bank gives up; the host is back on native seeking. */
  readonly onRevert: () => void;
  /** Aborts the build (unmount). */
  readonly signal: AbortSignal;
}

export interface FrameBank {
  /** Paint the frame nearest `time` (seconds). A no-op until ready, and after a revert. */
  draw(time: number): void;
  /** Whether the bank — rather than the `<video>` element — owns the picture. */
  isReady(): boolean;
  /** Release every bitmap and stop the watchdog. Call after aborting the signal. */
  dispose(): void;
}

const MP4BOX_SRC = "https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js";

/** Fallback frame size when a decoded frame reports none (reference §5e). */
const FALLBACK_WIDTH = 1280;
const FALLBACK_HEIGHT = 720;

/** WebP quality for the stored stills — visually lossless here, ~5× smaller than PNG. */
const WEBP_QUALITY = 0.82;

/** Share of the film the bank must actually hold before it is allowed to take the canvas. */
const MIN_COVERAGE = 0.9;

/** One injection per document, shared by every bank built on the page. */
let mp4boxLoader: Promise<Mp4boxNamespace> | null = null;

/** Both globals, or nothing — the pipeline needs the pair. */
function readGlobals(): Mp4boxNamespace | null {
  const mp4box = window.MP4Box;
  const dataStream = window.DataStream;
  if (!mp4box || !dataStream) return null;
  return { createFile: () => mp4box.createFile(), DataStream: dataStream };
}

function loadMp4Box(): Promise<Mp4boxNamespace> {
  const existing = readGlobals();
  if (existing) return Promise.resolve(existing);
  mp4boxLoader ??= new Promise<Mp4boxNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = MP4BOX_SRC;
    script.async = true;
    script.addEventListener("load", () => {
      const namespace = readGlobals();
      if (namespace) resolve(namespace);
      else reject(new Error("MP4Box loaded but registered no usable global"));
    });
    script.addEventListener("error", () => reject(new Error("MP4Box script failed to load")));
    document.head.appendChild(script);
  });
  return mp4boxLoader;
}

/**
 * The decoder's `description`: the raw codec-configuration box, header removed.
 * `VideoDecoder` wants the box's payload (SPS/PPS for h264), and MP4Box can only
 * hand it over by serialising the box — hence the round trip through a
 * big-endian `DataStream` and the 8-byte slice past `size` + `type`.
 */
function codecDescription(mp4box: Mp4boxNamespace, file: Mp4boxFile, trackId: number): Uint8Array | undefined {
  const trak = file.getTrackById(trackId);
  for (const entry of trak?.mdia.minf.stbl.stsd.entries ?? []) {
    const box = entry.avcC ?? entry.hvcC ?? entry.vpcC ?? entry.av1C;
    if (!box) continue;
    const stream = new mp4box.DataStream(undefined, 0, mp4box.DataStream.BIG_ENDIAN);
    box.write(stream);
    return new Uint8Array(stream.buffer, 8);
  }
  return undefined;
}

/**
 * Start decoding the film into `options.canvas`. Returns immediately; the build
 * runs in the background and reports through `onReady` / `onRevert`.
 */
export function buildFrameBank(options: FrameBankOptions): FrameBank {
  const { canvas, signal } = options;

  const frames: { ts: number; blob: Blob }[] = [];
  let timestamps: number[] = [];
  const lru = new Map<number, ImageBitmap | null>();

  let context: CanvasRenderingContext2D | null = null;
  let scratch: HTMLCanvasElement | null = null;
  let scratchContext: CanvasRenderingContext2D | null = null;

  let ready = false;
  let reverted = false;
  let painted = false;
  let drawnIndex = -1;
  /** The most recent time the host asked for, so `onReady` can paint the right frame. */
  let wanted = 0;

  const watchdog = setTimeout(() => revert("watchdog"), WATCHDOG_MS);

  function releaseBitmaps(): void {
    for (const bitmap of lru.values()) bitmap?.close();
    lru.clear();
    drawnIndex = -1;
  }

  /**
   * Give up, once. The canvas goes back to transparent and the `<video>`
   * element's own seeking — which never stopped working — takes the picture
   * again. One line in the console, deliberately: this is a degradation, not an
   * error, and it must not read as a broken page.
   */
  function revert(reason: string): void {
    if (reverted) return;
    reverted = true;
    ready = false;
    clearTimeout(watchdog);
    releaseBitmaps();
    frames.length = 0;
    timestamps = [];
    canvas.style.opacity = "0";
    console.warn(`[hero] frame bank unavailable (${reason}); scrubbing the video element directly.`);
    options.onRevert();
  }

  /* ------------------------------------------------------------------ bytes */

  async function loadBytes(): Promise<ArrayBuffer> {
    try {
      const response = await fetch(options.fetchUrl, { signal });
      if (response.ok) return await response.arrayBuffer();
    } catch (error) {
      if (signal.aborted) throw error;
      // The proxy is unreachable rather than unhappy; the CDN is still worth a try.
    }
    // One retry against the origin. It is cross-origin, so it only works while
    // that host chooses to send `Access-Control-Allow-Origin` (today's CDN
    // does); when it stops, this throws and the ladder ends in `revert()`.
    const direct = await fetch(options.fallbackUrl, { signal });
    if (!direct.ok) throw new Error(`fallback responded ${direct.status}`);
    return await direct.arrayBuffer();
  }

  /* ---------------------------------------------------------------- storage */

  /**
   * One decoded frame → one WebP blob. Runs serialised (see the output chain),
   * so the single scratch canvas is never written by two frames at once.
   */
  async function store(frame: VideoFrame): Promise<void> {
    // Display size, NOT `codedWidth`/`codedHeight`. A 1080p h264 frame is coded
    // at 1920×1088 — macroblocks are 16 rows tall and 1080 is not a multiple of
    // 16 — while `drawImage` paints a VideoFrame at its *display* size. Sizing
    // the scratch canvas to the coded height therefore leaves the last 8 rows
    // unpainted, and every stored still carries a black band along its bottom
    // edge that the hero then stretches to ~7px on a 900px screen.
    const width = frame.displayWidth || FALLBACK_WIDTH;
    const height = frame.displayHeight || FALLBACK_HEIGHT;
    const ts = frame.timestamp;
    try {
      scratch ??= document.createElement("canvas");
      if (scratch.width !== width || scratch.height !== height) {
        scratch.width = width;
        scratch.height = height;
        scratchContext = null;
      }
      scratchContext ??= scratch.getContext("2d", { alpha: false });
      if (!scratchContext) throw new Error("no 2D canvas context for the frame store");
      scratchContext.drawImage(frame, 0, 0);
    } finally {
      frame.close();
    }
    const surface = scratch;
    const blob = await new Promise<Blob | null>((resolve) => {
      surface.toBlob(resolve, "image/webp", WEBP_QUALITY);
    });
    if (blob) frames.push({ ts, blob });
  }

  /* ---------------------------------------------------------------- decoding */

  /**
   * Feed every sample through one `VideoDecoder` pass, with backpressure: no
   * more than `LEAD` chunks may be in flight ahead of the outputs that have
   * come back, or a ten-second film queues a thousand frames at once and the
   * tab is killed for memory.
   */
  async function decodePass(config: VideoDecoderConfig, samples: readonly Mp4boxSample[]): Promise<void> {
    frames.length = 0;

    let outputs = 0;
    let waiter: { count: number; resolve: () => void } | null = null;
    const release = () => {
      if (waiter && outputs >= waiter.count) {
        waiter.resolve();
        waiter = null;
      }
    };
    const until = (count: number) =>
      outputs >= count
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiter = { count, resolve };
          });

    let chain: Promise<void> = Promise.resolve();
    let failure: Error | null = null;
    const fail = (error: unknown) => {
      failure ??= error instanceof Error ? error : new Error(String(error));
      outputs = Number.MAX_SAFE_INTEGER;
      release();
    };

    const decoder = new VideoDecoder({
      output: (frame) => {
        outputs++;
        chain = chain.then(() => store(frame)).catch(fail);
        release();
      },
      error: fail,
    });
    const onAbort = () => fail(new Error("aborted"));
    signal.addEventListener("abort", onAbort);

    try {
      decoder.configure(config);
      for (let index = 0; index < samples.length; index++) {
        if (failure) break;
        const sample = samples[index]!;
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.is_sync ? "key" : "delta",
            timestamp: (sample.cts * 1e6) / sample.timescale,
            duration: (sample.duration * 1e6) / sample.timescale,
            data: sample.data,
          }),
        );
        if (index >= LEAD) await until(index - LEAD);
      }
      if (failure) throw failure;
      await decoder.flush();
      await chain;
      if (failure) throw failure;
    } finally {
      signal.removeEventListener("abort", onAbort);
      if (decoder.state !== "closed") decoder.close();
      // Drain whatever the output chain still holds before the next pass (or
      // the caller) touches `frames`, and so that every straggling VideoFrame
      // is closed rather than left to the collector.
      await chain.catch(() => {});
    }
  }

  /* --------------------------------------------------------------- assembly */

  async function build(): Promise<void> {
    const [bytes, mp4box] = await Promise.all([loadBytes(), loadMp4Box()]);
    if (signal.aborted) return;

    // MP4Box reads the offset of the chunk it is given off the buffer itself.
    (bytes as ArrayBuffer & { fileStart: number }).fileStart = 0;

    const file = mp4box.createFile();
    const samples: Mp4boxSample[] = [];
    let track: Mp4boxVideoTrack | undefined;
    let description: Uint8Array | undefined;
    let demuxError: unknown;

    file.onError = (error) => {
      demuxError ??= error;
    };
    file.onSamples = (_id, _user, delivered) => {
      for (const sample of delivered) samples.push(sample);
    };
    file.onReady = (info) => {
      track = info.videoTracks[0];
      if (!track) return;
      description = codecDescription(mp4box, file, track.id);
      file.setExtractionOptions(track.id, null, { nbSamples: Number.POSITIVE_INFINITY });
      file.start();
    };

    file.appendBuffer(bytes);
    file.flush();

    if (signal.aborted) return;
    if (demuxError !== undefined) throw new Error(`MP4Box: ${String(demuxError)}`);
    if (!track) throw new Error("the file carries no video track");
    if (samples.length === 0) throw new Error("no samples were extracted");

    const config: VideoDecoderConfig = {
      codec: track.codec,
      codedWidth: track.video.width,
      codedHeight: track.video.height,
      description,
    };

    try {
      await decodePass(config, samples);
    } catch (hardwareError) {
      if (signal.aborted) return;
      // One retry down the ladder: some GPUs refuse this profile, and their
      // software decoder does not.
      console.info(`[hero] hardware decode failed (${String(hardwareError)}); retrying in software.`);
      await decodePass({ ...config, hardwareAcceleration: "prefer-software" }, samples);
    }

    if (signal.aborted) return;
    if (frames.length === 0) throw new Error("the decoder produced no frames");

    frames.sort((a, b) => a.ts - b.ts);
    timestamps = frames.map((frame) => frame.ts);

    // A bank that stops short of the film would freeze on its last still for
    // the rest of the pin, which looks like a bug rather than a fallback. A
    // truncated decode therefore reverts instead: the video element seeks the
    // whole file, always.
    const covered = (timestamps[timestamps.length - 1] ?? 0) / 1e6;
    if (covered < options.duration * MIN_COVERAGE) {
      throw new Error(`decoded only ${covered.toFixed(2)}s of ${options.duration.toFixed(2)}s`);
    }

    const first = nearestIndex(timestamps, wanted * 1e6);
    const entry = frames[first];
    if (entry) lru.set(first, await createImageBitmap(entry.blob));
    if (signal.aborted) return;

    clearTimeout(watchdog);
    ready = true;
    options.onReady();
    draw(wanted);
  }

  /* --------------------------------------------------------------- painting */

  async function warm(index: number): Promise<void> {
    const entry = frames[index];
    if (!entry) return;
    try {
      const bitmap = await createImageBitmap(entry.blob);
      // The entry may have been evicted, or the whole bank torn down, while the
      // bitmap was being made; in either case it is ours to close.
      if (!reverted && lru.get(index) === null) lru.set(index, bitmap);
      else bitmap.close();
    } catch {
      lru.delete(index);
    }
  }

  function draw(time: number): void {
    wanted = time;
    if (!ready || reverted) return;

    const index = nearestIndex(timestamps, time * 1e6);
    if (index < 0) return;

    const bitmap = lru.get(index);
    if (bitmap && index !== drawnIndex) {
      context ??= canvas.getContext("2d", { alpha: false });
      context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      drawnIndex = index;
      if (!painted) {
        painted = true;
        // The canvas carries `transition-opacity duration-200`, so the bank
        // dissolves into the video rather than cutting to it.
        canvas.style.opacity = "1";
      }
    }

    const plan = lruPlan(index, frames.length, [...lru.keys()], LRU_MAX);
    for (const candidate of plan.warm) {
      if (lru.has(candidate)) continue;
      lru.set(candidate, null);
      void warm(candidate);
    }
    for (const candidate of plan.evict) {
      lru.get(candidate)?.close();
      lru.delete(candidate);
      if (candidate === drawnIndex) drawnIndex = -1;
    }
  }

  void build().catch((error: unknown) => {
    if (signal.aborted) return;
    revert(String(error));
  });

  return {
    draw,
    isReady: () => ready && !reverted,
    dispose: () => {
      clearTimeout(watchdog);
      ready = false;
      releaseBitmaps();
      frames.length = 0;
      timestamps = [];
    },
  };
}
