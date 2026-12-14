// Siege gear and siege work as drawn and heard (play-test round 16, siegelook): mantlets stand in front of a
// covered squad, face the city, follow it and fall when the cover ends; a foot squad's improvised ladder
// leans on its wall piece; a suppressed tower shows arrows by its suppression; sappers step in to the foot
// of their wall piece and strike it on the sapper's beat, ladder makers hammer; and the blows raise chips
// and sound by what they strike. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CampaignAudio, SIEGE_STROKE_SOUND, type SoundSink } from '../../src/audio/campaignAudio';
import { angleDiff } from '../../src/core/math';
import { Rng } from '../../src/core/rng';
import { ArmyEffects } from '../../src/render/effects/ArmyEffects';
import { Debris } from '../../src/render/effects/Debris';
import { FogFilter } from '../../src/render/effects/fog';
import { MAKING_LADDERS, SAP_FOOT, SAP_REACH, sapStepsOf, sapStrike, type SiegeStroke, SiegeWorkScan } from '../../src/render/effects/siegeWork';
import { drawnOverLadder, type WalkPoint } from '../../src/render/forts/wallWalks';
import { nearestOnFootprint } from '../../src/render/effects/workSites';
import { LADDERS_PER_PIECE, MANTLET_AHEAD, MANTLET_CAP, MEN_PER_MANTLET, SiegeGearRenderer, TOWER_ARROWS } from '../../src/render/fieldworks/SiegeGearRenderer';
import { buildSiegeGear, LADDER_BASE, MANTLET_H, MANTLET_W, mantletKey, SIEGE_GEAR_KEYS } from '../../src/render/fieldworks/siegeGear';
import { squadVisibility } from '../../src/render/fog/visibility';
import { Work } from '../../src/render/units/anim/clipsWork';
import type { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { workTime } from '../../src/render/units/anim/WorkLayer';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { beatPeriod } from '../../src/render/workBeat';
import { dropLadderOf, raiseLadder } from '../../src/sim/combat/ladders';
import { MANTLET_HOLD, setMantlets, towerSuppression } from '../../src/sim/combat/siegeCover';
import { footprintDistance, hitStructure, structureTop } from '../../src/sim/combat/structureHits';
import { applyFortCommand } from '../../src/sim/forts';
import type { Building, City, Squad } from '../../src/sim/types';
import { SIM_DT, type World } from '../../src/sim/World';
import { addCity, flat, makeWorld, rich } from '../sim/fortsHelpers';

const SIZE = 600;
const GROUND = 5;

/** A town of player 1 at (300, 300) in a finished stone ring with towers, player 0 outside it. */
function ring(): { w: World; city: City; pieces: Building[] } {
  const age = 4;
  const w = makeWorld(flat(SIZE), 3);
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

/** A camera high above the map centre that sees all of it. */
function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

/** Visible instanced meshes of the gear renderer, by gear key. */
function meshes(scene: THREE.Scene): Map<string, THREE.InstancedMesh> {
  const out = new Map<string, THREE.InstancedMesh>();
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.visible && o.count > 0 && o.name.startsWith('siegeGear:')) out.set(o.name.replace('siegeGear:', ''), o);
  });
  return out;
}

/**
 * Run `frames` render frames at 60 fps with the clock ticking at 20 Hz (no sim step: the tests move the
 * squads themselves); `tick` runs on every tick (the army brain's part: renewing mantlets).
 */
function frames(w: World, r: { sync(alpha: number, dt: number, cam: THREE.Camera, st: number): void }, cam: THREE.Camera, n: number, tick?: () => void, each?: () => void): void {
  for (let f = 0; f < n; f++) {
    if (f % 3 === 0) {
      w.tick++;
      w.time += SIM_DT;
      tick?.();
    }
    r.sync((f % 3) / 3, 1 / 60, cam, 0);
    each?.();
  }
}

/** Move every man of `sq` (and its anchor) by (dx, dz), as one sim tick would. */
function shift(sq: Squad, dx: number, dz: number, jump = false): void {
  for (const so of sq.soldiers) {
    if (jump) {
      so.pos.x += dx;
      so.pos.z += dz;
      so.prevPos.x = so.pos.x;
      so.prevPos.z = so.pos.z;
    } else {
      so.prevPos.x = so.pos.x;
      so.prevPos.z = so.pos.z;
      so.pos.x += dx;
      so.pos.z += dz;
    }
  }
  sq.anchor.x += dx;
  sq.anchor.z += dz;
}

/** The outer long face of wall piece `b` (away from the city): its middle and the unit normal out of the city. */
function outerFace(b: Building, city: City): { x: number; z: number; nx: number; nz: number } {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  // Local +z in world space, turned to point away from the city.
  let nx = s;
  let nz = c;
  if (nx * (b.x - city.x) + nz * (b.z - city.z) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x: b.x + nx * b.d * 0.5, z: b.z + nz * b.d * 0.5, nx, nz };
}

/** A foot squad of player 0 standing before the outer face of `wall`, its first men `off` m from the footprint, attacking it. */
function atWall(w: World, type: string, wall: Building, city: City, off: number): Squad {
  const f = outerFace(wall, city);
  const sq = w.spawnSquad(0, type, { x: f.x + f.nx * 12, z: f.z + f.nz * 12 }, Math.atan2(-f.nx, -f.nz));
  let near = Infinity;
  for (const so of sq.soldiers) near = Math.min(near, footprintDistance(wall, so.pos.x, so.pos.z));
  shift(sq, -f.nx * (near - off), -f.nz * (near - off), true);
  sq.targetBuilding = wall.id;
  return sq;
}

const longWall = (pieces: Building[]): Building => pieces.filter((p) => p.type === 'wall').sort((a, b) => b.w - a.w)[0]!;

describe('siege gear models', () => {
  it('every model builds finite low poly geometry; mantlets and the ladder carry the player colour', () => {
    expect(SIEGE_GEAR_KEYS.length).toBe(5);
    for (const key of SIEGE_GEAR_KEYS) {
      const p = buildSiegeGear(key);
      const pos = p.geometry.getAttribute('position');
      const nor = p.geometry.getAttribute('normal');
      const info = p.geometry.getAttribute('bInfo');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), key).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i)), key).toBe(true);
      }
      expect(p.triangles, key).toBeGreaterThan(8);
      expect(p.triangles, key).toBeLessThan(480);
      let player = 0;
      for (let i = 0; i < info.count; i++) if (info.getX(i) > 0.5) player++;
      if (key === 'arrow') expect(player, key).toBe(0);
      else expect(player, key).toBeGreaterThanOrEqual(12);
      p.geometry.dispose();
    }
  });

  it('a mantlet is a board about 1.6 m wide and 1.7 m high that leans back on its props, in a look per age', () => {
    expect(mantletKey(1)).toBe('mantlet:wicker');
    expect(mantletKey(2)).toBe('mantlet:plank');
    expect(mantletKey(3)).toBe('mantlet:plank');
    expect(mantletKey(4)).toBe('mantlet:wheeled');
    expect(mantletKey(7)).toBe('mantlet:wheeled');
    for (const key of ['mantlet:wicker', 'mantlet:plank', 'mantlet:wheeled'] as const) {
      const p = buildSiegeGear(key);
      expect(p.max.x - p.min.x, key).toBeGreaterThan(MANTLET_W - 0.1);
      expect(p.max.x - p.min.x, key).toBeLessThan(MANTLET_W + 0.5);
      // Its top is near 1.7 m up its leaning face, so a little lower above the ground: taller than a man's shoulders.
      expect(p.max.y, key).toBeGreaterThan(1.5);
      expect(p.max.y, key).toBeLessThan(MANTLET_H + 0.1);
      // The props reach back (toward the men), nothing reaches far forward.
      expect(p.min.z, key).toBeLessThan(-0.9);
      expect(p.max.z, key).toBeLessThan(0.2);
      expect(p.min.y, key).toBeLessThan(0);
      p.geometry.dispose();
    }
    const l = buildSiegeGear('ladder');
    expect(l.max.z).toBeCloseTo(LADDER_BASE, 5);
    expect(l.max.x - l.min.x).toBeLessThan(0.7);
    l.geometry.dispose();
  });
});

describe('mantlets', () => {
  it('stand in a row in front of a covered squad, about one per 3 men, facing the city; a squad without cover has none', () => {
    const { w, city } = ring();
    w.player(0).age = 3;
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 200, z: 300 }, Math.PI / 2);
    const bare = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 200, z: 360 }, Math.PI / 2);
    const scene = new THREE.Scene();
    const r = new SiegeGearRenderer(scene, w);
    const cam = overview();
    frames(w, r, cam, 30);
    expect(r.drawnMantlets).toBe(0);
    expect(r.drawCalls).toBe(0);
    frames(w, r, cam, 90, () => setMantlets(w, sq, city.x, city.z));
    const info = r.info(sq.id)!;
    const men = sq.soldiers.filter((s) => s.alive);
    expect(info.want).toBeGreaterThanOrEqual(2);
    expect(info.want).toBeLessThanOrEqual(Math.min(MANTLET_CAP, Math.ceil(men.length / MEN_PER_MANTLET)));
    expect(info.drawn).toBe(info.want);
    expect(r.drawnMantlets).toBe(info.want);
    expect(r.info(bare.id)).toBeUndefined();
    for (const u of info.up) expect(u).toBe(1);
    // The city lies due east (+x): every mantlet stands ahead of every man, by about MANTLET_AHEAD at the front.
    const front = Math.max(...men.map((s) => s.pos.x));
    for (const x of info.x) {
      expect(x - front).toBeGreaterThan(MANTLET_AHEAD - 0.3);
      expect(x - front).toBeLessThan(MANTLET_AHEAD + 0.6);
    }
    // The row covers the squad's width (to within a board).
    const zs = men.map((s) => s.pos.z);
    expect(Math.min(...info.z)).toBeLessThan(Math.min(...zs) + MANTLET_W);
    expect(Math.max(...info.z)).toBeGreaterThan(Math.max(...zs) - MANTLET_W);
    // Drawn with the age's model (Medieval: planks), each board's face turned to the city and standing upright.
    const mesh = meshes(scene).get('mantlet:plank')!;
    expect(mesh.count).toBe(info.want);
    const m = new THREE.Matrix4();
    const zAxis = new THREE.Vector3();
    const yAxis = new THREE.Vector3();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      zAxis.setFromMatrixColumn(m, 2);
      yAxis.setFromMatrixColumn(m, 1);
      expect(Math.abs(angleDiff(Math.atan2(zAxis.x, zAxis.z), Math.PI / 2))).toBeLessThan(0.2);
      expect(yAxis.y).toBeGreaterThan(0.99);
      expect(m.elements[13]).toBeCloseTo(GROUND, 2);
    }
    r.dispose();
  });

  it('follow the squad as it advances, with no jumps', () => {
    const { w, city } = ring();
    const sq = w.spawnSquad(0, 'jp_tachi_warrior', { x: 180, z: 300 }, Math.PI / 2);
    const scene = new THREE.Scene();
    const r = new SiegeGearRenderer(scene, w);
    const cam = overview();
    const cover = (): void => setMantlets(w, sq, city.x, city.z);
    frames(w, r, cam, 60, cover);
    const before = r.info(sq.id)!;
    const x0 = before.x.reduce((a, b) => a + b, 0) / before.drawn;
    let last = before.x.slice();
    let worst = 0;
    // 2 m/s toward the city for 10 s.
    frames(
      w,
      r,
      cam,
      600,
      () => {
        cover();
        shift(sq, 2 * SIM_DT, 0);
      },
      () => {
        const now = r.info(sq.id)!.x;
        for (let i = 0; i < now.length && i < last.length; i++) worst = Math.max(worst, Math.abs(now[i]! - last[i]!));
        last = now.slice();
      },
    );
    for (const so of sq.soldiers) so.prevPos.x = so.pos.x;
    frames(w, r, cam, 60, cover);
    const after = r.info(sq.id)!;
    expect(after.drawn).toBe(before.drawn);
    const x1 = after.x.reduce((a, b) => a + b, 0) / after.drawn;
    expect(x1 - x0).toBeGreaterThan(19.5);
    expect(x1 - x0).toBeLessThan(20.5);
    // 2 m/s is 3.3 cm a frame: no mantlet ever moved more than a few times that in one frame.
    expect(worst).toBeLessThan(0.15);
    expect(worst).toBeGreaterThan(0.02);
    r.dispose();
  });

  it('fall back and sink away when the cover ends, and when the squad dies', () => {
    for (const how of ['lapse', 'dead'] as const) {
      const { w, city } = ring();
      const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 200, z: 300 }, Math.PI / 2);
      const scene = new THREE.Scene();
      const r = new SiegeGearRenderer(scene, w);
      const cam = overview();
      frames(w, r, cam, 60, () => setMantlets(w, sq, city.x, city.z));
      const n = r.drawnMantlets;
      expect(n, how).toBeGreaterThan(0);
      if (how === 'dead') sq.destroyed = true;
      // The brain stopped renewing: the cover lapses MANTLET_HOLD later (a dead squad's goes at once).
      frames(w, r, cam, how === 'dead' ? 30 : Math.round(MANTLET_HOLD * 60) + 30);
      const mid = r.info(sq.id)!;
      expect(mid.want, how).toBe(0);
      expect(mid.drawn, how).toBe(n);
      for (const u of mid.up) {
        expect(u, how).toBeGreaterThan(0);
        expect(u, how).toBeLessThan(1);
      }
      // Tipping back onto its props: its up axis leans away from the city (-x).
      const mesh = [...meshes(scene).values()][0]!;
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      const up = new THREE.Vector3().setFromMatrixColumn(m, 1);
      expect(up.x, how).toBeLessThan(-0.1);
      frames(w, r, cam, 150);
      expect(r.drawnMantlets, how).toBe(0);
      expect(r.info(sq.id), how).toBeUndefined();
      expect(r.drawCalls, how).toBe(0);
      r.dispose();
    }
  });

  it('a ladder crew gets one at each flank, clear of its ladder', () => {
    const { w, city } = ring();
    const sq = w.spawnSquad(0, 'eg_ladder_crew', { x: 200, z: 300 }, Math.PI / 2);
    expect(sq.gun).not.toBeNull();
    const r = new SiegeGearRenderer(new THREE.Scene(), w);
    frames(w, r, overview(), 90, () => setMantlets(w, sq, city.x, city.z));
    const info = r.info(sq.id)!;
    expect(info.drawn).toBe(2);
    const zs = sq.soldiers.filter((s) => s.alive).map((s) => s.pos.z);
    expect(Math.min(...info.z)).toBeLessThan(Math.min(...zs) - 0.8);
    expect(Math.max(...info.z)).toBeGreaterThan(Math.max(...zs) + 0.8);
    r.dispose();
  });

  it("an enemy squad's mantlets show only while the viewer sees the squad", () => {
    const { w } = ring();
    const sq = w.spawnSquad(1, 'en_billman', { x: 200, z: 300 }, Math.PI / 2);
    let sees = false;
    let version = 1;
    w.vision.squadVisible = () => sees;
    w.vision.version = () => version;
    const vis = squadVisibility(w);
    vis.viewer = 0;
    const r = new SiegeGearRenderer(new THREE.Scene(), w);
    const cam = overview();
    const cover = (): void => setMantlets(w, sq, 100, 300);
    frames(w, r, cam, 60, cover);
    expect(r.drawnMantlets).toBe(0);
    sees = true;
    version++;
    frames(w, r, cam, 60, cover);
    expect(r.drawnMantlets).toBeGreaterThan(0);
    // Out of sight again: gone at once, with no fall to read in the fog.
    sees = false;
    version++;
    frames(w, r, cam, 3, cover);
    expect(r.drawnMantlets).toBe(0);
    vis.viewer = -1;
    r.dispose();
  });

  it('16 covered squads cost one draw and at most 8 instances each; steady frames make nothing new', () => {
    const { w, city } = ring();
    const squads: Squad[] = [];
    for (let i = 0; i < 16; i++) squads.push(w.spawnSquad(0, i % 2 ? 'jp_yari_ashigaru' : 'jp_tachi_warrior', { x: 120 + (i % 4) * 30, z: 180 + Math.floor(i / 4) * 60 }, Math.PI / 2));
    const r = new SiegeGearRenderer(new THREE.Scene(), w);
    const cam = overview();
    const cover = (): void => {
      for (const sq of squads) setMantlets(w, sq, city.x, city.z);
    };
    frames(w, r, cam, 90, cover);
    expect(r.drawnMantlets).toBeGreaterThanOrEqual(16 * 2);
    expect(r.drawnMantlets).toBeLessThanOrEqual(16 * MANTLET_CAP);
    expect(r.drawCalls).toBe(1);
    const created = r.created;
    const drawn = r.drawnMantlets;
    frames(w, r, cam, 120, cover);
    expect(r.created).toBe(created);
    expect(r.drawnMantlets).toBe(drawn);
    // Strategic zoom hides them.
    r.sync(0, 1 / 60, cam, 1);
    expect(r.drawCalls).toBe(0);
    r.dispose();
  });

  it.skipIf(!process.env.PERF)('16 covered squads on the move sync in under 0.15 ms a frame', () => {
    // The best of three passes is the CPU cost (other processes on the machine only ever add to a pass).
    const pass = (): number => {
      const { w, city } = ring();
      const squads: Squad[] = [];
      for (let i = 0; i < 16; i++) squads.push(w.spawnSquad(0, i % 2 ? 'jp_yari_ashigaru' : 'jp_tachi_warrior', { x: 100 + (i % 4) * 30, z: 180 + Math.floor(i / 4) * 60 }, Math.PI / 2));
      const r = new SiegeGearRenderer(new THREE.Scene(), w);
      const cam = overview();
      const tick = (): void => {
        for (const sq of squads) {
          setMantlets(w, sq, city.x, city.z);
          shift(sq, 1.5 * SIM_DT, 0);
        }
      };
      frames(w, r, cam, 60, tick);
      const n = 600;
      let spent = 0;
      for (let f = 0; f < n; f++) {
        if (f % 3 === 0) {
          w.tick++;
          w.time += SIM_DT;
          tick();
        }
        const t0 = performance.now();
        r.sync((f % 3) / 3, 1 / 60, cam, 0);
        spent += performance.now() - t0;
      }
      expect(r.drawnMantlets).toBeGreaterThan(30);
      r.dispose();
      return spent / n;
    };
    expect(Math.min(pass(), pass(), pass())).toBeLessThan(0.15);
  });
});

describe('improvised ladders', () => {
  it("a foot squad's free ladder rises against its wall piece, leans over its top, and falls when the sim drops it", () => {
    const { w, city, pieces } = ring();
    const wall = longWall(pieces);
    const sq = atWall(w, 'jp_yari_ashigaru', wall, city, 3);
    expect(sq.gun).toBeNull();
    const scene = new THREE.Scene();
    const r = new SiegeGearRenderer(scene, w);
    const cam = overview();
    frames(w, r, cam, 10);
    expect(r.drawnLadders).toBe(0);
    expect(r.ladderRaise(sq.id)).toBe(-1);
    raiseLadder(w, sq, wall);
    frames(w, r, cam, 30);
    const part = r.ladderRaise(sq.id);
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(0.5);
    frames(w, r, cam, 180);
    expect(r.ladderRaise(sq.id)).toBe(1);
    expect(r.drawnLadders).toBeGreaterThanOrEqual(1);
    expect(r.drawnLadders).toBeLessThanOrEqual(LADDERS_PER_PIECE);
    const mesh = meshes(scene).get('ladder')!;
    const m = new THREE.Matrix4();
    const foot = new THREE.Vector3();
    const top = new THREE.Vector3();
    const f = outerFace(wall, city);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      foot.set(0, 0, 0).applyMatrix4(m);
      top.set(0, 0, LADDER_BASE).applyMatrix4(m);
      // The foot stands on the ground outside the wall, on the squad's side; the top rests just over the wall top, at its face.
      expect(foot.y - GROUND).toBeLessThan(0.2);
      const out = (foot.x - f.x) * f.nx + (foot.z - f.z) * f.nz;
      expect(out).toBeGreaterThan(0.8);
      expect(out).toBeLessThan(structureTop(wall) * 0.6);
      expect(top.y - GROUND).toBeGreaterThan(structureTop(wall));
      expect(top.y - GROUND).toBeLessThan(structureTop(wall) + 1.2);
      expect(footprintDistance(wall, top.x, top.z)).toBeLessThan(0.3);
    }
    // The climb: a man crossing the laddered piece is drawn up on its top (the unit renderer asks wallWalks), as with a bought ladder.
    const wp: WalkPoint = { x: 0, y: 0, z: 0, inX: 0, inZ: 0, off: 0 };
    expect(drawnOverLadder(w, wall.x, wall.z, wp) - GROUND).toBeGreaterThan(1.5);
    expect(drawnOverLadder(w, f.x + f.nx * 3, f.z + f.nz * 3, wp)).toBeCloseTo(GROUND, 5);
    dropLadderOf(w, sq);
    frames(w, r, cam, 30);
    expect(r.ladderRaise(sq.id)).toBeLessThan(1);
    expect(r.drawnLadders).toBeGreaterThan(0);
    frames(w, r, cam, 120);
    expect(r.ladderRaise(sq.id)).toBe(-1);
    expect(r.drawnLadders).toBe(0);
    r.dispose();
  });
});

describe('a suppressed tower', () => {
  it('shows arrows in its outer face by its suppression, none when it has none', () => {
    const { w, city, pieces } = ring();
    const tower = pieces.find((p) => p.type === 'tower')!;
    const scene = new THREE.Scene();
    const r = new SiegeGearRenderer(scene, w);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnArrows).toBe(0);
    // An arrow strikes its face, as the sim reports it (projectiles.ts: an impact on the face, then the hit).
    const arrow = (b: Building): void => {
      w.events.push({ kind: 'impact', projectile: 1, projectileKind: 'arrow', target: -1, result: 'miss', x: b.x + b.w * 0.5, y: GROUND + 3, z: b.z }, w.tick);
      hitStructure(w, b, 0, 'arrow', 0, b.x + b.w * 0.5, GROUND + 3, b.z);
    };
    // Bullets alone suppress a tower but leave no arrows in it.
    const other = pieces.filter((p) => p.type === 'tower')[1]!;
    for (let i = 0; i < 10; i++) hitStructure(w, other, 0, 'bullet', 0, other.x, 3, other.z);
    expect(towerSuppression(w, other)).toBeGreaterThan(0.2);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnArrows).toBe(0);
    w.time += 12;
    for (let i = 0; i < 10; i++) arrow(tower);
    const s = towerSuppression(w, tower);
    expect(s).toBeGreaterThan(0.2);
    r.sync(0, 1 / 60, cam, 0);
    const some = r.drawnArrows;
    expect(some).toBe(Math.round(s * TOWER_ARROWS));
    for (let i = 0; i < 40; i++) hitStructure(w, tower, 0, 'bullet', 0, tower.x, 3, tower.z);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnArrows).toBe(TOWER_ARROWS);
    expect(r.drawnArrows).toBeGreaterThan(some);
    // Every arrow sticks in the upper part of the tower, on the side away from the city, pointing in and down.
    const mesh = meshes(scene).get('arrow')!;
    const m = new THREE.Matrix4();
    const tip = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const top = structureTop(tower);
    let outer = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      tip.setFromMatrixPosition(m);
      dir.setFromMatrixColumn(m, 2);
      // The tip is in the tower (its footprint), not out past its corners.
      expect(footprintDistance(tower, tip.x, tip.z)).toBe(0);
      expect(Math.hypot(tip.x - tower.x, tip.z - tower.z)).toBeGreaterThan(Math.min(tower.w, tower.d) * 0.25);
      expect(tip.y - GROUND).toBeGreaterThan(top * 0.3);
      expect(tip.y - GROUND).toBeLessThan(top);
      if ((tip.x - tower.x) * (tower.x - city.x) + (tip.z - tower.z) * (tower.z - city.z) > 0) outer++;
      expect(dir.x * (tower.x - tip.x) + dir.z * (tower.z - tip.z)).toBeGreaterThan(0);
      expect(dir.y).toBeLessThan(0);
    }
    expect(outer).toBeGreaterThan(mesh.count / 2);
    // The suppression fades (round 16b, siege3: by a share of what is left, none after about 45 s): so do the arrows.
    w.time += 60;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnArrows).toBe(0);
    r.dispose();
  });
});

interface UnitScene {
  renderer: UnitRenderer;
  step: (frames: number, each?: () => void) => void;
  anim: (id: number) => SoldierAnim;
}

function unitScene(w: World, lookX: number, lookZ: number): UnitScene {
  const renderer = new UnitRenderer(new THREE.Scene(), w);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(lookX, 45, lookZ - 40);
  camera.lookAt(lookX, 5, lookZ);
  camera.updateMatrixWorld();
  let acc = 0;
  const step = (frames: number, each?: () => void): void => {
    for (let f = 0; f < frames; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT - 1e-9) {
        acc -= SIM_DT;
        w.tick++;
        w.time += SIM_DT;
        each?.();
      }
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
    }
  };
  const states = (renderer as unknown as { states: (SoldierAnim | undefined)[] }).states;
  return { renderer, step, anim: (id) => states[id]! };
}

describe('sapping and ladder making in the unit renderer', () => {
  it('the men at the foot of the wall piece step in to it, face it and strike it on the sapper beat; the rest stand', () => {
    const { w, city, pieces } = ring();
    const wall = longWall(pieces);
    const sq = atWall(w, 'jp_yari_ashigaru', wall, city, 3);
    const f = outerFace(wall, city);
    // Three men stand farther back, out of the piece's reach (a deeper block's rear rank).
    for (const so of sq.soldiers.slice(-3)) {
      so.pos.x += f.nx * 5;
      so.pos.z += f.nz * 5;
      so.prevPos.x = so.pos.x;
      so.prevPos.z = so.pos.z;
    }
    const { step, anim, renderer } = unitScene(w, wall.x, wall.z);
    step(180);
    // The selection rings ask where the sappers are drawn.
    const steps = sapStepsOf(w)!;
    const at = { x: 0, z: 0 };
    for (const so of sq.soldiers) {
      const a = anim(so.id);
      expect(steps(so.id, at)).toBe(a.wallIn > 0);
      if (a.wallIn > 0) expect(Math.hypot(so.pos.x + at.x - a.rx, so.pos.z + at.z - a.rz)).toBeLessThan(0.01);
    }
    let sappers = 0;
    let others = 0;
    for (const so of sq.soldiers) {
      const a = anim(so.id);
      const d = footprintDistance(wall, so.pos.x, so.pos.z);
      if (d <= SAP_REACH) {
        sappers++;
        expect(a.workKind).toBe(Work.Chop);
        expect(a.work).toBeGreaterThan(0.9);
        expect(a.workClip).toBe(a.set!.work!.chop);
        expect(a.workClip!.name.startsWith('field.')).toBe(true);
        expect(a.wallIn).toBe(1);
        // Drawn at the foot of the wall, well in from where the sim has him, turned to face it.
        const drawn = footprintDistance(wall, a.rx, a.rz);
        expect(drawn).toBeGreaterThan(SAP_FOOT - 0.1);
        expect(drawn).toBeLessThan(d - 1.2);
        expect(drawn).toBeLessThan(2.2);
        const to = { x: 0, z: 0 };
        const way = nearestOnFootprint(wall, so.pos.x, so.pos.z, to) ? Math.atan2(to.x - so.pos.x, to.z - so.pos.z) : Math.atan2(-f.nx, -f.nz);
        expect(Math.abs(angleDiff(Math.atan2(a.rs, a.rc), way))).toBeLessThan(0.15);
      } else {
        others++;
        expect(a.workKind).toBe(Work.None);
        expect(a.wallIn).toBe(0);
        expect(Math.hypot(a.rx - so.pos.x, a.rz - so.pos.z)).toBeLessThan(0.01);
      }
    }
    expect(sappers).toBeGreaterThan(3);
    expect(others).toBeGreaterThan(0);
    // A torch throw: he stays at the wall's foot, and swings again after it.
    const thrower = sq.soldiers.find((so) => footprintDistance(wall, so.pos.x, so.pos.z) <= SAP_REACH)!;
    thrower.action = 'torch';
    thrower.actionStart = w.time;
    thrower.actionDur = 0.9;
    step(40);
    expect(anim(thrower.id).wallIn).toBe(1);
    expect(anim(thrower.id).work).toBeLessThan(0.2);
    thrower.action = 'none';
    step(90);
    expect(anim(thrower.id).work).toBeGreaterThan(0.9);
    // The order ends: they step back to their places and the clip fades.
    sq.targetBuilding = -1;
    step(150);
    for (const so of sq.soldiers) {
      const a = anim(so.id);
      expect(a.wallIn).toBe(0);
      expect(a.work).toBe(0);
      expect(Math.hypot(a.rx - so.pos.x, a.rz - so.pos.z)).toBeLessThan(0.01);
      expect(steps(so.id, at)).toBe(false);
    }
    renderer.dispose();
    expect(sapStepsOf(w)).toBeUndefined();
  });

  it("while their army makes ladders the foot hammer on the mallet's beat; archers and squads of other armies do not", () => {
    const { w } = ring();
    const foot = w.spawnSquad(0, 'jp_tachi_warrior', { x: 150, z: 300 }, Math.PI / 2);
    const bows = w.spawnSquad(0, 'jp_yumi_archer', { x: 150, z: 330 }, Math.PI / 2);
    const idle = w.spawnSquad(0, 'jp_tachi_warrior', { x: 150, z: 270 }, Math.PI / 2);
    w.issue({ kind: 'createArmy', player: 0, squadIds: [foot.id, bows.id] });
    w.step();
    const army = w.armies[w.armies.length - 1]!;
    expect(foot.army).toBe(army.id);
    army.label = MAKING_LADDERS;
    const { step, anim } = unitScene(w, 150, 300);
    step(150);
    for (const so of foot.soldiers) {
      const a = anim(so.id);
      expect(a.workKind).toBe(Work.Hammer);
      expect(a.work).toBeGreaterThan(0.9);
      expect(a.wallIn).toBe(0);
    }
    for (const so of [...bows.soldiers, ...idle.soldiers]) expect(anim(so.id).workKind).toBe(Work.None);
    army.label = 'Sapping the wall';
    step(120);
    for (const so of foot.soldiers) expect(anim(so.id).work).toBe(0);
  });
});

describe('siege work seen and heard', () => {
  it('each blow falls as the clip strikes, at the foot of the wall, as stone or wood by the piece; ladder makers strike before them', () => {
    for (const want of ['stone', 'wood'] as const) {
      const { w, city, pieces } = ring();
      const wall = longWall(pieces);
      // A palisade piece for the wooden case (the ring's own walls are stone).
      wall.fort!.material = want;
      const sq = atWall(w, 'jp_yari_ashigaru', wall, city, 3);
      const { step, anim } = unitScene(w, wall.x, wall.z);
      step(180);
      const scan = new SiegeWorkScan(w);
      let last = w.time;
      let strokes = 0;
      let atFace = 0;
      for (let f = 0; f < 600; f++) {
        step(1);
        const t = w.time;
        scan.scan(last, t, wall.x, wall.z, 100, (stroke, x, z, dx, dz, by) => {
          expect(stroke).toBe(want);
          expect(by).toBe(sq);
          // At the foot of the wall (the front rank's blows right at its face).
          expect(footprintDistance(wall, x, z)).toBeLessThan(1.3);
          if (footprintDistance(wall, x, z) < 0.3) atFace++;
          expect(Math.hypot(dx, dz)).toBeCloseTo(1, 5);
          // The striker: the man whose blow, in front of where he is drawn, lands here.
          const miss = (s: Squad['soldiers'][number]): number => {
            const k = sapStrike(footprintDistance(wall, s.pos.x, s.pos.z));
            return Math.hypot(s.pos.x + dx * k - x, s.pos.z + dz * k - z);
          };
          const so = sq.soldiers.reduce((best, s) => (miss(s) < miss(best) ? s : best));
          expect(miss(so)).toBeLessThan(0.05);
          const a = anim(so.id);
          // The blow lands in front of the man as he is drawn.
          const reach = Math.hypot(x - a.rx, z - a.rz);
          expect(reach).toBeGreaterThan(0.3);
          expect(reach).toBeLessThan(0.8);
          const c = a.workClip!;
          // The clip has just passed its blow: by at most one tick of clip time.
          const ct = workTime(a, t);
          const tick = (SIM_DT * c.dur) / beatPeriod('chop', a.beatKey);
          expect(ct).toBeGreaterThanOrEqual(c.hit - 1e-6);
          expect(ct).toBeLessThanOrEqual(c.hit + tick + 1e-6);
          strokes++;
        });
        last = t;
      }
      expect(strokes, want).toBeGreaterThan(20);
      expect(atFace, want).toBeGreaterThan(8);
    }
  });

  it('the effects throw chips and dust for them and for a suppressed tower, and the audio plays a clink, a chop or a hammer blow', () => {
    const { w, city, pieces } = ring();
    const wall = longWall(pieces);
    const makers = w.spawnSquad(0, 'jp_tachi_warrior', { x: wall.x + (wall.x - city.x) * 0.5, z: wall.z + (wall.z - city.z) * 0.5 }, 0);
    w.issue({ kind: 'createArmy', player: 0, squadIds: [makers.id] });
    w.step();
    w.armies[w.armies.length - 1]!.label = MAKING_LADDERS;
    atWall(w, 'jp_yari_ashigaru', wall, city, 3);
    // Effects.
    const rng = new Rng(5);
    const bits = new Debris(new THREE.Scene(), 512, rng);
    const fx = new ArmyEffects(w, rng, bits, new FogFilter(w, 0));
    // Audio.
    const heard = new Map<number, number>();
    const sink: SoundSink = {
      at: () => undefined,
      ui: () => undefined,
      beat: (sound) => {
        heard.set(sound, (heard.get(sound) ?? 0) + 1);
      },
    };
    const audio = new CampaignAudio(w, 0, new FogFilter(w, 0), sink);
    let t0 = w.time;
    for (let f = 0; f < 300; f++) {
      w.tick++;
      w.time += SIM_DT;
      fx.update(SIM_DT, wall.x, wall.z, 0, w.time);
      audio.watch(t0, w.time, wall.x, wall.z, 60);
      t0 = w.time;
    }
    const stone: SiegeStroke = 'stone';
    expect(heard.get(SIEGE_STROKE_SOUND[stone])!).toBeGreaterThan(10);
    expect(heard.get(SIEGE_STROKE_SOUND.ladder)!).toBeGreaterThan(10);
    expect(heard.get(SIEGE_STROKE_SOUND.wood)).toBeUndefined();
    expect(bits.count + fx.smoke.count).toBeGreaterThan(5);
  });

  it('a suppressed tower throws dust and chips off its top, none without suppression', () => {
    const { w, pieces } = ring();
    const tower = pieces.find((p) => p.type === 'tower')!;
    const rng = new Rng(7);
    const bits = new Debris(new THREE.Scene(), 64, rng);
    const fx = new ArmyEffects(w, rng, bits, new FogFilter(w, -1));
    for (let f = 0; f < 60; f++) fx.update(1 / 60, tower.x, tower.z, 0, w.time);
    expect(fx.smoke.count).toBe(0);
    expect(bits.count).toBe(0);
    for (let i = 0; i < 40; i++) hitStructure(w, tower, 0, 'bullet', 0, tower.x, 3, tower.z);
    for (let f = 0; f < 60; f++) fx.update(1 / 60, tower.x, tower.z, 0, w.time);
    expect(fx.smoke.count).toBeGreaterThan(1);
    expect(bits.count).toBeGreaterThan(1);
  });
});
