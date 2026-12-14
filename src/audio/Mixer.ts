// WebAudio voices and the master chain: a fixed set of voice strips (gain, distance low pass, pan,
// reverb send) into a compressor and master gain. Only the buffer sources are created per sound.
// Loop strips play looping sounds (strip 0 the capture drums, strip 1 the battle bed), faded in and out.

import type { Noise } from './synth';

/** Most sounds playing at once. */
export const VOICES = 24;
/** Most layered sources in one voice (a merged volley). */
export const MAX_LAYERS = 8;
/** Reverb tail length in seconds. */
const REVERB_LEN = 2.2;
/** Loop strip: fade in time constant and fade out time (s), and the least level change worth a new ramp. */
const LOOP_FADE_IN = 0.25;
const LOOP_FADE_OUT = 0.9;
const LOOP_STEP = 0.04;
/** Share of the loop sent to the reverb. */
const LOOP_WET = 0.25;
/** Loop strips: the capture drums and the battle bed. */
export const LOOP_STRIPS = 2;
/** Master volume changes glide over about this long (s). */
const VOLUME_GLIDE = 0.05;

/** What to play. GameAudio fills one of these and reuses it. */
export interface PlayParams {
  /** Level per layer (0 to about 1.5). */
  level: number;
  /** Low pass cutoff in Hz. */
  cutoff: number;
  /** Stereo pan, -1 to 1. */
  pan: number;
  /** Reverb send level. */
  wet: number;
  /** Layered copies (1 to MAX_LAYERS), spread over `spread` seconds. */
  layers: number;
  spread: number;
  /** Playback rate and its random variation (+- fraction per layer). */
  rate: number;
  rateJitter: number;
  /** Voice stealing rank. */
  priority: number;
}

interface Voice {
  gain: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode;
  send: GainNode;
  sources: (AudioBufferSourceNode | null)[];
  start: number;
  end: number;
  priority: number;
}

/** One looping sound, faded in and out (and up and down with its level). */
class LoopStrip {
  private readonly gain: GainNode;
  private src: AudioBufferSourceNode | null = null;
  private buf: AudioBuffer | null = null;
  private level = 0;
  /**
   * A loop fading out, its buffer and the context time the fade ends. It keeps playing until then, so
   * a loop asked for again meanwhile fades back up in time instead of restarting; stop() ends it after.
   */
  private fading: AudioBufferSourceNode | null = null;
  private fadingBuf: AudioBuffer | null = null;
  private fadeEnd = 0;

  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
    reverb: AudioNode,
  ) {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    const send = ctx.createGain();
    send.gain.value = LOOP_WET;
    gain.connect(send);
    send.connect(reverb);
    this.gain = gain;
  }

  get playing(): boolean {
    return this.src !== null;
  }

  /** Play `buf` looped at `level` (fading to it), starting it when it is not playing. */
  play(buf: AudioBuffer, level: number): void {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const g = this.gain.gain;
    if (this.src === null && this.fading !== null && this.fadingBuf === buf && now < this.fadeEnd) {
      // Still fading out: take it back and fade up from where it is, keeping the beat.
      this.src = this.fading;
      this.buf = buf;
      this.fading = null;
      this.fadingBuf = null;
      this.level = -1;
    } else if (this.src === null || this.buf !== buf) {
      let at = now + 0.005;
      if (this.src !== null || this.fading !== null) {
        // Duck the old loop for a few milliseconds so the cut does not click.
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(0, now + 0.01);
        this.src?.stop(now + 0.012);
        this.fading?.stop(now + 0.012);
        this.fading = null;
        this.fadingBuf = null;
        at = now + 0.014;
      } else {
        g.cancelScheduledValues(now);
        g.setValueAtTime(0, now);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.gain);
      src.start(at);
      this.src = src;
      this.buf = buf;
      g.setTargetAtTime(level, at, LOOP_FADE_IN);
      this.level = level;
      return;
    }
    if (Math.abs(level - this.level) < LOOP_STEP) return;
    this.level = level;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(level, now, LOOP_FADE_IN);
  }

  /** Fade out; once the fade is over (a later call), stop. Cheap to call every frame. */
  stop(): void {
    const now = this.ctx.currentTime;
    const src = this.src;
    if (src === null) {
      if (this.fading !== null && now >= this.fadeEnd) {
        this.fading.stop();
        this.fading = null;
        this.fadingBuf = null;
      }
      return;
    }
    const g = this.gain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + LOOP_FADE_OUT);
    // A loop already fading (rare: the buffer changed) goes now.
    this.fading?.stop();
    this.fading = src;
    this.fadingBuf = this.buf;
    this.fadeEnd = now + LOOP_FADE_OUT + 0.05;
    this.src = null;
    this.buf = null;
    this.level = 0;
  }
}

export class Mixer {
  readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly voices: Voice[] = [];
  private volume: number;
  private muted = false;
  private readonly strips: LoopStrip[] = [];

  constructor(
    ctx: AudioContext,
    volume: number,
    private readonly noise: Noise,
  ) {
    this.ctx = ctx;
    this.volume = volume;

    const master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    this.master = master;

    // A compressor keeps a big battle from clipping.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    comp.connect(master);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse();
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet);
    wet.connect(comp);

    for (let i = 0; i < LOOP_STRIPS; i++) this.strips.push(new LoopStrip(ctx, comp, reverb));

    for (let i = 0; i < VOICES; i++) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.5;
      filter.frequency.value = 20000;
      const pan = ctx.createStereoPanner();
      const send = ctx.createGain();
      send.gain.value = 0;
      gain.connect(filter);
      filter.connect(pan);
      pan.connect(comp);
      filter.connect(send);
      send.connect(reverb);
      this.voices.push({ gain, filter, pan, send, sources: new Array<AudioBufferSourceNode | null>(MAX_LAYERS).fill(null), start: 0, end: 0, priority: 0 });
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(muted ? 0 : this.volume, now, 0.03);
  }

  /** Master volume (0 to 1 and a little over): glides there unless muted. Cheap to call every frame. */
  setVolume(volume: number): void {
    if (Math.abs(volume - this.volume) < 1e-4) return;
    this.volume = volume;
    if (this.muted) return;
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(volume, now, VOLUME_GLIDE);
  }

  /** True while loop strip `strip` plays. */
  looping(strip = 0): boolean {
    return this.strips[strip]?.playing ?? false;
  }

  /** Play `buf` looped on loop strip `strip` at `level` (fading to it), starting it when it is not playing. */
  loop(buf: AudioBuffer, level: number, strip = 0): void {
    this.strips[strip]?.play(buf, level);
  }

  /** Fade loop strip `strip` out; once the fade is over (a later call), stop it. Cheap to call every frame. */
  stopLoop(strip = 0): void {
    this.strips[strip]?.stop();
  }

  /** Voices still sounding. */
  get busy(): number {
    const now = this.ctx.currentTime;
    let n = 0;
    for (let i = 0; i < this.voices.length; i++) if (this.voices[i]!.end > now) n++;
    return n;
  }

  /**
   * Play one of `variants` (picked at random per layer) with `p`. Takes a free voice, or steals the
   * quietest-ranked one when `p` outranks it. Returns false when the sound was dropped.
   */
  play(variants: readonly AudioBuffer[], p: PlayParams): boolean {
    if (variants.length === 0 || this.muted) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    let voice: Voice | null = null;
    let steal = false;
    let lowest = Infinity;
    let lowVoice: Voice | null = null;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i]!;
      if (v.end <= now) {
        voice = v;
        break;
      }
      // Rank fades as the voice plays out.
      const left = (v.end - now) / Math.max(1e-3, v.end - v.start);
      const rank = v.priority * left;
      if (rank < lowest) {
        lowest = rank;
        lowVoice = v;
      }
    }
    if (voice === null) {
      if (lowVoice === null || p.priority <= lowest) return false;
      voice = lowVoice;
      steal = true;
    }

    const g = voice.gain.gain;
    g.cancelScheduledValues(now);
    let t0 = now + 0.002;
    if (steal) {
      // Duck the old sound for a few milliseconds so the cut does not click.
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.01);
      for (let k = 0; k < MAX_LAYERS; k++) voice.sources[k]?.stop(now + 0.012);
      t0 = now + 0.014;
      g.setValueAtTime(p.level, t0);
    } else {
      g.setValueAtTime(p.level, now);
    }
    voice.filter.frequency.cancelScheduledValues(now);
    voice.filter.frequency.setValueAtTime(p.cutoff, now);
    voice.pan.pan.cancelScheduledValues(now);
    voice.pan.pan.setValueAtTime(p.pan, now);
    voice.send.gain.cancelScheduledValues(now);
    voice.send.gain.setValueAtTime(p.wet, now);

    const layers = Math.max(1, Math.min(MAX_LAYERS, p.layers));
    let end = t0;
    for (let k = 0; k < MAX_LAYERS; k++) {
      if (k >= layers) {
        voice.sources[k] = null;
        continue;
      }
      const buf = variants[Math.floor(this.noise.unit() * variants.length)]!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const rate = p.rate * (1 + p.rateJitter * this.noise.white());
      src.playbackRate.value = rate;
      src.connect(voice.gain);
      const at = t0 + (k === 0 ? 0 : p.spread * this.noise.unit());
      src.start(at);
      voice.sources[k] = src;
      end = Math.max(end, at + buf.duration / rate);
    }
    voice.start = now;
    voice.end = end;
    voice.priority = p.priority;
    return true;
  }

  /** A generated outdoor reverb: early reflections, then a darkening noise tail. */
  private impulse(): AudioBuffer {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const n = Math.round(REVERB_LEN * sr);
    const ir = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      const pre = Math.round(0.012 * sr);
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr;
        // The tail loses its highs as it dies (air and ground soak them up).
        const k = 0.6 * Math.exp(-t / 0.5) + 0.05;
        lp += (this.noise.white() - lp) * k;
        data[i] = lp * Math.exp(-t / 0.55);
      }
      // A few early reflections off the ground and nearby slopes.
      for (let r = 0; r < 6; r++) {
        const at = pre + Math.round(this.noise.range(0.005, 0.09) * sr);
        if (at < n) data[at] = data[at]! + this.noise.white() * 0.6 * (1 - r / 8);
      }
    }
    return ir;
  }
}
