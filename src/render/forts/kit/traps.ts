// Trap markers (GDD 8.8, docs/TECH.md 23.4): a small low poly prop per trap type. Step traps sit on
// the ground with a peg in the owner's colour; gate and tower traps are props on their host (an oil
// cauldron or a hoarding on the gate, a stone pile, fire pots or a scorpion on the tower; a drawbridge
// lies in front of its gate). Spent traps look empty or disarmed. Model space: y up, +z out from the
// host (or north for step traps), origin at the ground or the host's deck.

import type { TrapDef } from '../../../data/traps';
import type { NationId } from '../../../data/nations';
import type { Mesher } from '../../buildings/kit/Mesher';
import { COMMON, styleOf, tone } from '../../buildings/kit/style';
import { lin } from '../../world/palette';
import { marker, rng, type Rnd } from './geom';

/** How a trap form stands: on the ground, on its host's deck, or on the ground in front of its host. */
export type TrapMount = 'ground' | 'deck' | 'front';

type Form = 'pit' | 'sandpit' | 'caltrops' | 'pots' | 'cauldron' | 'holes' | 'gun' | 'chevaux' | 'wire' | 'tripwire' | 'mines' | 'drones' | 'stones' | 'guns' | 'hatch' | 'kegs' | 'fougasse' | 'scorpion' | 'logs' | 'drawbridge' | 'flag';

const FORMS: Record<string, Form> = {
  spike_pit: 'pit',
  bamboo_stakes: 'pit',
  sand_pit: 'sandpit',
  caltrops: 'caltrops',
  fire_pots: 'pots',
  hot_oil: 'cauldron',
  murder_holes: 'holes',
  grapeshot: 'gun',
  chevaux: 'chevaux',
  barbed_wire: 'wire',
  tripwire_mine: 'tripwire',
  minefield: 'mines',
  drone_mine: 'drones',
  rock_drop: 'stones',
  ishi_otoshi: 'stones',
  hand_cannon_loopholes: 'guns',
  tunnel_collapse: 'hatch',
  powder_kegs: 'kegs',
  fougasse: 'fougasse',
  scorpion_nest: 'scorpion',
  rolling_logs: 'logs',
  drawbridge_drop: 'drawbridge',
  // Rome: lilia are stake pits, stimuli iron spikes, an ericius a spiked beam across the gate.
  lilia: 'pit',
  stimuli: 'caltrops',
  greek_fire: 'pots',
  ericius: 'chevaux',
};

const SOIL = COMMON.soilDark;
const HOLE = lin(0x221c17);
const SAND = lin(0xd3c08f);
const CLAY = lin(0xa45a32);
const IRON = lin(0x3a3836);
const OLIVE = lin(0x5b6440);
const FIRE = lin(0xf08a24);
const BAMBOO = lin(0x9fae5a);

function formOf(id: string): Form {
  return FORMS[id] ?? 'flag';
}

/** Where a trap type stands relative to its host (or the ground). */
export function trapMount(id: string, trigger: 'step' | 'gate' | 'tower' | undefined): TrapMount {
  if (formOf(id) === 'drawbridge') return 'front';
  return trigger === 'gate' || trigger === 'tower' ? 'deck' : 'ground';
}

/** Build the marker of a trap type. `def` may be missing for unknown ids (a plain flag marker). */
export function trapMarker(m: Mesher, id: string, def: TrapDef | undefined, nation: NationId, spent: boolean): void {
  const s = styleOf(nation, 2);
  const rnd: Rnd = rng(id.length * 977 + (spent ? 13 : 3));
  const radius = def?.radius ?? 2;
  const area = Math.min(3.2, radius * 0.55);
  const peg = (x: number, z: number): void => marker(m, x, z, 0.9, s.timber);
  switch (formOf(id)) {
    case 'pit': {
      const r = Math.min(1.5, radius * 0.38);
      m.set(SOIL).cyl(0, 0, -0.2, 0.12, r + 0.3, r + 0.12, 8, true);
      m.set(HOLE).cyl(0, 0, 0.12, 0.14, r, r, 8, true);
      const col = id === 'bamboo_stakes' ? BAMBOO : s.wood;
      for (let i = 0; i < 9; i++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * r * 0.75;
        const x = Math.sin(a) * d;
        const z = Math.cos(a) * d;
        if (spent) m.set(tone(col, 0.7)).beam([x, 0.1, z], [x + (rnd() - 0.5) * 0.5, 0.26, z + (rnd() - 0.5) * 0.5], 0.06);
        else m.set(col).cyl(x, z, 0.1, 0.7 + rnd() * 0.2, 0.06, 0, 4);
      }
      peg(r + 0.35, 0);
      return;
    }
    case 'sandpit': {
      const r = Math.min(1.6, radius * 0.4);
      m.set(tone(SAND, 0.9)).cyl(0, 0, -0.2, 0.08, r + 0.25, r + 0.1, 9, true);
      if (spent) m.set(HOLE).cyl(0, 0, 0.08, 0.1, r, r, 9, true);
      else {
        m.set(SAND).cyl(0, 0, 0.08, 0.1, r, r, 9, true);
        m.set(lin(0xb9a06a));
        for (let i = -2; i <= 2; i++) {
          m.beam([i * r * 0.35, 0.12, -r * 0.85], [i * r * 0.35, 0.12, r * 0.85], 0.05);
          m.beam([-r * 0.85, 0.13, i * r * 0.35], [r * 0.85, 0.13, i * r * 0.35], 0.05);
        }
      }
      peg(r + 0.3, 0);
      return;
    }
    case 'caltrops': {
      const n = spent ? 5 : 16;
      m.set(IRON);
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * area;
        m.cyl(Math.sin(a) * d, Math.cos(a) * d, 0, 0.12, 0.09, 0, 3, false, true, rnd() * 3);
      }
      peg(area + 0.3, 0);
      return;
    }
    case 'pots': {
      m.set(s.timber).box(-0.8, 0, -0.3, 0.8, 0.12, 0.3);
      if (!spent) {
        for (let i = 0; i < 3; i++) {
          const x = -0.5 + i * 0.5;
          m.set(CLAY).cyl(x, 0, 0.12, 0.36, 0.16, 0.2, 7, false);
          m.cyl(x, 0, 0.36, 0.5, 0.2, 0.1, 7, true);
          m.set(HOLE).cyl(x, 0, 0.5, 0.52, 0.08, 0.08, 6, true);
        }
      }
      m.set(IRON).cyl(0.95, 0, 0, 0.35, 0.18, 0.24, 6, true);
      if (!spent) m.set(FIRE).cyl(0.95, 0, 0.35, 0.65, 0.16, 0, 5);
      return;
    }
    case 'cauldron': {
      m.set(s.timber);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        m.beam([Math.sin(a) * 0.65, 0, Math.cos(a) * 0.65], [0, 1.25, 0], 0.08);
      }
      if (spent) {
        m.push().move(0.35, 0, 0.3).turn(0.6);
        m.set(IRON).rod([0, 0.28, -0.3], [0, 0.28, 0.25], 0.3, 8);
        m.pop();
      } else {
        m.set(IRON).cyl(0, 0, 0.45, 0.85, 0.24, 0.36, 8, false);
        m.set(lin(0x2a2018)).cyl(0, 0, 0.85, 0.86, 0.36, 0.36, 8, true);
        m.set(FIRE).cyl(0, 0, 0, 0.42, 0.28, 0, 6);
      }
      return;
    }
    case 'holes': {
      m.set(s.wood).box(-1.1, 0, 0.1, 1.1, 0.7, 0.75);
      m.set(HOLE);
      for (let i = 0; i < 4; i++) m.box(-0.9 + i * 0.6, 0.15, 0.74, -0.75 + i * 0.6, 0.6, 0.77);
      if (!spent) {
        m.set(COMMON.rubble);
        for (let i = 0; i < 6; i++) m.tbox(-0.7 + (i % 3) * 0.45, 0.7 + Math.floor(i / 3) * 0.2, 0.4, 0.26, 0.22, 0.26, i);
      }
      return;
    }
    case 'gun': {
      m.set(s.timber).box(-0.35, 0, -0.6, 0.35, 0.35, 0.4);
      m.set(IRON).rod([0, 0.5, -0.5], [0, spent ? 0.75 : 0.55, 0.95], 0.17, 7);
      for (const sx of [-1, 1]) m.set(s.wood).rod([sx * 0.38, 0.3, 0], [sx * 0.46, 0.3, 0], 0.3, 8);
      if (!spent) {
        m.set(CLAY);
        for (let i = 0; i < 3; i++) m.block(-0.2 + i * 0.2, 0, -0.95, 0.18, 0.18, 0.18);
      }
      return;
    }
    case 'chevaux': {
      const len = Math.min(3.2, radius);
      // Spent: knocked flat, the log on the ground and its stakes broken short.
      const y = spent ? 0.16 : 0.55;
      m.push().turn(spent ? 0.5 : 0);
      m.set(s.wood).rod([-len / 2, y, 0], [len / 2, y, 0], 0.13, 6);
      m.set(tone(s.wood, 0.85));
      const n = Math.max(3, Math.round(len / 0.55));
      for (let i = 0; i < n; i++) {
        const x = -len / 2 + 0.25 + (i * (len - 0.5)) / (n - 1);
        const k = spent ? 0.3 : 1;
        m.beam([x, y - 0.6 * k, -0.6 * k], [x, y + 0.6 * k, 0.6 * k], 0.06);
        m.beam([x, y - 0.6 * k, 0.6 * k], [x, y + 0.6 * k, -0.6 * k], 0.06);
      }
      m.pop();
      peg(0, 1.0);
      return;
    }
    case 'wire': {
      const len = Math.min(5, radius * 1.1);
      const h = spent ? 0.25 : 0.75;
      m.set(s.timber);
      for (let i = 0; i <= 3; i++) m.block(-len / 2 + (i * len) / 3, 0, 0, 0.07, h + 0.15, 0.07);
      m.set(IRON);
      const n = Math.round(len / 0.35);
      for (let i = 0; i < n; i++) {
        // Spent wire is cut: every third stretch is gone.
        if (spent && i % 3 === 1) continue;
        const x0 = -len / 2 + (i * len) / n;
        const x1 = x0 + len / n;
        m.beam([x0, 0.05, -0.3], [x1, h, 0.3], 0.025);
        m.beam([x0, h, -0.3], [x1, 0.05, 0.3], 0.025);
      }
      peg(0, 0.7);
      return;
    }
    case 'tripwire': {
      if (spent) {
        m.set(HOLE).cyl(0, 0, -0.05, 0.05, 0.9, 0.7, 8, true);
      } else {
        m.set(s.timber).block(-1.2, 0, 0, 0.06, 0.45, 0.06);
        m.block(1.2, 0, 0, 0.06, 0.45, 0.06);
        m.set(IRON).beam([-1.2, 0.3, 0], [1.2, 0.3, 0], 0.02);
        m.set(OLIVE).cyl(0, 0.35, 0, 0.14, 0.12, 0.1, 7);
      }
      peg(0, -0.6);
      return;
    }
    case 'mines':
    case 'drones': {
      const n = formOf(id) === 'drones' ? 4 : 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd();
        const d = area * (0.35 + 0.6 * rnd());
        const x = Math.sin(a) * d;
        const z = Math.cos(a) * d;
        if (spent) m.set(HOLE).cyl(x, z, -0.05, 0.04, 0.55, 0.4, 7, true);
        else {
          m.set(OLIVE).cyl(x, z, 0, 0.09, 0.2, 0.18, 8, true);
          if (formOf(id) === 'drones') m.set(IRON).block(x, 0.09, z, 0.03, 0.3, 0.03);
        }
      }
      peg(0, 0);
      return;
    }
    case 'stones': {
      m.set(s.timber).box(-0.8, 0, -0.4, 0.8, 0.12, 0.4);
      const n = spent ? 1 : 7;
      for (let i = 0; i < n; i++) {
        const sz = 0.3 + rnd() * 0.2;
        m.set(tone(COMMON.rubble, 0.85 + rnd() * 0.3)).tbox(-0.55 + (i % 4) * 0.36, 0.12 + Math.floor(i / 4) * 0.26, (rnd() - 0.5) * 0.3, sz, sz * 0.85, sz, rnd() * 3);
      }
      return;
    }
    case 'guns': {
      m.set(s.timber).box(-0.9, 0, -0.25, 0.9, 0.45, 0.25);
      m.set(IRON);
      for (let i = 0; i < 3; i++) {
        if (spent && i === 1) continue;
        const x = -0.6 + i * 0.6;
        m.rod([x, 0.55, -0.3], [x, spent ? 0.4 : 0.6, 0.65], 0.07, 6);
      }
      return;
    }
    case 'hatch': {
      const r = Math.min(1.5, radius * 0.3);
      if (spent) {
        m.set(HOLE).cyl(0, 0, -0.2, 0.06, r + 0.6, r + 0.2, 8, true);
        m.set(COMMON.charred);
        m.beam([-r, 0.05, -r * 0.5], [r * 0.2, 0.6, r * 0.3], 0.12);
        m.beam([r, 0.05, -r * 0.3], [0, 0.5, r * 0.4], 0.12);
      } else {
        m.set(s.timber);
        m.box(-r, 0, -r, r, 0.18, -r + 0.18);
        m.box(-r, 0, r - 0.18, r, 0.18, r);
        m.box(-r, 0, -r + 0.18, -r + 0.18, 0.18, r - 0.18);
        m.box(r - 0.18, 0, -r + 0.18, r, 0.18, r - 0.18);
        m.set(s.wood).box(-r + 0.18, 0.02, -r + 0.18, r - 0.18, 0.12, r - 0.18);
        m.set(SAND).box(-r + 0.3, 0.12, -r + 0.3, r * 0.2, 0.16, r - 0.3);
      }
      peg(r + 0.4, 0);
      return;
    }
    case 'kegs':
    case 'fougasse': {
      if (spent) {
        m.set(HOLE).cyl(0, 0, -0.2, 0.06, 1.2, 0.8, 8, true);
        m.set(COMMON.rubble);
        for (let i = 0; i < 5; i++) m.tbox((rnd() - 0.5) * 2.4, -0.05, (rnd() - 0.5) * 2.4, 0.25, 0.18, 0.25, rnd() * 3);
      } else if (formOf(id) === 'kegs') {
        m.set(SAND).cyl(0, 0, -0.2, 0.1, 1.2, 1.0, 9, true);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          m.set(s.wood).cyl(Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0, 0.28, 0.22, 0.22, 8, true);
          m.set(IRON).cyl(Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.18, 0.22, 0.23, 0.23, 8, false);
        }
        m.set(COMMON.rope).beam([0.5, 0.12, 0], [1.6, 0.08, 0.6], 0.03);
      } else {
        m.set(tone(COMMON.soil, 1.1)).cyl(0, 0, -0.2, 0.55, 1.3, 0.6, 9, true);
        m.set(COMMON.rubble).cyl(0, 0, 0.55, 0.7, 0.62, 0.5, 9, true);
        m.set(HOLE).box(-0.25, 0.1, 1.0, 0.25, 0.4, 1.12);
      }
      peg(1.4, -0.4);
      return;
    }
    case 'scorpion': {
      m.set(s.timber).cyl(0, 0, 0, 0.6, 0.2, 0.14, 6);
      m.set(s.wood).box(-0.1, 0.6, -0.8, 0.1, 0.78, 0.6);
      m.set(tone(s.wood, 0.8));
      m.beam([0, 0.72, 0.45], [-0.8, 0.82, 0.15], 0.08);
      m.beam([0, 0.72, 0.45], [0.8, 0.82, 0.15], 0.08);
      if (!spent) {
        m.set(COMMON.rope).beam([-0.8, 0.82, 0.15], [0, 0.8, -0.35], 0.02);
        m.beam([0.8, 0.82, 0.15], [0, 0.8, -0.35], 0.02);
        m.set(s.timber);
        for (let i = 0; i < 3; i++) m.rod([0.35 + i * 0.12, 0.05, -0.5], [0.35 + i * 0.12, 0.05, 0.5], 0.03, 4);
      }
      return;
    }
    case 'logs': {
      m.set(s.timber);
      for (const sx of [-1, 1]) m.beam([sx * 0.9, 0, -0.4], [sx * 0.9, 0.5, 0.45], 0.1);
      if (!spent) {
        for (let i = 0; i < 3; i++) m.set(s.wood).rod([-1.1, 0.22 + (i % 2) * 0.3, -0.25 + i * 0.25], [1.1, 0.22 + (i % 2) * 0.3, -0.25 + i * 0.25], 0.16, 6);
        m.set(COMMON.rope).beam([-0.9, 0.55, 0.4], [0.9, 0.55, 0.4], 0.03);
      }
      return;
    }
    case 'drawbridge': {
      if (spent) m.set(s.wood).beam([0, -0.2, -0.4], [0, 0.9, 1.6], 0.2);
      else {
        // A planked deck on two ground beams.
        for (let i = 0; i < 6; i++) m.set(tone(s.wood, i % 2 ? 0.86 : 1.04)).box(-1.4, 0.06, -1.5 + i * 0.5, 1.4, 0.18, -1.02 + i * 0.5);
        m.set(s.timber);
        for (const sx of [-1, 1]) m.box(sx * 1.15 - 0.12, -0.5, -1.6, sx * 1.15 + 0.12, 0.24, 1.6);
      }
      // The chains run up into the corners of the gate's passage, which lies back between its towers.
      m.set(IRON);
      for (const sx of [-1, 1]) m.beam([sx * 1.2, 0.2, spent ? -0.2 : 1.45], [sx * 1.95, 3.4, -3.1], 0.06);
      return;
    }
    case 'flag':
      m.set(SOIL).cyl(0, 0, -0.1, 0.06, 0.45, 0.35, 6, true);
      peg(0, 0);
      return;
  }
}
