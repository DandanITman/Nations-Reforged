// Carts and civil units in the unit renderer (docs/TECH.md section 22.4): cart models, the draft
// animal's walk with planted hooves, rolling wheels, wrecks; and the renderer driving work clips,
// tools, seated drivers and wrecks from the sim's squads and buildings.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { Work } from '../../src/render/units/anim/clipsWork';
import type { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { RigidPaint } from '../../src/render/units/mount/rigidMaterial';
import { buildCart } from '../../src/render/units/cart/cartModel';
import { CartPoser, CartState } from '../../src/render/units/cart/cartPose';
import { CartRenderer } from '../../src/render/units/cart/CartRenderer';
import { CB, LEG_LOWER, legPair, MULE, OX, WHEEL_R } from '../../src/render/units/cart/cartRig';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { Bone, GRIP, MAT_SIZE } from '../../src/render/units/rig';
import { AXE_LEN, HOE_LEN, PICK_LEN } from '../../src/render/units/visuals/civilGear';
import { ToolGroup } from '../../src/render/units/visuals/types';
import type { Building } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { structureDefaults } from '../../src/sim/structures';

const NATIONS = ['japan', 'egypt', 'england', 'rome'] as const;
const KINDS = ['supply', 'caravan'] as const;

const allFinite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i]!)) return false;
  return true;
};

/** Model-space hoof contact (bottom of the lower leg) of `leg`. */
function hoof(st: CartState, leg: number, knee: number): [number, number, number] {
  const m = st.bones;
  const o = LEG_LOWER[leg]! * 12;
  return [m[o + 1]! * -knee + m[o + 3]!, m[o + 5]! * -knee + m[o + 7]!, m[o + 9]! * -knee + m[o + 11]!];
}

describe('cart models', () => {
  for (const n of NATIONS) {
    for (const k of KINDS) {
      it(`${n} ${k} builds finite with its animal, coat and the player colour`, () => {
        const m = buildCart(n, k);
        expect(m.draft).toBe(n === 'england' || n === 'rome' ? OX : MULE);
        const pos = m.built.geometry.getAttribute('position');
        const rw = m.built.geometry.getAttribute('rwPart');
        for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        const paints = new Map<number, number>();
        for (let i = 0; i < rw.count; i += 3) paints.set(Math.round(rw.getY(i)), (paints.get(Math.round(rw.getY(i))) ?? 0) + 1);
        expect(paints.get(RigidPaint.Player) ?? 0).toBeGreaterThan(10);
        expect(paints.get(RigidPaint.Coat) ?? 0).toBeGreaterThan(50);
        expect(paints.get(RigidPaint.Points) ?? 0).toBeGreaterThan(20);
        expect(m.built.triangles).toBeLessThan(4000);
        expect(m.radius).toBeGreaterThan(2);
        expect(m.radius).toBeLessThan(3.5);
      });
    }
  }
});

describe('cart posing', () => {
  for (const speed of [0.8, 1.3, 2.2]) {
    it(`the animal's planted hooves hold still at ${speed} m/s, and nothing is NaN`, () => {
      for (const n of ['japan', 'england'] as const) {
        const m = buildCart(n, 'supply');
        const poser = new CartPoser();
        const st = new CartState(4);
        const dt = 1 / 60;
        let z = 0;
        const prev: ([number, number, number] | null)[] = [null, null, null, null];
        let worst = 0;
        let contacts = 0;
        for (let f = 0; f < 600; f++) {
          z += speed * dt;
          poser.input.set([0, 0, z, 0, speed, z, dt]);
          poser.step(st, m, null);
          expect(allFinite(st.bones)).toBe(true);
          if (f < 240) continue;
          for (let leg = 0; leg < 4; leg++) {
            const h = hoof(st, leg, legPair(m.draft, leg).knee);
            const world: [number, number, number] = [h[0], h[1], z + h[2]];
            const p = prev[leg];
            if (p !== null && p[1] < 0.001 && world[1] < 0.001) {
              worst = Math.max(worst, Math.hypot(world[0] - p[0], world[2] - p[2]));
              contacts++;
            }
            prev[leg] = world;
          }
        }
        expect(contacts).toBeGreaterThan(500);
        expect(worst).toBeLessThan(0.002);
      }
    });
  }

  it('wheels roll one turn per circumference and counter-rotate turning on the spot', () => {
    const m = buildCart('egypt', 'caravan');
    const poser = new CartPoser();
    const st = new CartState(8);
    poser.input.set([0, 0, 0, 0, 0, 0, 1 / 60]);
    poser.step(st, m, null);
    const dist = 2 * Math.PI * WHEEL_R;
    for (let f = 1; f <= 60; f++) {
      const z = (dist * f) / 60;
      poser.input.set([0, 0, z, 0, dist, z, 1 / 60]);
      poser.step(st, m, null);
    }
    expect(st.wheelL).toBeCloseTo(2 * Math.PI, 3);
    expect(st.wheelR).toBeCloseTo(2 * Math.PI, 3);
    const l0 = st.wheelL;
    const r0 = st.wheelR;
    for (let f = 1; f <= 30; f++) {
      poser.input.set([0, 0, dist, f * 0.05, 0, dist, 1 / 60]);
      poser.step(st, m, null);
    }
    expect(st.wheelL - l0).toBeLessThan(-0.5);
    expect(st.wheelR - r0).toBeGreaterThan(0.5);
    // The animal steps while the cart turns.
    expect(st.move).toBeGreaterThan(0.5);
  });

  it('a wreck tips over, sheds a wheel flat on the ground and lays the animal on its side', () => {
    for (const n of NATIONS) {
      const m = buildCart(n, 'caravan');
      const poser = new CartPoser();
      const st = new CartState(12);
      poser.input.set([0, 0, 0, 0, 1, 0, 1 / 60]);
      poser.step(st, m, null);
      st.wreck = true;
      for (const age of [0, 0.3, 0.6, 2]) {
        st.age = age;
        poser.poseWreck(st, m);
        expect(allFinite(st.bones)).toBe(true);
      }
      const lost = (st.side > 0 ? CB.WheelL : CB.WheelR) * 12;
      // The wheel's axle (its x axis) now points up: it lies flat.
      expect(Math.abs(st.bones[lost + 4]!)).toBeGreaterThan(0.95);
      expect(st.bones[lost + 7]!).toBeLessThan(0.15);
      // The animal's barrel rests low, rolled onto its side.
      const body = CB.Body * 12;
      expect(st.bones[body + 7]!).toBeLessThan(m.draft.lieY + 0.05);
      expect(Math.abs(st.bones[body + 4]!)).toBeGreaterThan(0.9);
    }
  });
});

describe('cart renderer', () => {
  it('draws carts, leaves wrecks for 60 s, then sinks them away; strategic zoom hides them', () => {
    const scene = new THREE.Scene();
    const map = flatMap(200);
    const carts = new CartRenderer(scene, map);
    const color = new THREE.Color(0x2f6fdb);
    const frame = (st = 0): void => {
      carts.begin(1 / 30, st);
      carts.add(1, 50, 5, 50, 0, 1.2, 0, color, 'japan', 'supply');
      carts.add(2, 60, 5, 50, 1, 1.2, 0, color, 'england', 'caravan');
      carts.commit(null);
    };
    frame();
    expect(carts.stats.carts).toBe(2);
    expect(carts.stats.drawCalls).toBe(2);
    carts.wreckAt(3, 70, 5, 70, 0, color, 'egypt', 'caravan');
    carts.wreckAt(3, 70, 5, 70, 0, color, 'egypt', 'caravan');
    frame();
    expect(carts.stats.wrecks).toBe(1);
    expect(carts.stats.drawCalls).toBe(3);
    for (let f = 0; f < 30 * 62; f++) frame();
    expect(carts.stats.wrecks).toBe(1);
    for (let f = 0; f < 30 * 2; f++) frame();
    expect(carts.stats.wrecks).toBe(0);
    frame(1);
    expect(carts.stats.drawCalls).toBe(0);
    carts.dispose();
  });
});

/** A world with civil units on a flat map and a camera looking at them. */
function town(far = false): { world: World; renderer: UnitRenderer; step: (frames: number) => void; addBuilding: (type: BuildingTypeId, x: number, z: number) => Building } {
  const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
  const renderer = new UnitRenderer(new THREE.Scene(), world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  // Near: everyone within the full-pose band. Far: a normal RTS view over a town.
  if (far) camera.position.set(140, 90, 40);
  else camera.position.set(140, 40, 100);
  camera.lookAt(140, 5, 140);
  camera.updateMatrixWorld();
  let acc = 0;
  const step = (frames: number): void => {
    for (let f = 0; f < frames; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT) {
        acc -= SIM_DT;
        world.tick++;
        world.time += SIM_DT;
        for (const sq of world.squads) {
          for (const so of sq.soldiers) {
            so.prevPos.x = so.pos.x;
            so.prevPos.z = so.pos.z;
            so.prevFacing = so.facing;
          }
        }
      }
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
    }
  };
  const addBuilding = (type: BuildingTypeId, x: number, z: number): Building => {
    const b: Building = {
      id: world.newBuildingId(),
      type,
      owner: 0,
      city: -1,
      x,
      z,
      rot: 0,
      state: 'done',
      progress: 0,
      integrity: 500,
      maxIntegrity: 500,
      resource: null,
      workers: [],
      queue: [],
      repeat: null,
      rally: null,
      research: null,
      era: 1,
    ...structureDefaults(type),
    };
    world.addBuilding(b);
    return b;
  };
  return { world, renderer, step, addBuilding };
}

type Internals = { states: (SoldierAnim | undefined)[] };

describe('unit renderer with civil units', () => {
  it('plays work clips at buildings, swaps tools by job and turns workers to face their building', () => {
    const { world, renderer, step, addBuilding } = town();
    const farm = addBuilding('farm', 140, 140);
    const camp = addBuilding('woodcutter', 150, 140);
    const site = addBuilding('barracks', 130, 150);
    site.state = 'site';
    const farmer = world.spawnSquad(0, 'jp_citizen', { x: 141, z: 141 }, 0);
    const cutter = world.spawnSquad(0, 'en_citizen', { x: 145, z: 140 }, 0);
    const builder = world.spawnSquad(1, 'eg_citizen', { x: 134, z: 146 }, 0);
    const idle = world.spawnSquad(0, 'jp_citizen', { x: 145, z: 130 }, 0);
    const scholarUni = addBuilding('university', 160, 160);
    const scholar = world.spawnSquad(0, 'en_scholar', { x: 158, z: 152 }, 0);
    farmer.job = { kind: 'gather', building: farm.id };
    cutter.job = { kind: 'gather', building: camp.id };
    builder.job = { kind: 'build', building: site.id };
    scholar.job = { kind: 'gather', building: scholarUni.id };
    // A 10 m wall piece along x (its own footprint size), its builder 1.5 m in front of one end.
    const wall = addBuilding('wall', 110, 140);
    wall.w = 10;
    wall.d = 2;
    wall.state = 'site';
    const waller = world.spawnSquad(0, 'en_citizen', { x: 114, z: 137.5 }, 0);
    waller.job = { kind: 'build', building: wall.id };
    step(150);
    const inner = renderer as unknown as Internals;
    const st = (sq: (typeof world.squads)[number]): SoldierAnim => inner.states[sq.soldiers[0]!.id]!;
    expect(st(farmer).workKind).toBe(Work.Hoe);
    expect(st(farmer).tool).toBe(ToolGroup.Hoe);
    expect(st(farmer).work).toBeGreaterThan(0.95);
    // Standing in his field he keeps his own facing.
    expect(Math.abs(st(farmer).workTurn)).toBeLessThan(0.01);
    expect(st(cutter).workKind).toBe(Work.Chop);
    expect(st(cutter).tool).toBe(ToolGroup.Axe);
    // The camp is to his left (+x): he turns a quarter turn toward it.
    expect(st(cutter).workTurn).toBeCloseTo(Math.PI / 2, 1);
    expect(st(builder).workKind).toBe(Work.Hammer);
    expect(st(builder).tool).toBe(ToolGroup.Hammer);
    // At a long wall piece he faces the wall in front of him, not the piece's far-off middle.
    expect(Math.abs(st(waller).workTurn)).toBeLessThan(0.05);
    expect(st(waller).workKind).toBe(Work.Hammer);
    expect(st(scholar).workKind).toBe(Work.Read);
    // Nothing to do: he passes the time (clipsRest.ts, round 18), and does no work.
    expect([Work.Rest, Work.Talk]).toContain(st(idle).workKind);
    expect(st(idle).tool).toBeGreaterThan(0);
    // A new job: walking off fades the work out, the new tool shows at once.
    cutter.job = { kind: 'gather', building: farm.id };
    cutter.soldiers[0]!.speed = 1.4;
    step(60);
    expect(st(cutter).tool).toBe(ToolGroup.Hoe);
    expect(st(cutter).work).toBeLessThan(0.05);
    // A fight takes over from work.
    farmer.soldiers[0]!.action = 'swing';
    farmer.soldiers[0]!.actionStart = world.time;
    farmer.soldiers[0]!.actionDur = 1;
    step(40);
    expect(st(farmer).work).toBeLessThan(0.2);
    for (const a of inner.states) if (a !== undefined) expect(allFinite(a.bones)).toBe(true);
  }, 30000);

  it('gives a falling citizen the ragdoll tip of the tool in his hand', () => {
    const { world, renderer, step } = town();
    const sq = world.spawnSquad(0, 'en_citizen', { x: 140, z: 140 }, 0);
    step(2);
    const inner = renderer as unknown as Internals & { tipR(a: SoldierAnim, b: unknown): readonly number[] | null };
    const a = inner.states[sq.soldiers[0]!.id]!;
    const reachOf = (tip: readonly number[]): number => Math.hypot(tip[0]! - GRIP[0], tip[1]! - GRIP[1], tip[2]! - GRIP[2]);
    for (const [tool, len] of [
      [ToolGroup.Hoe, HOE_LEN],
      [ToolGroup.Axe, AXE_LEN],
      [ToolGroup.Pick, PICK_LEN],
    ] as const) {
      a.tool = tool;
      const tip = inner.tipR(a, a.batch);
      expect(tip, `tool ${tool}`).not.toBeNull();
      expect(reachOf(tip!)).toBeGreaterThan(len);
      expect(reachOf(tip!)).toBeLessThan(len + 0.1);
    }
    // The short mallet needs none.
    a.tool = ToolGroup.Hammer;
    expect(inner.tipR(a, a.batch)).toBeNull();
    // He falls with his hoe: the ragdoll lays it on the ground, never through it nor sticking up.
    for (const [dirX, dirZ, facing] of [
      [0, -1, 1.5],
      [-1, 0, 3],
      [1, 0, 0],
      [0.7, 0.7, 1.5],
    ] as const) {
      const t = town();
      const fell = t.world.spawnSquad(0, 'en_citizen', { x: 140, z: 140 }, facing);
      t.step(2);
      const tr = t.renderer as unknown as Internals & { tipR(a: SoldierAnim, b: unknown): readonly number[] | null };
      const fa = tr.states[fell.soldiers[0]!.id]!;
      fa.tool = ToolGroup.Hoe;
      const tip = tr.tipR(fa, fa.batch)!;
      const so = fell.soldiers[0]!;
      so.alive = false;
      t.world.events.push({ kind: 'death', soldier: so.id, squad: fell.id, cause: 'arrow', dirX, dirZ, force: 0.6 }, t.world.tick);
      t.step(2);
      expect(t.renderer.stats.ragdolls).toBe(1);
      t.step(200);
      expect(t.renderer.stats.corpses).toBe(1);
      const c = (t.renderer as unknown as { corpses: { list: { bones: Float32Array; y: number; k: number }[] } }).corpses.list[0]!;
      const m = c.bones;
      const o = Bone.ForearmR * MAT_SIZE;
      const tipY = c.y + c.k * (m[o + 4]! * tip[0]! + m[o + 5]! * tip[1]! + m[o + 6]! * tip[2]! + m[o + 7]!) - 5;
      expect(tipY, `push ${dirX},${dirZ} facing ${facing}`).toBeGreaterThan(-0.05);
      expect(tipY, `push ${dirX},${dirZ} facing ${facing}`).toBeLessThan(0.15);
    }
  }, 30000);

  it('seats drivers on their carts, puts scouts on horses, and leaves a wreck when a driver dies', () => {
    const { world, renderer, step } = town();
    const supply = world.spawnSquad(0, 'en_supply', { x: 140, z: 140 }, 0);
    const caravan = world.spawnSquad(1, 'jp_caravan', { x: 150, z: 145 }, 1);
    const scout = world.spawnSquad(0, 'eg_scout', { x: 130, z: 140 }, 0);
    step(10);
    expect(renderer.cartStats.carts).toBe(2);
    const inner = renderer as unknown as Internals;
    const driver = inner.states[supply.soldiers[0]!.id]!;
    expect(driver.cart).toBe(true);
    // The hip joint sits on the bench, about a meter up.
    const hipY = driver.ry + driver.bones[7]! * driver.scale - 5;
    expect(hipY).toBeGreaterThan(0.9);
    expect(hipY).toBeLessThan(1.15);
    const rider = inner.states[scout.soldiers[0]!.id]!;
    expect(rider.mounted && !rider.cart).toBe(true);
    // The scout's horse wears light tack (its own batch), not Egypt's war tack.
    const horses = (renderer as unknown as { mount: { batches: { count: number }[] } }).mount.batches;
    expect(horses.length).toBe(10);
    expect(horses[1]!.count).toBe(0);
    expect(horses[5]!.count).toBe(1);
    // Drive the caravan along: still sane.
    for (let i = 0; i < 60; i++) {
      const so = caravan.soldiers[0]!;
      so.pos.z += 0.075;
      so.speed = 1.5;
      so.stride += 0.075;
      step(3);
    }
    expect(renderer.cartStats.carts).toBe(2);
    // The supply driver dies: his body falls, his cart stays as a wreck.
    const so = supply.soldiers[0]!;
    so.alive = false;
    world.events.push({ kind: 'death', soldier: so.id, squad: supply.id, cause: 'arrow', dirX: 1, dirZ: 0, force: 0.4 }, world.tick);
    step(5);
    expect(renderer.cartStats.wrecks).toBe(1);
    expect(renderer.cartStats.carts).toBe(1);
    expect(renderer.stats.corpses).toBe(1);
    for (const a of inner.states) if (a !== undefined) expect(allFinite(a.bones)).toBe(true);
  }, 30000);
});

describe('civil units frame budget', () => {
  it.skipIf(!process.env.PERF)('300 working citizens and 30 carts stay cheap to draw', () => {
    const { world, renderer, step, addBuilding } = town(true);
    const types = ['jp_citizen', 'eg_citizen', 'en_citizen'];
    const kinds: BuildingTypeId[] = ['farm', 'woodcutter', 'mine', 'barracks'];
    for (let i = 0; i < 300; i++) {
      const x = 100 + (i % 20) * 4;
      const z = 110 + Math.floor(i / 20) * 4;
      const sq = world.spawnSquad(i % 2, types[i % 3]!, { x, z }, (i * 0.7) % 6);
      const b = addBuilding(kinds[i % 4]!, x + 3, z + 1);
      if (b.type === 'barracks') b.state = 'site';
      sq.job = { kind: b.type === 'barracks' ? 'build' : 'gather', building: b.id };
    }
    for (let i = 0; i < 30; i++) world.spawnSquad(i % 2, ['jp_supply', 'eg_caravan', 'en_supply'][i % 3]!, { x: 100 + (i % 10) * 8, z: 180 + Math.floor(i / 10) * 8 }, 0);
    step(120);
    const times: number[] = [];
    for (let f = 0; f < 300; f++) {
      for (const sq of world.squads) {
        if (sq.type.mount !== 'cart') continue;
        const so = sq.soldiers[0]!;
        so.pos.z += 1.4 / 60;
        so.speed = 1.4;
        so.stride += 1.4 / 60;
      }
      const t0 = performance.now();
      step(1);
      times.push(performance.now() - t0);
    }
    const mean = times.slice(60).reduce((s, t) => s + t, 0) / (times.length - 60);
    console.log(`UnitRenderer.sync with 300 working citizens and 30 carts: mean ${mean.toFixed(3)} ms, posed ${renderer.stats.posed}`);
    expect(mean).toBeLessThan(6);
  }, 60000);
});
