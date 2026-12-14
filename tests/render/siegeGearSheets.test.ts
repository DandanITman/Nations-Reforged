// Dev tool, opt in (play-test round 16, siegelook): draws the siege gear models and a siege scene (mantlets,
// sappers at the foot of a wall piece, an improvised ladder, a suppressed tower) with a tiny software
// rasteriser, as PNG files to look at without a browser. The scene is drawn from the instance data of the
// unit renderer and the siege gear renderer, as the GPU would get it; the wall pieces are plain boxes of
// their footprint and height (the fort renderer is not run). Runs only when SIEGE_SHEETS names a folder:
//   SIEGE_SHEETS=./.shots/siege npx vitest run tests/render/siegeGearSheets.test.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { SiegeGearRenderer } from '../../src/render/fieldworks/SiegeGearRenderer';
import { lookOf } from '../../src/render/forts/look';
import { buildPieceModel, type PieceModel, Variant } from '../../src/render/forts/models';
import { structureDefaults } from '../../src/sim/structures';
import { buildSiegeGear, SIEGE_GEAR_KEYS } from '../../src/render/fieldworks/siegeGear';
import { SOLDIER_FLOATS } from '../../src/render/units/material';
import { BONES_SIZE } from '../../src/render/units/rig';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { raiseLadder } from '../../src/sim/combat/ladders';
import { setMantlets } from '../../src/sim/combat/siegeCover';
import { footprintDistance, hitStructure, structureTop } from '../../src/sim/combat/structureHits';
import { applyFortCommand } from '../../src/sim/forts';
import type { Building, City, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { planFarmSlots } from '../../src/sim/cities';
import { addBuilding, addCity, flat, makeWorld, rich } from '../sim/fortsHelpers';
import { Canvas } from './poseSheet';

const OUT = process.env.SIEGE_SHEETS ?? '';

type V = readonly [number, number, number];

/** Flat-shaded z-buffered triangles into a Canvas, seen from `yaw` degrees round and `elev` degrees above, looking at `look`. */
class Raster {
  readonly cv: Canvas;
  private readonly z: Float32Array;
  private cx = 0;
  private cy = 0;
  private scale = 1;
  private ya = 0;
  private ea = 0;
  private look: V = [0, 0, 0];

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.cv = new Canvas(w, h);
    this.z = new Float32Array(w * h).fill(-Infinity);
  }

  view(cx: number, cy: number, scale: number, yaw: number, elev: number, look: V = [0, 0, 0]): this {
    this.cx = cx;
    this.cy = cy;
    this.scale = scale;
    this.ya = (yaw * Math.PI) / 180;
    this.ea = (elev * Math.PI) / 180;
    this.look = look;
    return this;
  }

  /** One world-space triangle in a linear colour. */
  tri(a: V, b: V, c: V, col: V): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-12) return;
    // Lit from the upper left of the view; both sides of a face shade alike.
    const sy = Math.sin(this.ya);
    const cyw = Math.cos(this.ya);
    const lx = 0.35 * cyw + 0.48 * sy;
    const lz = -0.35 * sy + 0.48 * cyw;
    const lam = 0.45 + 0.55 * Math.abs((nx * lx + ny * 0.8 + nz * lz) / nl / Math.hypot(0.35, 0.8, 0.48));
    const s = (v: number): number => Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, v * lam), 1 / 2.2))));
    this.fill(this.project(a), this.project(b), this.project(c), s(col[0]), s(col[1]), s(col[2]));
  }

  /** A Mesher geometry (position, color, bInfo) under a column-major matrix; player colour faces take `player`. */
  mesh(geo: THREE.BufferGeometry, m: ArrayLike<number>, player: V): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const info = geo.getAttribute('bInfo');
    const p: [number, number, number][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        p[k] = [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
      }
      const pl = info.getX(i) > 0.5;
      this.tri(p[0]!, p[1]!, p[2]!, [col.getX(i) * (pl ? player[0] : 1), col.getY(i) * (pl ? player[1] : 1), col.getZ(i) * (pl ? player[2] : 1)]);
    }
  }

  /** Every instance of a building-material instanced mesh (matrices and iData colours) whose place passes `near`. */
  instances(mesh: THREE.InstancedMesh, near?: (x: number, z: number) => boolean): void {
    const m = mesh.instanceMatrix.array;
    const data = mesh.geometry.getAttribute('iData');
    for (let i = 0; i < mesh.count; i++) {
      if (near !== undefined && !near(m[i * 16 + 12]!, m[i * 16 + 14]!)) continue;
      this.mesh(mesh.geometry, m.subarray(i * 16, i * 16 + 16), [data.getX(i), data.getY(i), data.getZ(i)]);
    }
  }

  /** One soldier of a unit batch: an rwPart geometry posed by 3x4 bones at `bo`, under his instance matrix. */
  soldier(geo: THREE.BufferGeometry, bones: ArrayLike<number>, bo: number, root: ArrayLike<number>, player: V, tone: number, group: number): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const rw = geo.getAttribute('rwPart');
    const p: [number, number, number][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const id = Math.round(rw.getX(i));
      const g = id >> 4;
      if (g !== 0 && g !== group) continue;
      const o = bo + (id & 15) * 12;
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        const wx = bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!;
        const wy = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
        const wz = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
        p[k] = [root[0]! * wx + root[4]! * wy + root[8]! * wz + root[12]!, root[1]! * wx + root[5]! * wy + root[9]! * wz + root[13]!, root[2]! * wx + root[6]! * wy + root[10]! * wz + root[14]!];
      }
      const mode = Math.round(rw.getY(i));
      const mul: V = mode === 1 ? player : mode === 2 ? [1.08 - 0.28 * tone, 1.04 - 0.3 * tone, 1 - 0.3 * tone] : [1, 1, 1];
      this.tri(p[0]!, p[1]!, p[2]!, [col.getX(i) * mul[0], col.getY(i) * mul[1], col.getZ(i) * mul[2]]);
    }
  }

  /** A box on footprint (x, z, w, d, rot) from y0 to y1. */
  box(b: { x: number; z: number; w: number; d: number; rot: number }, y0: number, y1: number, col: V): void {
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const at = (lx: number, y: number, lz: number): V => [b.x + lx * c + lz * s, y, b.z - lx * s + lz * c];
    const hw = b.w / 2;
    const hd = b.d / 2;
    const q = (p0: V, p1: V, p2: V, p3: V): void => {
      this.tri(p0, p1, p2, col);
      this.tri(p0, p2, p3, col);
    };
    q(at(-hw, y1, -hd), at(hw, y1, -hd), at(hw, y1, hd), at(-hw, y1, hd));
    q(at(-hw, y0, hd), at(hw, y0, hd), at(hw, y1, hd), at(-hw, y1, hd));
    q(at(-hw, y0, -hd), at(hw, y0, -hd), at(hw, y1, -hd), at(-hw, y1, -hd));
    q(at(hw, y0, -hd), at(hw, y0, hd), at(hw, y1, hd), at(hw, y1, -hd));
    q(at(-hw, y0, -hd), at(-hw, y0, hd), at(-hw, y1, hd), at(-hw, y1, -hd));
  }

  private project(p: V): [number, number, number] {
    const wx = p[0] - this.look[0];
    const wy = p[1] - this.look[1];
    const wz = p[2] - this.look[2];
    const vx = wx * Math.cos(this.ya) - wz * Math.sin(this.ya);
    const vz = wx * Math.sin(this.ya) + wz * Math.cos(this.ya);
    return [this.cx + vx * this.scale, this.cy - (wy * Math.cos(this.ea) - vz * Math.sin(this.ea)) * this.scale, wy * Math.sin(this.ea) + vz * Math.cos(this.ea)];
  }

  private fill(a: number[], b: number[], c: number[], r: number, g: number, bl: number): void {
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(this.h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((b[0]! - px) * (c[1]! - py) - (b[1]! - py) * (c[0]! - px)) / area;
        const w1 = ((c[0]! - px) * (a[1]! - py) - (c[1]! - py) * (a[0]! - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2]! + w1 * b[2]! + w2 * c[2]!;
        const i = y * this.w + x;
        if (z <= this.z[i]!) continue;
        this.z[i] = z;
        this.cv.px[i * 3] = r;
        this.cv.px[i * 3 + 1] = g;
        this.cv.px[i * 3 + 2] = bl;
      }
    }
  }
}

const lin = (hex: number): V => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

const BLUE = lin(0x2f6fdb);
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A man-high block for scale (1.75 m), at (x, z). */
function man(r: Raster, x: number, z: number): void {
  r.box({ x, z, w: 0.45, d: 0.28, rot: 0 }, 0, 1.45, lin(0x6a6a72));
  r.box({ x, z, w: 0.22, d: 0.22, rot: 0 }, 1.45, 1.75, lin(0xc9a27e));
}

function ring(age = 4): { w: World; city: City; pieces: Building[] } {
  const w = makeWorld(flat(600), 3);
  addCity(w, 0, 40, 40);
  addCity(w, 1, 560, 560);
  const city = addCity(w, 1, 300, 300, 0, false);
  city.level = 5;
  city.patriotAge = age;
  w.player(1).age = age;
  rich(w, 1);
  applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  return { w, city, pieces };
}

/**
 * Draw the ground, the standing fort pieces within `reach` m of (x, z) as plain boxes, the siege gear in `scene`
 * and the soldiers of `units`, from their instance data.
 */
function drawScene(r: Raster, scene: THREE.Scene, units: UnitRenderer, pieces: readonly Building[], x: number, z: number, reach: number): void {
  r.box({ x, z, w: 160, d: 160, rot: 0 }, 4.9, 5, lin(0x6f8a4a));
  for (const b of pieces) {
    if (b.state === 'razed' || Math.hypot(b.x - x, b.z - z) > reach) continue;
    r.box(b, 5, 5 + structureTop(b), b.type === 'tower' ? lin(0x9a968c) : b.type === 'gate' ? lin(0x6a5238) : lin(0x8a8880));
  }
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.visible && o.count > 0 && o.name.startsWith('siegeGear:')) r.instances(o);
  });
  const inner = units as unknown as { batchList: { mesh: THREE.InstancedMesh; count: number; data: Float32Array; geometry: THREE.BufferGeometry }[] };
  for (const b of inner.batchList) {
    const m = b.mesh.instanceMatrix.array;
    for (let i = 0; i < b.count; i++) {
      const o = i * SOLDIER_FLOATS + BONES_SIZE;
      const wv = b.data[o + 3]!;
      const g = Math.floor(wv * 0.5);
      r.soldier(b.geometry, b.data, i * SOLDIER_FLOATS, m.subarray(i * 16, i * 16 + 16), [b.data[o]!, b.data[o + 1]!, b.data[o + 2]!], wv - 2 * g, g);
    }
  }
}

describe.skipIf(OUT === '')('siege gear sheets', () => {
  it('draws a Conquer City order of an army with no engines as the sim runs it: on the march, at work, with its ladder up', () => {
    mkdirSync(OUT, { recursive: true });
    // The town of tests/sim/scenarioSiege16 (its "none / palisade" case): an England era 1 ring with arrow
    // towers, two bow squads on its west walls and a guard in the square.
    const w = makeWorld(flat(600), 21);
    addCity(w, 0, 40, 40);
    addCity(w, 1, 560, 560);
    const city = addCity(w, 1, 300, 300, 0, false);
    addBuilding(w, 'barracks', 1, city.id, 318, 296);
    addBuilding(w, 'market', 1, city.id, 284, 294);
    city.farmSlots = planFarmSlots(w, city);
    city.level = 5;
    city.patriotAge = 2;
    w.player(1).age = 2;
    rich(w, 1);
    applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
    const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
    for (const b of pieces) {
      b.state = 'done';
      b.progress = b.fort!.buildTime;
      b.integrity = b.maxIntegrity;
    }
    w.player(0).age = 3;
    w.step();
    const west = pieces.filter((p) => p.type === 'wall' && p.x < city.x - 10).sort((p, q) => p.z - q.z);
    const bows = [w.spawnSquad(1, 'en_saxon_archer', { x: city.x - 15, z: city.z - 8 }, -Math.PI / 2), w.spawnSquad(1, 'en_saxon_archer', { x: city.x - 15, z: city.z + 8 }, -Math.PI / 2)];
    w.issue({ kind: 'manWall', squadIds: [bows[0]!.id], building: west[Math.floor(west.length / 3)]!.id });
    w.issue({ kind: 'manWall', squadIds: [bows[1]!.id], building: west[Math.floor((2 * west.length) / 3)]!.id });
    w.spawnSquad(1, 'en_fyrd_spear', { x: city.x + 8, z: city.z }, -Math.PI / 2).stance = 'standGround';
    const types =['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_tachi_warrior', 'jp_tachi_warrior', 'jp_yumi_archer', 'jp_yumi_archer'];
    const squads = types.map((t, i) => w.spawnSquad(0, t, { x: 90 + Math.floor(i / 4) * 14, z: 300 + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
    w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((q) => q.id) });
    w.step();
    const army = w.armies[w.armies.length - 1]!;
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'conquer', city: city.id } });
    const scene = new THREE.Scene();
    const units = new UnitRenderer(scene, w);
    const gear = new SiegeGearRenderer(scene, w);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    camera.position.set(300, 500, 301);
    camera.lookAt(300, 0, 300);
    camera.updateMatrixWorld();
    const states = (units as unknown as { states: ({ work: number; wallIn: number; workKind: number } | undefined)[] }).states;
    const shots: string[] = [];
    const log: string[] = [];
    let label = '';
    let coverAt = -1;
    const snap = (name: string): void => {
      if (shots.includes(name)) return;
      shots.push(name);
      let cx = 0;
      let cz = 0;
      let n = 0;
      let sapping = 0;
      let hammering = 0;
      for (const sq of squads) {
        for (const so of sq.soldiers) {
          if (!so.alive) continue;
          cx += so.pos.x;
          cz += so.pos.z;
          n++;
          const a = states[so.id];
          if (a !== undefined && a.work > 0.5 && a.wallIn > 0.5) sapping++;
          else if (a !== undefined && a.work > 0.5) hammering++;
        }
      }
      cx /= Math.max(1, n);
      cz /= Math.max(1, n);
      log.push(`${name} t=${w.time.toFixed(0)}s label='${army.label}' men=${n} mantlets=${gear.drawnMantlets} ladders=${gear.drawnLadders} arrows=${gear.drawnArrows} sappers=${sapping} hammering=${hammering}`);
      const yaw = (Math.atan2(cx - city.x, cz - city.z) * 180) / Math.PI;
      const r = new Raster(1500, 900).view(750, 560, 26, yaw + 30, 40, [cx, 5, cz]);
      drawScene(r, scene, units, pieces, cx, cz, 70);
      r.cv.save(join(OUT, `live-${name}.png`));
    };
    for (let t = 0; t < 20 * 260; t++) {
      w.step();
      units.sync(1, SIM_DT, camera, 0);
      gear.sync(1, SIM_DT, camera, 0);
      if (army.label !== label) {
        label = army.label;
        log.push(`t=${w.time.toFixed(0)}s '${label}' mantlets=${gear.drawnMantlets}`);
      }
      // The mantlets up and the foot on their way to the walls (3 s after the first were stood up).
      if (gear.drawnMantlets > 0 && coverAt < 0) coverAt = w.time;
      if (coverAt >= 0 && w.time > coverAt + 3) snap('1-advance');
      let sappers = 0;
      for (const sq of squads) for (const so of sq.soldiers) if (so.alive && (states[so.id]?.wallIn ?? 0) >= 1) sappers++;
      if (sappers >= 8) snap('2-sapping');
      if (gear.drawnLadders > 0 && squads.some((q) => gear.ladderRaise(q.id) >= 1)) snap('3-ladders');
      // Through the breach: the mantlets left behind fall.
      if (label.startsWith('Taking') || label.startsWith('Storming')) snap('4-storm');
      if (shots.length === 4) break;
    }
    writeFileSync(join(OUT, 'live-log.txt'), log.join('\n') + '\n');
  });

  it('draws the models: each from the front (the wall side), the back and the side, a man for scale', () => {
    mkdirSync(OUT, { recursive: true });
    const keys = SIEGE_GEAR_KEYS.filter((k) => k.startsWith('mantlet'));
    const cell = 330;
    const r = new Raster(cell * 3, 290 * keys.length + 300);
    keys.forEach((key, row) => {
      const m = buildSiegeGear(key);
      [35, 215, 100].forEach((yaw, i) => {
        r.view(cell * i + cell / 2, 290 * row + 250, 95, yaw, 12);
        r.mesh(m.geometry, IDENT, BLUE);
        man(r, 0.2, -0.9);
      });
    });
    // The ladder lying and leaning (72 degrees) by a 5 m wall, and a stuck arrow (enlarged).
    const ladder = buildSiegeGear('ladder');
    const y = 290 * keys.length + 270;
    r.view(180, y, 38, 60, 14);
    r.mesh(ladder.geometry, IDENT, BLUE);
    man(r, 0.9, 2);
    r.view(520, y, 38, 70, 10);
    const lean = (72 * Math.PI) / 180;
    r.mesh(ladder.geometry, [1, 0, 0, 0, 0, Math.cos(lean), -Math.sin(lean), 0, 0, Math.sin(lean), Math.cos(lean), 0, 0, 0, 0, 1], BLUE);
    r.box({ x: 0, z: 2.9, w: 4, d: 1.2, rot: 0 }, 0, 6.3, lin(0x8a8880));
    man(r, 1.1, -0.6);
    r.view(840, y - 60, 260, 60, 15);
    r.mesh(buildSiegeGear('arrow').geometry, IDENT, BLUE);
    r.cv.save(join(OUT, 'gear-models.png'));
  });

  it('draws a siege scene from the renderers: mantlets, sappers at the wall, an improvised ladder, a suppressed tower', () => {
    mkdirSync(OUT, { recursive: true });
    const { w, city, pieces } = ring();
    w.player(0).age = 3;
    const walls = pieces.filter((p) => p.type === 'wall').sort((a, b) => b.w - a.w);
    const wall = walls[0]!;
    const tower = pieces.filter((p) => p.type === 'tower').sort((a, b) => Math.hypot(a.x - wall.x, a.z - wall.z) - Math.hypot(b.x - wall.x, b.z - wall.z))[0]!;
    const c = Math.cos(wall.rot);
    const s = Math.sin(wall.rot);
    let nx = s;
    let nz = c;
    if (nx * (wall.x - city.x) + nz * (wall.z - city.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const place = (type: string, along: number, off: number, target: boolean): Squad => {
      const fx = wall.x + nx * wall.d * 0.5 + c * along;
      const fz = wall.z + nz * wall.d * 0.5 - s * along;
      const sq = w.spawnSquad(0, type, { x: fx + nx * 14, z: fz + nz * 14 }, Math.atan2(-nx, -nz));
      let near = Infinity;
      for (const so of sq.soldiers) near = Math.min(near, footprintDistance(wall, so.pos.x, so.pos.z));
      for (const so of sq.soldiers) {
        so.pos.x -= nx * (near - off);
        so.pos.z -= nz * (near - off);
        so.prevPos.x = so.pos.x;
        so.prevPos.z = so.pos.z;
      }
      sq.anchor.x -= nx * (near - off);
      sq.anchor.z -= nz * (near - off);
      if (target) sq.targetBuilding = wall.id;
      return sq;
    };
    const sappers = place('jp_yari_ashigaru', -wall.w * 0.2, 3, true);
    const swords = place('jp_tachi_warrior', wall.w * 0.3, 3, true);
    const bows = place('jp_yumi_archer', 0, 22, false);
    raiseLadder(w, swords, wall);
    const scene = new THREE.Scene();
    const units = new UnitRenderer(scene, w);
    const gear = new SiegeGearRenderer(scene, w);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(wall.x + nx * 60, 50, wall.z + nz * 60);
    camera.lookAt(wall.x, 5, wall.z);
    camera.updateMatrixWorld();
    for (let f = 0; f < 240; f++) {
      if (f % 3 === 0) {
        w.tick++;
        w.time += SIM_DT;
        for (const sq of [sappers, swords, bows]) setMantlets(w, sq, city.x, city.z);
        if (f % 30 === 0) for (let i = 0; i < 12; i++) hitStructure(w, tower, 0, 'arrow', 0, tower.x, 3, tower.z);
      }
      units.sync((f % 3) / 3, 1 / 60, camera, 0);
      gear.sync((f % 3) / 3, 1 / 60, camera, 0);
    }
    const draw = (r: Raster, reach: number): void => drawScene(r, scene, units, pieces, wall.x, wall.z, reach);
    const out = (Math.atan2(nx, nz) * 180) / Math.PI;
    // The play view: from outside and above. Then close in on the wall alone, from both sides along it.
    const far = new Raster(1500, 900).view(750, 520, 24, out + 25, 42, [wall.x + nx * 8, 5, wall.z + nz * 8]);
    draw(far, 60);
    far.cv.save(join(OUT, 'siege-scene.png'));
    const closeA = new Raster(1500, 900).view(750, 700, 70, out + 40, 24, [wall.x + nx * 3, 5, wall.z + nz * 3]);
    draw(closeA, 1);
    closeA.cv.save(join(OUT, 'siege-close.png'));
    const closeB = new Raster(1500, 900).view(750, 700, 70, out - 55, 30, [wall.x + nx * 3, 5, wall.z + nz * 3]);
    draw(closeB, 1);
    closeB.cv.save(join(OUT, 'siege-close2.png'));
  });

  it('draws a suppressed tower of every nation and era with the arrows the renderer sticks in it', () => {
    mkdirSync(OUT, { recursive: true });
    const nations: NationId[] = ['japan', 'egypt', 'england', 'rome'];
    const players: PlayerInfo[] = nations.map((nation, id) => ({ id, name: nation, nation, color: 0x2f6fdb, isHuman: id === 0 }));
    const w = new World(flat(600), { players, seed: 2 });
    const city = addCity(w, 0, 300, 20);
    const towers: { b: Building; model: PieceModel }[] = [];
    nations.forEach((nation, row) => {
      for (let era = 1; era <= 4; era++) {
        const l = lookOf(nation, era);
        const b: Building = {
          id: w.newBuildingId(),
          type: 'tower',
          owner: row,
          city: city.id,
          x: 150 + era * 60,
          z: 150 + row * 60,
          rot: 0,
          state: 'done',
          progress: 1,
          integrity: 1000,
          maxIntegrity: 1000,
          resource: null,
          workers: [],
          queue: [],
          repeat: null,
          rally: null,
          research: null,
          era,
          ...structureDefaults('tower'),
          w: l.towerS,
          d: l.towerS,
          fort: { ring: 1, layout: 'tight', era, material: l.material, buildTime: 1, paid: {}, weapon: null, height: l.towerH },
        };
        w.addBuilding(b);
        towers.push({ b, model: buildPieceModel('tower', nation, era, 0, Variant.Whole) });
      }
    });
    const scene = new THREE.Scene();
    const gear = new SiegeGearRenderer(scene, w);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    camera.position.set(300, 700, 301);
    camera.lookAt(300, 0, 300);
    camera.updateMatrixWorld();
    for (const { b } of towers) {
      w.events.push({ kind: 'impact', projectile: 1, projectileKind: 'arrow', target: -1, result: 'miss', x: b.x, y: 9, z: b.z }, w.tick);
      for (let i = 0; i < 40; i++) hitStructure(w, b, 0, 'arrow', 0, b.x, 9, b.z);
    }
    gear.sync(0, 1 / 60, camera, 0);
    const arrows: THREE.InstancedMesh[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh && o.visible && o.count > 0 && o.name === 'siegeGear:arrow') arrows.push(o);
    });
    // Two sheets of two nations each (Japan and Egypt, England and Rome), eras 1 to 4 left to right.
    const cell = 400;
    const rowH = 450;
    for (let half = 0; half < 2; half++) {
      const r = new Raster(cell * 4, rowH * 2);
      towers.slice(half * 8, half * 8 + 8).forEach(({ b, model }, i) => {
        // Seen from outside the city (the towers look away from it, to +z), a little from the side and above.
        r.view(cell * (i % 4) + cell / 2, rowH * Math.floor(i / 4) + rowH - 30, 290 / Math.max(6, model.top), 28, 16, [b.x, 5, b.z]);
        r.mesh(model.geometry, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, b.x, 5, b.z, 1], BLUE);
        for (const a of arrows) r.instances(a, (x, z) => Math.hypot(x - b.x, z - b.z) < 12);
      });
      r.cv.save(join(OUT, half === 0 ? 'tower-arrows-jp-eg.png' : 'tower-arrows-en-ro.png'));
    }
    gear.dispose();
  });
});
