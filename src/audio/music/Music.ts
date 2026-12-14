// Synthesised music (docs/TECH.md section 28.3): calm, tension and battle layers by art era and the
// viewer's nation, chosen from the world and cross faded over a few seconds; victory and defeat cues.
// The loops render a few ms per frame (render.ts), then play in step on their own AudioContext,
// started on the first click or key press. Quiet under the effects, with its own volume (settings).
// Play-test round 5: recorded tracks (tracks.ts) play instead of the loops once they are decoded; the
// synthesised loops stay as the fallback, and the victory and defeat cues are still synthesised.

import type { NationId } from '../../data/nations';
import { musicLevel } from '../../settings/settings';
import { allied } from '../../sim/cities/sides';
import type { World } from '../../sim/World';
import { composeCue, composeLayer, scoreSeed } from './compose';
import { RenderJob } from './render';
import { readSituation } from './situation';
import { TrackDeck, trackFor, type TrackMode } from './tracks';
import { LAYERS, LayerPicker, loopSeconds, musicEra, type MusicCue, type MusicLayer, type Situation } from './theory';
import { MUSIC_RATE } from './voices';

/** Render time per frame (ms). */
export const RENDER_MS = 2.5;
/** Seconds between looks at the world. */
const SITUATION_PERIOD = 0.5;
/** Cross fade time constants (s): layers settle in about 3 to 4 s, eras a little slower. */
const LAYER_TAU = 1.0;
const ERA_TAU = 1.4;
/** Overall level under the effects. */
const MUSIC_GAIN = 0.42;
/** Reverb send and length (s). */
const REVERB_WET = 0.26;
const REVERB_SECONDS = 2.4;
/** An old era's loops keep playing this long while they fade out (s). */
const ERA_STOP_AFTER = 8;

const nowMs: () => number = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();

interface LoopSet {
  era: number;
  jobs: Map<MusicLayer, RenderJob>;
  buffers: Map<MusicLayer, AudioBuffer>;
  sources: Map<MusicLayer, AudioBufferSourceNode>;
  gains: Map<MusicLayer, GainNode>;
  /** Target gain last set per layer (so ramps are only scheduled on change). */
  targets: Map<MusicLayer, number>;
  out: GainNode | null;
  /** Context time the loops started (layers that start later join in step), or -1. */
  startedAt: number;
}

const CUES: readonly MusicCue[] = ['victory', 'defeat'];

interface CueState {
  job: RenderJob;
  buffer: AudioBuffer | null;
}

export class Music {
  private readonly world: World;
  private readonly viewer: number;
  private readonly nation: NationId;
  private readonly picker = new LayerPicker();
  private readonly situation: Situation = { battle: false, tension: false };
  private ctx: AudioContext | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private sets: LoopSet[] = [];
  private current: LoopSet;
  private readonly cues = new Map<MusicCue, CueState>();
  private clock = 0;
  private lookAcc = SITUATION_PERIOD;
  private level = -1;
  /** The cue that played (once per match), and the clock time its duck ends. */
  private cuePlayed: MusicCue | null = null;
  private duckUntil = -1;
  private disposed = false;
  private readonly onGesture = (): void => this.unlock();
  /** Recorded tracks, or null for the synthesised loops only. */
  private readonly tracks: TrackDeck | null;

  /** `mode`: the menu theme or the match's themes; `tracks` false keeps the synthesised loops only. */
  constructor(world: World, viewer: number, private readonly mode: TrackMode = 'game', tracks = true) {
    this.world = world;
    this.viewer = viewer;
    this.tracks = tracks ? new TrackDeck(mode) : null;
    const info = world.players.find((p) => p.id === viewer);
    this.nation = info?.nation ?? 'japan';
    this.current = this.makeSet(this.era());
    for (const cue of CUES) {
      const score = composeCue(this.nation, this.current.era, cue);
      this.cues.set(cue, { job: new RenderJob(score, this.nation, scoreSeed(this.nation, this.current.era, cue === 'victory' ? 10 : 11)), buffer: null });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGesture, true);
      window.addEventListener('keydown', this.onGesture, true);
    }
    // A page that was already clicked (the menu's Start button) may start audio at once.
    const ua = typeof navigator !== 'undefined' ? (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation : undefined;
    if (ua?.hasBeenActive === true) this.unlock();
  }

  /** The layer playing now (or about to). */
  get layer(): MusicLayer {
    return this.picker.layer;
  }

  /** True when every loop of the current era is rendered. */
  get ready(): boolean {
    for (const j of this.current.jobs.values()) if (!j.done) return false;
    return true;
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.clock += dt > 0 ? dt : 0;
    this.render();
    this.lookAcc += dt;
    if (this.lookAcc >= SITUATION_PERIOD) {
      this.lookAcc = 0;
      this.look();
    }
    const ctx = this.ctx;
    if (ctx === null || ctx.state !== 'running') return;
    this.syncLevel();
    if (this.useTracks()) {
      const tracks = this.tracks!;
      tracks.load(ctx, this.master!);
      if (tracks.ready) {
        for (const set of this.sets) if (set.startedAt >= 0) this.stopSet(set, 0);
        this.sets = this.sets.filter((s) => s.startedAt < 0);
        tracks.sync(ctx, trackFor(this.mode, this.picker.layer === 'battle'), this.clock < this.duckUntil);
        return;
      }
    }
    for (let i = 0; i < this.sets.length; i++) this.startReady(this.sets[i]!);
    this.syncGains();
  }

  /** True while the recorded tracks are wanted and have not failed. */
  private useTracks(): boolean {
    return this.tracks !== null && !this.tracks.failed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture, true);
      window.removeEventListener('keydown', this.onGesture, true);
    }
    for (const set of this.sets) this.stopSet(set, 0);
    this.sets = [];
    this.cues.clear();
    this.tracks?.dispose();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx !== null) void ctx.close().catch(() => undefined);
  }

  // ---- World ----

  private era(): number {
    return musicEra(this.world.playerStates[this.viewer]?.age ?? 1);
  }

  private look(): void {
    const era = this.era();
    if (era !== this.current.era) this.switchEra(era);
    readSituation(this.world, this.viewer, this.situation);
    this.picker.update(this.clock, this.situation);
    const cue = this.outcomeCue();
    if (cue !== null && this.cuePlayed === null) this.playCue(cue);
  }

  /** Victory or defeat for the viewer, or null while their match goes on. */
  private outcomeCue(): MusicCue | null {
    const out = this.world.outcome;
    if (out !== null) return allied(this.world, this.viewer, out.winner) ? 'victory' : 'defeat';
    return this.world.playerStates[this.viewer]?.defeated === true ? 'defeat' : null;
  }

  // ---- Rendering ----

  private makeSet(era: number): LoopSet {
    const jobs = new Map<MusicLayer, RenderJob>();
    LAYERS.forEach((layer, i) => jobs.set(layer, new RenderJob(composeLayer(this.nation, era, layer), this.nation, scoreSeed(this.nation, era, i))));
    const set: LoopSet = { era, jobs, buffers: new Map(), sources: new Map(), gains: new Map(), targets: new Map(), out: null, startedAt: -1 };
    this.sets.push(set);
    return set;
  }

  /** The new era renders while the old one plays on; it fades over once its calm loop starts (fadeInSet). */
  private switchEra(era: number): void {
    this.current = this.sets.find((s) => s.era === era) ?? this.makeSet(era);
    // A set that never started (its era passed while it rendered) is dropped.
    this.sets = this.sets.filter((s) => s.startedAt >= 0 || s === this.current);
  }

  /** Spend up to RENDER_MS on the jobs: the current era first (calm, tension, battle), then the cues. */
  private render(): void {
    const deadline = nowMs() + RENDER_MS;
    // The recorded tracks need no loops (they render again only if the tracks fail to load).
    for (let i = 0; i < LAYERS.length && !this.useTracks(); i++) {
      const job = this.current.jobs.get(LAYERS[i]!);
      if (job === undefined || job.done) continue;
      if (!job.run(deadline, nowMs)) return;
    }
    for (let i = 0; i < CUES.length; i++) {
      const c = this.cues.get(CUES[i]!);
      if (c === undefined || c.job.done) continue;
      if (!c.job.run(deadline, nowMs)) return;
    }
  }

  // ---- Audio ----

  /** Create or resume the context (a user gesture lets it start). */
  private unlock(): void {
    if (this.disposed || this.failed) return;
    if (this.ctx === null) {
      if (typeof AudioContext === 'undefined') {
        this.failed = true;
        return;
      }
      try {
        this.ctx = new AudioContext({ latencyHint: 'playback' });
      } catch {
        this.failed = true;
        return;
      }
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    const bus = ctx.createGain();
    bus.connect(master);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = REVERB_WET;
    bus.connect(reverb);
    reverb.connect(wet);
    wet.connect(master);
    this.master = master;
    this.bus = bus;
    this.level = -1;
  }

  /** A soft stereo hall: decaying noise, a little darker at the tail. */
  private impulse(ctx: AudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const n = Math.round(REVERB_SECONDS * rate);
    const buf = ctx.createBuffer(2, n, rate);
    let seed = 0x2545f491;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const x = ((seed >>> 0) / 4294967296) * 2 - 1;
        const t = i / n;
        lp += (x - lp) * (0.9 - 0.6 * t);
        d[i] = lp * Math.pow(1 - t, 2.2) * 0.5;
      }
    }
    return buf;
  }

  private syncLevel(): void {
    const level = musicLevel() * MUSIC_GAIN;
    if (level === this.level || this.master === null || this.ctx === null) return;
    this.level = level;
    const g = this.master.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(level, this.ctx.currentTime, 0.15);
  }

  /** Buffers for finished jobs, and loops started in step with their set. */
  private startReady(set: LoopSet): void {
    const ctx = this.ctx!;
    if (set.out === null) {
      set.out = ctx.createGain();
      set.out.gain.value = 0;
      set.out.connect(this.bus!);
    }
    for (let i = 0; i < LAYERS.length; i++) {
      const layer = LAYERS[i]!;
      if (set.sources.has(layer)) continue;
      let buf = set.buffers.get(layer);
      if (buf === undefined) {
        const job = set.jobs.get(layer);
        if (job === undefined || !job.done) continue;
        buf = toBuffer(ctx, job.out);
        set.buffers.set(layer, buf);
        set.jobs.delete(layer);
      }
      // Calm starts the set; tension and battle join at the same point of the loop.
      if (set.startedAt < 0 && layer !== 'calm') continue;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(set.out);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      const when = ctx.currentTime + 0.05;
      if (set.startedAt < 0) {
        set.startedAt = when;
        src.start(when);
        this.fadeInSet(set);
      } else {
        // The buffer's own length (whole samples) is the period the calm loop really repeats at.
        const period = buf.duration > 0 ? buf.duration : loopSeconds(set.era);
        const offset = (((when - set.startedAt) % period) + period) % period;
        src.start(when, offset);
      }
      set.sources.set(layer, src);
      set.gains.set(layer, gain);
      set.targets.set(layer, 0);
    }
  }

  /** A set's first loop started: it fades in and every other set fades out. */
  private fadeInSet(set: LoopSet): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    set.out!.gain.setTargetAtTime(1, now, this.sets.length > 1 ? ERA_TAU : 0.3);
    // Older eras that play fade out and go; a newer one still rendering stays.
    for (const other of this.sets) if (other !== set && other.startedAt >= 0) this.stopSet(other, ERA_STOP_AFTER);
    this.sets = this.sets.filter((s) => s === set || (s.startedAt < 0 && s === this.current));
  }

  /** Fade a set out and stop its loops after `after` seconds (0: at once). */
  private stopSet(set: LoopSet, after: number): void {
    const ctx = this.ctx;
    if (ctx === null) return;
    const now = ctx.currentTime;
    if (set.out !== null) {
      set.out.gain.cancelScheduledValues(now);
      set.out.gain.setTargetAtTime(0, now, after > 0 ? ERA_TAU : 0.05);
    }
    for (const src of set.sources.values()) {
      try {
        src.stop(now + after);
      } catch {
        // Already stopped.
      }
    }
  }

  /** Each layer of the playing set toward 1 (the chosen one) or 0; all down while a cue plays. */
  private syncGains(): void {
    const ctx = this.ctx!;
    // The set that plays: the only started one (fadeInSet keeps one).
    let set: LoopSet | null = null;
    for (let i = 0; i < this.sets.length; i++) if (this.sets[i]!.startedAt >= 0) set = this.sets[i]!;
    if (set === null) return;
    const ducked = this.clock < this.duckUntil;
    let want = this.picker.layer;
    // A layer still rendering falls back to the nearest one that plays.
    if (!set.gains.has(want)) want = want === 'battle' && set.gains.has('tension') ? 'tension' : 'calm';
    for (let i = 0; i < LAYERS.length; i++) {
      const layer = LAYERS[i]!;
      const gain = set.gains.get(layer);
      if (gain === undefined) continue;
      const target = !ducked && layer === want ? 1 : 0;
      if (set.targets.get(layer) === target) continue;
      set.targets.set(layer, target);
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setTargetAtTime(target, ctx.currentTime, ducked ? 0.5 : LAYER_TAU);
    }
  }

  /** Victory or defeat: the layers duck and the cue plays once. */
  private playCue(cue: MusicCue): void {
    this.cuePlayed = cue;
    const c = this.cues.get(cue);
    const ctx = this.ctx;
    if (c === undefined || ctx === null || ctx.state !== 'running' || this.bus === null) return;
    if (!c.job.done) c.job.run(Infinity);
    c.buffer ??= toBuffer(ctx, c.job.out);
    const src = ctx.createBufferSource();
    src.buffer = c.buffer;
    src.connect(this.bus);
    src.start(ctx.currentTime + 0.4);
    this.duckUntil = this.clock + c.buffer.duration + 0.6;
  }
}

/** A mono AudioBuffer holding `data` at the music rate. */
function toBuffer(ctx: AudioContext, data: Float32Array): AudioBuffer {
  const buf = ctx.createBuffer(1, data.length, MUSIC_RATE);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return buf;
}
