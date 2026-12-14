// Synthesised music (docs/TECH.md section 28.3): nation scales, the layer choice and its holds, the
// loops (in step, deterministic, levelled) and the situation read from the world.

import { describe, expect, it } from 'vitest';
import { composeCue, composeLayer, LAYER_RMS } from '../src/audio/music/compose';
import { Music } from '../src/audio/music/Music';
import { RenderJob, softLimit } from '../src/audio/music/render';
import { readSituation } from '../src/audio/music/situation';
import { TRACKS_OF, trackFor } from '../src/audio/music/tracks';
import {
  BATTLE_HOLD,
  LAYERS,
  LayerPicker,
  loopSeconds,
  musicEra,
  PROGRESSION,
  scaleFor,
  stepMidi,
  TENSION_HOLD,
  type Situation,
} from '../src/audio/music/theory';
import { MUSIC_RATE } from '../src/audio/music/voices';
import type { NationId } from '../src/data/nations';
import { setupSkirmish } from '../src/game/skirmish';
import { SIM_DT, World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];

/** Semitone gaps between neighbouring scale notes (and back to the octave). */
function gaps(scale: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < scale.length; i++) out.push((scale[i + 1] ?? 12) - scale[i]!);
  return out;
}

describe('scales', () => {
  it('Japan plays pentatonic scales', () => {
    for (let era = 1; era <= 3; era++) {
      const s = scaleFor('japan', era);
      expect(s).toHaveLength(5);
      expect(s[0]).toBe(0);
      expect(s).toContain(7);
    }
    // The In (miyako-bushi) scale of the samurai era has the minor second.
    expect(scaleFor('japan', 2)).toEqual([0, 1, 5, 7, 8]);
  });

  it('Egypt plays modes with a minor second and then a raised second', () => {
    for (let era = 1; era <= 3; era++) {
      const g = gaps(scaleFor('egypt', era));
      expect(g[0]).toBe(1);
      expect(g[1]).toBe(3);
      expect(g.reduce((a, b) => a + b, 0)).toBe(12);
    }
  });

  it('England plays seven-note modes, never the plain major scale', () => {
    for (let era = 1; era <= 3; era++) {
      const s = scaleFor('england', era);
      expect(s).toHaveLength(7);
      expect(s).toContain(10);
      expect(s).not.toEqual([0, 2, 4, 5, 7, 9, 11]);
    }
  });

  it('maps scale steps across octaves', () => {
    expect(stepMidi('japan', 1, 0)).toBe(62);
    expect(stepMidi('japan', 1, 5)).toBe(74);
    expect(stepMidi('japan', 1, -1)).toBe(62 - 12 + 9);
    expect(stepMidi('england', 1, 0, -2)).toBe(67 - 24);
  });

  it('follows the art era of the age, up to era 3', () => {
    expect(musicEra(1)).toBe(1);
    expect(musicEra(2)).toBe(1);
    expect(musicEra(3)).toBe(2);
    expect(musicEra(5)).toBe(3);
    expect(musicEra(8)).toBe(3);
    expect(loopSeconds(3)).toBeLessThan(loopSeconds(1));
  });
});

describe('layer choice', () => {
  it('rises at once and falls back after the holds', () => {
    const p = new LayerPicker();
    const s: Situation = { battle: false, tension: false };
    expect(p.update(0, s)).toBe('calm');
    s.tension = true;
    expect(p.update(1, s)).toBe('tension');
    s.battle = true;
    expect(p.update(2, s)).toBe('battle');
    s.battle = false;
    s.tension = false;
    expect(p.update(2 + BATTLE_HOLD - 0.5, s)).toBe('battle');
    // The tension hold from t = 2 has run out too.
    expect(p.update(2 + BATTLE_HOLD + 0.1, s)).toBe('calm');
    s.tension = true;
    p.update(40, s);
    s.tension = false;
    expect(p.update(40 + TENSION_HOLD - 1, s)).toBe('tension');
    expect(p.update(40 + TENSION_HOLD + 0.1, s)).toBe('calm');
  });
});

describe('loops', () => {
  it('every layer of an era has the same length and harmony, inside the loop', () => {
    for (const nation of NATIONS) {
      expect(PROGRESSION[nation]).toHaveLength(8);
      for (let era = 1; era <= 3; era++) {
        const lengths = LAYERS.map((l) => composeLayer(nation, era, l).seconds);
        expect(new Set(lengths).size).toBe(1);
        expect(lengths[0]).toBeCloseTo(loopSeconds(era));
        for (const layer of LAYERS) {
          const score = composeLayer(nation, era, layer);
          expect(score.loop).toBe(true);
          expect(score.notes.length).toBeGreaterThan(20);
          for (const n of score.notes) {
            expect(n.start).toBeGreaterThanOrEqual(0);
            expect(n.start).toBeLessThan(score.seconds);
            expect(n.vel).toBeGreaterThan(0);
            expect(n.vel).toBeLessThanOrEqual(1);
            expect(Number.isFinite(n.midi)).toBe(true);
          }
        }
      }
    }
  });

  it('battle has drums, calm has none in the first era', () => {
    const drums = (l: 'calm' | 'battle'): number => composeLayer('japan', 1, l).notes.filter((n) => n.inst.startsWith('drum')).length;
    expect(drums('calm')).toBe(0);
    expect(drums('battle')).toBeGreaterThan(30);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(composeLayer('egypt', 2, 'battle'))).toBe(JSON.stringify(composeLayer('egypt', 2, 'battle')));
    const a = new RenderJob(composeLayer('england', 1, 'tension'), 'england', 7);
    const b = new RenderJob(composeLayer('england', 1, 'tension'), 'england', 7);
    a.run(Infinity);
    b.run(Infinity);
    expect(a.out).toEqual(b.out);
  });

  it('renders levelled, bounded audio in slices', () => {
    for (const nation of NATIONS) {
      const score = composeLayer(nation, 3, 'battle');
      const job = new RenderJob(score, nation, 3);
      // A tiny budget still makes progress and finishes.
      let rounds = 0;
      let t = 0;
      while (!job.run(t + 1, () => t++)) rounds++;
      expect(rounds).toBeGreaterThan(10);
      expect(job.out.length).toBe(Math.round(score.seconds * MUSIC_RATE));
      let sum = 0;
      let peak = 0;
      for (const v of job.out) {
        expect(Number.isFinite(v)).toBe(true);
        sum += v * v;
        peak = Math.max(peak, Math.abs(v));
      }
      const rms = Math.sqrt(sum / job.out.length);
      expect(rms).toBeGreaterThan(LAYER_RMS.battle * 0.7);
      expect(rms).toBeLessThan(LAYER_RMS.battle * 1.05);
      expect(peak).toBeLessThan(0.97);
    }
  });

  it('cues are short and fade to silence', () => {
    for (const cue of ['victory', 'defeat'] as const) {
      const score = composeCue('japan', 1, cue);
      expect(score.loop).toBe(false);
      expect(score.seconds).toBeGreaterThan(3);
      expect(score.seconds).toBeLessThan(12);
      const job = new RenderJob(score, 'japan', 1);
      job.run(Infinity);
      expect(Math.abs(job.out[job.out.length - 1]!)).toBeLessThan(1e-3);
    }
  });

  it('limits softly', () => {
    expect(softLimit(0.3)).toBe(0.3);
    expect(softLimit(-0.5)).toBe(-0.5);
    let last = 0;
    for (let x = 0; x < 20; x += 0.05) {
      const y = softLimit(x);
      expect(y).toBeGreaterThanOrEqual(last);
      expect(y).toBeLessThan(0.96);
      last = y;
    }
    expect(softLimit(-5)).toBeCloseTo(-softLimit(5));
  });

  it.skipIf(!process.env.PERF)('renders an era of loops in well under a second', () => {
    const t0 = performance.now();
    for (const layer of LAYERS) new RenderJob(composeLayer('england', 3, layer), 'england', 1).run(Infinity);
    expect(performance.now() - t0).toBeLessThan(900);
  });
});

describe('situation', () => {
  function world(): World {
    const w = new World(flatMap(320), { players: PLAYERS, seed: 3 });
    setupSkirmish(w);
    return w;
  }

  it('is calm in peace, tense with enemy soldiers in the land, battle when fighting', () => {
    const w = world();
    const s: Situation = { battle: true, tension: true };
    readSituation(w, 0, s);
    expect(s).toEqual({ battle: false, tension: false });
    const home = w.map.starts[0]!;
    const enemy = w.spawnSquad(1, 'en_billman', { x: home.x + 20, z: home.z - 20 }, 0);
    const mine = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 30, z: 30 }, 0);
    // Let vision see the intruders.
    for (let i = 0; i < Math.round(1 / SIM_DT); i++) w.step(SIM_DT);
    readSituation(w, 0, s);
    expect(s.tension).toBe(true);
    mine.engaged = true;
    readSituation(w, 0, s);
    expect(s.battle).toBe(true);
    // A destroyed squad counts no more.
    enemy.destroyed = true;
    mine.engaged = false;
    readSituation(w, 0, s);
    expect(s).toEqual({ battle: false, tension: false });
  });

  it('an attack on the land is battle while hits are recent', () => {
    const w = world();
    w.attackSpots.push({ owner: 0, region: -1, x: 10, z: 10, first: 0, last: 0 });
    const s: Situation = { battle: false, tension: false };
    readSituation(w, 0, s);
    expect(s.battle).toBe(true);
    for (let i = 0; i < Math.round(6 / SIM_DT); i++) w.step(SIM_DT);
    w.attackSpots.length = 0;
    w.attackSpots.push({ owner: 0, region: -1, x: 10, z: 10, first: 0, last: 0 });
    readSituation(w, 0, s);
    expect(s.battle).toBe(false);
  });
});

describe('Music without audio', () => {
  it('renders its loops a few ms per frame and follows the world, with no AudioContext', () => {
    const w = new World(flatMap(320), { players: PLAYERS, seed: 3 });
    setupSkirmish(w);
    const m = new Music(w, 0, 'game', false);
    expect(m.ready).toBe(false);
    let frames = 0;
    while (!m.ready && frames < 5000) {
      m.update(1 / 60);
      frames++;
    }
    expect(m.ready).toBe(true);
    expect(frames).toBeGreaterThan(5);
    expect(m.layer).toBe('calm');
    const mine = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 30, z: 30 }, 0);
    mine.engaged = true;
    for (let i = 0; i < 40; i++) m.update(1 / 60);
    expect(m.layer).toBe('battle');
    m.dispose();
    expect(() => m.update(1 / 60)).not.toThrow();
  });
});

describe('Recorded tracks (play-test round 5)', () => {
  it('plays the menu theme on the menu, the calm theme in a match and the battle theme in battle', () => {
    expect(trackFor('menu', false)).toBe('menu');
    expect(trackFor('menu', true)).toBe('menu');
    expect(trackFor('game', false)).toBe('calm');
    expect(trackFor('game', true)).toBe('battle');
    expect(TRACKS_OF.menu).toEqual(['menu']);
    expect(TRACKS_OF.game).toEqual(['calm', 'battle']);
  });

  it('renders no synthesised loops while the tracks are wanted, and still follows the world', () => {
    const w = new World(flatMap(320), { players: PLAYERS, seed: 3 });
    setupSkirmish(w);
    const m = new Music(w, 0);
    for (let i = 0; i < 30; i++) m.update(1 / 60);
    expect(m.ready).toBe(false);
    const mine = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 30, z: 30 }, 0);
    mine.engaged = true;
    for (let i = 0; i < 40; i++) m.update(1 / 60);
    expect(m.layer).toBe('battle');
    m.dispose();
  });
});
