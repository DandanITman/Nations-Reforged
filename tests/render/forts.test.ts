// Fort kit and layout (docs/TECH.md 23.4): every piece kind x nation x era x variant builds finite
// geometry, damage changes the model, ruins are low foundations, sites carry scaffolding, gates keep
// their passage open, trap markers build, and the ring layout faces pieces out, runs walls into towers
// and puts joints on bends. Plus the ground-following placement of walls on slopes.

import { PALISADE_STEP_BACK } from '../../src/data/wallWalk';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FORT_STYLES, GATE_WIDTH } from '../../src/data/forts';
import { gateHeight } from '../../src/sim/forts/ring';
import { GATE_DEPTH_MIN } from '../../src/sim/forts/tuning';
import { TRAPS } from '../../src/data/traps';
import { Layer } from '../../src/render/buildings/kit/Mesher';
import { NATION_IDS } from '../../src/render/buildings/models';
import { openingOf } from '../../src/render/forts/kit/gates';
import { analyze, newPlacement, newShape, placePiece, type JointShape, type Shape } from '../../src/render/forts/layout';
import { lookOf } from '../../src/render/forts/look';
import { buildPieceModel, bucketOf, nominal, PieceModelCache, pieceKey, PIECE_KEYS, towerBucket, Variant, type PieceKind, type PieceModel } from '../../src/render/forts/models';
import { TrapModelCache } from '../../src/render/forts/TrapMarkers';
import { heightAt } from '../../src/sim/map/heightfield';
import { ringPlan, slopedMap } from './fortsFixtures';

const KINDS: PieceKind[] = ['wall', 'gate', 'tower', 'joint'];
const VARIANTS = [Variant.Whole, Variant.Cracked, Variant.Broken, Variant.Site, Variant.Ruin] as const;

function checkFinite(m: { geometry: THREE.BufferGeometry }, label: string): void {
  const g = m.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = g.getAttribute('color');
  const info = g.getAttribute('bInfo');
  expect(pos.count, label).toBeGreaterThan(0);
  expect(pos.count % 3, label).toBe(0);
  expect(nor.count).toBe(pos.count);
  expect(col.count).toBe(pos.count);
  expect(info.count).toBe(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i) + pos.getY(i) + pos.getZ(i) + nor.getX(i) + nor.getY(i) + nor.getZ(i);
    if (!Number.isFinite(s)) throw new Error(`${label}: non-finite vertex ${i}`);
    const c = col.getX(i) + col.getY(i) + col.getZ(i);
    if (!(c >= 0 && c < 6)) throw new Error(`${label}: bad colour at ${i}`);
    const paint = info.getX(i);
    const layer = Math.round(info.getY(i));
    if (paint !== 0 && paint !== 1) throw new Error(`${label}: bad paint ${paint}`);
    if (layer !== Layer.Core && layer !== Layer.Prop && layer !== Layer.Site) throw new Error(`${label}: bad layer ${layer}`);
  }
}

/** A checksum of a model's shape and colours (two models differ when their sums differ). */
function signature(m: { geometry: THREE.BufferGeometry }): number {
  const pos = m.geometry.getAttribute('position');
  const col = m.geometry.getAttribute('color');
  let s = pos.count * 1000;
  for (let i = 0; i < pos.count; i++) s += Math.abs(pos.getX(i)) * 1.3 + Math.abs(pos.getY(i)) * 1.7 + Math.abs(pos.getZ(i)) * 1.1 + col.getX(i) * 5 + col.getY(i) * 7;
  return s;
}

function bounds(m: PieceModel): THREE.Box3 {
  return new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute);
}

describe('fort piece models', () => {
  it('shows an empty deck on a planned or unarmed bastion until its weapons are installed', () => {
    const open = towerBucket(3, null, true);
    expect(towerBucket(3)).toBe(open);
    expect(towerBucket(3, null)).toBe(open);
    expect(towerBucket(3, 'arrows')).toBe(open);
    expect(towerBucket(3, 'cannon')).not.toBe(open);
    expect(towerBucket(3, 'guns')).not.toBe(open);
  });

  for (const kind of KINDS) {
    for (const nation of NATION_IDS) {
      it(`${kind} ${nation}: every era and variant builds finite geometry`, () => {
        for (let era = 1; era <= 4; era++) {
          const buckets = kind === 'wall' || kind === 'gate' ? [1, 2, 4, 6] : [0];
          for (const bucket of buckets) {
            for (const v of VARIANTS) {
              const m = buildPieceModel(kind, nation, era, bucket, v);
              const label = `${kind} ${nation} ${era} b${bucket} v${v}`;
              checkFinite(m, label);
              expect(m.triangles, label).toBeGreaterThan(10);
              expect(m.triangles, label).toBeLessThan(4000);
              expect(m.top, label).toBeGreaterThan(0.5);
              expect(Number.isFinite(m.deck) && Number.isFinite(m.outer), label).toBe(true);
              m.geometry.dispose();
            }
          }
        }
      });
    }
  }

  it('walls stay within their length and thickness (decals aside), towers within their side', () => {
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        const l = lookOf(nation, era);
        for (const v of [Variant.Whole, Variant.Cracked]) {
          const w = buildPieceModel('wall', nation, era, 4, v);
          const b = bounds(w);
          expect(Math.max(-b.min.x, b.max.x), `${nation} ${era} wall x`).toBeLessThanOrEqual(5 + 0.15);
          // The palisade's fighting step (play-test round 6) stands behind the stakes, inside the ring.
          const step = l.wall === 'palisade' ? 0.15 + 2 * PALISADE_STEP_BACK : 0;
          expect(Math.max(-b.min.z, b.max.z), `${nation} ${era} wall z`).toBeLessThanOrEqual(l.wallT / 2 + 0.15 + step);
          expect(b.max.z, `${nation} ${era} wall outer z`).toBeLessThanOrEqual(l.wallT / 2 + 0.15);
          expect(w.top, `${nation} ${era} wall top`).toBeLessThanOrEqual(l.wallH + 0.7);
          const t = buildPieceModel('tower', nation, era, 0, v);
          const tb = bounds(t);
          expect(Math.max(-tb.min.x, tb.max.x, -tb.min.z), `${nation} ${era} tower`).toBeLessThanOrEqual(l.towerS / 2 + 0.3);
        }
      }
    }
  });

  it('damage changes the model: cracks below 70 percent, breaches and lost merlons below 40', () => {
    for (const kind of ['wall', 'gate', 'tower'] as PieceKind[]) {
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const b = kind === 'tower' ? 0 : 4;
          const whole = buildPieceModel(kind, nation, era, b, Variant.Whole);
          const cracked = buildPieceModel(kind, nation, era, b, Variant.Cracked);
          const broken = buildPieceModel(kind, nation, era, b, Variant.Broken);
          const label = `${kind} ${nation} ${era}`;
          expect(signature(cracked), label).not.toBeCloseTo(signature(whole), 3);
          expect(signature(broken), label).not.toBeCloseTo(signature(cracked), 3);
          // Broken walls open a breach: some of the wall line is lower than the intact top.
          if (kind === 'wall') {
            const pos = broken.geometry.getAttribute('position');
            let rubbleOut = 0;
            for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > whole.dep / 2 + 0.3) rubbleOut++;
            expect(rubbleOut, `${label} rubble`).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('razed pieces are low rubble on a foundation with a marker flag; sites carry scaffolding', () => {
    for (const kind of ['wall', 'gate', 'tower'] as PieceKind[]) {
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const b = kind === 'tower' ? 0 : 4;
          const whole = buildPieceModel(kind, nation, era, b, Variant.Whole);
          const ruin = buildPieceModel(kind, nation, era, b, Variant.Ruin);
          const label = `${kind} ${nation} ${era}`;
          expect(ruin.top, label).toBeLessThan(Math.min(2, whole.top));
          const info = ruin.geometry.getAttribute('bInfo');
          let flag = 0;
          for (let i = 0; i < info.count; i++) if (info.getX(i) === 1) flag++;
          expect(flag, `${label} flag`).toBeGreaterThan(0);
          const site = buildPieceModel(kind, nation, era, b, Variant.Site);
          const si = site.geometry.getAttribute('bInfo');
          let extra = 0;
          for (let i = 0; i < si.count; i++) if (Math.round(si.getY(i)) === Layer.Site) extra++;
          expect(extra / 3, `${label} scaffolding`).toBeGreaterThan(40);
        }
      }
    }
  });

  it('gates keep the passage open for riders', () => {
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        const g = buildPieceModel('gate', nation, era, bucketOf(GATE_WIDTH, 'gate'), Variant.Whole);
        expect(g.len).toBe(GATE_WIDTH);
        const half = openingOf(g.len) / 2 - 0.3;
        const pos = g.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          if (Math.abs(x) < half && y > 0.4 && y < 2.4) throw new Error(`${nation} ${era}: vertex in the passage at ${x.toFixed(2)}, ${y.toFixed(2)}, ${pos.getZ(i).toFixed(2)}`);
        }
        // A gate shows its owner's colour (banner, pennant or curtain).
        const info = g.geometry.getAttribute('bInfo');
        let player = 0;
        for (let i = 0; i < info.count; i++) if (info.getX(i) === 1) player++;
        expect(player, `${nation} ${era}`).toBeGreaterThan(3);
      }
    }
  });

  it('builds gates at the planner depth and gatehouse height, wall stub sides ending at the footprint', () => {
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        const l = lookOf(nation, era);
        const st = FORT_STYLES[nation][era - 1]!;
        // Render's copy of the planner rules matches sim/forts, so a planned gate stands at scale 1.
        expect(l.gateH, `${nation} ${era}`).toBe(gateHeight(st));
        expect(l.gateD, `${nation} ${era}`).toBe(Math.max(GATE_DEPTH_MIN, st.wallThickness + 1));
        const g = buildPieceModel('gate', nation, era, bucketOf(GATE_WIDTH, 'gate'), Variant.Whole);
        expect(g.hgt).toBe(l.gateH);
        expect(g.dep).toBe(l.gateD);
        // Gates whose sides are stubs of the wall (stockade, bank, rampart, barrier line) end them at
        // the footprint edge, where the walls beside them begin: no doubled faces. Near the edge the
        // stub stands at the wall's own height.
        if (l.gate === 'woodGate' || l.gate === 'timberGatehouse' || l.gate === 'rampartGate' || l.gate === 'barrier') {
          const b = bounds(g);
          expect(Math.max(-b.min.x, b.max.x), `${nation} ${era} reach`).toBeLessThanOrEqual(g.len / 2 + 0.05);
          const pos = g.geometry.getAttribute('position');
          let top = 0;
          for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) > g.len / 2 - 0.2) top = Math.max(top, pos.getY(i));
          expect(top, `${nation} ${era}`).toBeLessThan(l.wallH + 0.7);
          expect(top, `${nation} ${era}`).toBeGreaterThan(l.wallH * 0.6);
        }
      }
    }
  });

  it('picks the wall length bucket nearest in ratio', () => {
    expect(bucketOf(1)).toBe(1);
    expect(bucketOf(3.7)).toBe(2);
    expect(bucketOf(3.4)).toBe(1);
    expect(bucketOf(10)).toBe(4);
    expect(bucketOf(8.6)).toBe(3);
    expect(bucketOf(40)).toBe(6);
    for (let len = 2.5; len <= 15; len += 0.1) {
      const k = len / (bucketOf(len) * 2.5);
      // Short walls sit between the 2.5 m and 5 m models (at most a factor of the square root of 2).
      expect(k).toBeGreaterThan(len >= 5 ? 0.8 : 0.7);
      expect(k).toBeLessThan(len >= 5 ? 1.23 : 1.42);
    }
    expect(bucketOf(6, 'gate')).toBe(2);
  });

  it('caches by key, peeks without building, and keys are dense', () => {
    const cache = new PieceModelCache();
    expect(cache.peek(pieceKey('wall', 'egypt', 2, 3, Variant.Whole))).toBeUndefined();
    const a = cache.get('wall', 'egypt', 2, 3, Variant.Whole);
    expect(cache.get('wall', 'egypt', 2, 3, Variant.Whole)).toBe(a);
    expect(cache.peek(a.key)).toBe(a);
    expect(cache.built).toBe(1);
    const seen = new Set<number>();
    for (const kind of KINDS) for (const n of NATION_IDS) for (let e = 1; e <= 4; e++) for (let b = 0; b <= 6; b++) for (const v of VARIANTS) seen.add(pieceKey(kind, n, e, b, v));
    for (const k of seen) {
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(PIECE_KEYS);
    }
    // Towers and joints ignore the bucket; walls and gates clamp it to 1..6.
    expect(pieceKey('tower', 'japan', 1, 5, Variant.Whole)).toBe(pieceKey('tower', 'japan', 1, 0, Variant.Whole));
    expect(pieceKey('wall', 'japan', 1, 9, Variant.Whole)).toBe(pieceKey('wall', 'japan', 1, 6, Variant.Whole));
    cache.dispose();
    expect(cache.built).toBe(0);
  });
});

describe('trap markers', () => {
  it('every trap type builds an armed and a spent marker for every nation', () => {
    const cache = new TrapModelCache();
    for (const t of TRAPS) {
      for (const nation of NATION_IDS) {
        const armed = cache.get(t.id, nation, false);
        const spent = cache.get(t.id, nation, true);
        checkFinite(armed, `${t.id} armed`);
        checkFinite(spent, `${t.id} spent`);
        expect(armed.top).toBeLessThan(3.5);
        expect(signature(spent), t.id).not.toBeCloseTo(signature(armed), 3);
        expect(armed.mount).toBe(t.trigger === 'step' ? 'ground' : t.id === 'drawbridge_drop' ? 'front' : 'deck');
      }
    }
    // Unknown ids still get a marker.
    checkFinite(cache.get('mystery', 'egypt', false), 'unknown');
    expect(cache.get('spike_pit', 'japan', false)).toBe(cache.get('spike_pit', 'japan', false));
    cache.dispose();
  });
});

function shapesOf(nation: 'japan' | 'egypt' | 'england', era: number, towers: boolean, gate: boolean): Shape[] {
  return ringPlan(nation, era, 300, 300, 30, towers, gate).map((p) => {
    const s = newShape();
    s.type = p.type;
    s.x = p.x;
    s.z = p.z;
    s.rot = p.rot;
    s.w = p.w;
    s.d = p.d;
    s.h = p.height;
    s.ring = 7;
    return s;
  });
}

describe('ring layout', () => {
  it('faces every piece out of its ring, wherever the plan pointed it', () => {
    const shapes = shapesOf('england', 2, true, true);
    analyze(shapes, []);
    for (const s of shapes) {
      const ox = s.x - 300;
      const oz = s.z - 300;
      const dot = Math.sin(s.drot) * ox + Math.cos(s.drot) * oz;
      if (s.type === 'tower') expect(dot / Math.hypot(ox, oz)).toBeGreaterThan(0.6);
      else expect(dot).toBeGreaterThan(0);
    }
  });

  it('keeps the planned facing of a straight border wall', () => {
    const shapes: Shape[] = [];
    for (let i = 0; i < 6; i++) {
      const s = newShape();
      s.x = 100 + i * 10;
      s.z = 200;
      s.w = 10;
      s.d = 2;
      s.rot = 0;
      s.ring = 3;
      shapes.push(s);
    }
    analyze(shapes, []);
    for (const s of shapes) expect(s.drot).toBe(0);
  });

  it('runs wall ends into corner towers and up to the gate sides; no joints with towers at the corners', () => {
    const shapes = shapesOf('egypt', 1, true, true);
    const joints: JointShape[] = [];
    expect(analyze(shapes, joints)).toBe(0);
    const S = shapes.find((s) => s.type === 'tower')!.w;
    const gate = shapes.find((s) => s.type === 'gate')!;
    let intoTower = 0;
    let atGate = 0;
    for (const s of shapes) {
      if (s.type !== 'wall') continue;
      const ux = Math.cos(s.drot);
      const uz = -Math.sin(s.drot);
      for (const [sg, e] of [[-1, s.e0], [1, s.e1]] as const) {
        if (Math.abs(e - S / 2) < 0.05) {
          intoTower++;
          continue;
        }
        expect(Math.abs(e)).toBeLessThan(1e-6);
        // The end as drawn lies on the gate's side, half its width from its centre.
        const px = s.x + sg * (s.w / 2 + e) * ux;
        const pz = s.z + sg * (s.w / 2 + e) * uz;
        if (Math.abs(Math.hypot(px - gate.x, pz - gate.z) - gate.w / 2) < 0.05) atGate++;
      }
    }
    // 8 wall ends reach the centres of the 4 corner towers; 2 end at the gate's sides.
    expect(intoTower).toBe(8);
    expect(atGate).toBe(2);
  });

  it('puts one joint on each bend and none between straight segments', () => {
    const shapes = shapesOf('japan', 2, false, false);
    const joints: JointShape[] = [];
    const n = analyze(shapes, joints);
    expect(n).toBe(4);
    for (let i = 0; i < n; i++) {
      const j = joints[i]!;
      expect(Math.abs(Math.abs(j.x - 300) - 30)).toBeLessThan(0.01);
      expect(Math.abs(Math.abs(j.z - 300) - 30)).toBeLessThan(0.01);
      // The joint faces out along the corner's diagonal.
      const out = Math.sin(j.rot) * (j.x - 300) + Math.cos(j.rot) * (j.z - 300);
      expect(out).toBeGreaterThan(30);
      expect(j.t).toBeGreaterThan(0);
    }
    // Removing a corner's walls leaves no joint there.
    const fewer = shapes.filter((s) => !(s.x < 285 && s.z > 315));
    expect(analyze(fewer, joints)).toBeLessThan(4);
  });

  it('walls follow a slope: both ends stand on the ground', () => {
    const map = slopedMap(0.2);
    const n = nominal('wall', lookOf('england', 2), 4, { len: 0, dep: 0, hgt: 0 });
    const mat = new Float32Array(16);
    const p = newPlacement();
    placePiece(mat, 0, map, 300, 300, 0, n, 9, 2.8, 8, true, 0, p);
    for (const sx of [-1, 1]) {
      const lx = (sx * n.len) / 2;
      const wx = mat[0]! * lx + mat[12]!;
      const wy = mat[1]! * lx + mat[13]!;
      const wz = mat[2]! * lx + mat[14]!;
      expect(Math.abs(wy - heightAt(map, wx, wz))).toBeLessThan(0.15);
    }
    expect(p.dy).toBeGreaterThan(1.5);
    // Its scale: 9 m long, 2.8 thick, 8 high from a 10 m model.
    expect(Math.hypot(mat[0]!, mat[2]!)).toBeCloseTo(0.9);
    expect(mat[5]).toBeCloseTo(8 / n.hgt);
    // A tower stays level.
    placePiece(mat, 0, map, 300, 300, 0, nominal('tower', lookOf('england', 2), 0, n), 7, 7, 13, false, 0, p);
    expect(mat[1]).toBe(0);
  });
});
