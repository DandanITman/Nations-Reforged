// Field defense renderer (docs/TECH.md 24.7 and 24.8): every kind builds finite low poly pieces that fit
// the work's footprint, parts rise out of the ground with build progress, lean and fall below half
// integrity, razed works leave scattered bits that sink away, other players' works show once seen,
// strategic zoom hides them, and 120 works cost a handful of draw calls with no new objects in steady
// frames. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DIG_IN, FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { FieldworkRenderer, WRECK_HOLD } from '../../src/render/fieldworks/FieldworkRenderer';
import { layoutFieldwork, Role } from '../../src/render/fieldworks/layout';
import { buildPiece, PIECE_KEYS } from '../../src/render/fieldworks/pieces';
import type { MapData } from '../../src/sim/map/types';
import type { Fieldwork } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';
import { slopedMap } from './fortsFixtures';

const SIZE = 600;
const KINDS = Object.keys(FIELDWORKS) as FieldworkKind[];
const NATIONS: NationId[] = ['japan', 'egypt', 'england'];
const GROUND = 5;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false },
];

function makeWorld(map: MapData = flatMap(SIZE), players: PlayerInfo[] = PLAYERS): World {
  return new World(map, { players, seed: 4 });
}

interface WorkOpts {
  state?: Fieldwork['state'];
  /** Share built (0 to 1) for a site. */
  built?: number;
  /** Share of integrity left. */
  health?: number;
  w?: number;
  d?: number;
}

function addWork(world: World, kind: FieldworkKind, owner: number, x: number, z: number, rot = 0, o: WorkOpts = {}): Fieldwork {
  const def = FIELDWORKS[kind];
  const state = o.state ?? 'done';
  const f: Fieldwork = {
    id: world.newFieldworkId(),
    kind,
    owner,
    x,
    z,
    rot,
    w: o.w ?? def.w,
    d: o.d ?? def.d,
    state,
    progress: state === 'site' ? def.buildTime * (o.built ?? 0) : def.buildTime,
    integrity: def.integrity * (o.health ?? 1),
    maxIntegrity: def.integrity,
  };
  world.addFieldwork(f);
  return f;
}

/** A camera high above the map centre that sees all of it. */
function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

/** Visible instanced meshes of the renderer, by piece key. */
function meshes(scene: THREE.Scene): Map<string, THREE.InstancedMesh> {
  const out = new Map<string, THREE.InstancedMesh>();
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.visible && o.count > 0) out.set(o.name.replace('fieldworks:', ''), o);
  });
  return out;
}

/** Every drawn vertex in world space, with its piece key. */
function drawnVertices(scene: THREE.Scene, cb: (key: string, v: THREE.Vector3) => void): void {
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const [key, mesh] of meshes(scene)) {
    const pos = mesh.geometry.getAttribute('position');
    for (let n = 0; n < mesh.count; n++) {
      mesh.getMatrixAt(n, m);
      for (let i = 0; i < pos.count; i++) cb(key, v.fromBufferAttribute(pos, i).applyMatrix4(m));
    }
  }
}

/** A renderer that draws for everyone (fog has its own test). */
function seeAll(scene: THREE.Scene, world: World): FieldworkRenderer {
  const r = new FieldworkRenderer(scene, world);
  r.setViewer(-1);
  return r;
}

const settle = (r: FieldworkRenderer, cam: THREE.Camera, n = 6, dt = 1 / 30): void => {
  for (let k = 0; k < n; k++) r.sync(0, dt, cam, 0);
};

/** Frames with the sim running: its clock moves on with the frame time (wrecks age in sim time). */
const run = (r: FieldworkRenderer, world: World, cam: THREE.Camera, n: number, dt: number): void => {
  for (let k = 0; k < n; k++) {
    world.time += dt;
    r.sync(0, dt, cam, 0);
  }
};

describe('field defense pieces', () => {
  it('every piece model builds finite low poly geometry; shields, pavises and the pennant carry the player colour', () => {
    expect(PIECE_KEYS.length).toBeGreaterThanOrEqual(19);
    for (const key of PIECE_KEYS) {
      const p = buildPiece(key);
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
      if (key.startsWith('shield:') || key.startsWith('pavise:')) expect(player, key).toBeGreaterThan(30);
      else if (key === 'pennant') expect(player, key).toBeGreaterThanOrEqual(12);
      else expect(player, key).toBe(0);
      p.geometry.dispose();
    }
  });

  it('shields and pavises are drawn in each nation style', () => {
    for (const kind of ['shieldWall', 'pavise'] as const) {
      const keys = new Set(NATIONS.map((n) => layoutFieldwork(kind, n, 4, 1, 1).find((s) => s.role === Role.Part)!.key));
      expect(keys.size, kind).toBe(3);
    }
    // The rest look the same for every nation.
    for (const kind of ['stakes', 'palisade', 'gabion'] as const) {
      const keys = new Set(NATIONS.map((n) => layoutFieldwork(kind, n, 4, 1, 1).find((s) => s.role === Role.Part)!.key));
      expect(keys.size, kind).toBe(1);
    }
  });

  it('works without a player colour face fly a pennant; the layout is the same for the same work', () => {
    for (const kind of KINDS) {
      const a = layoutFieldwork(kind, 'england', FIELDWORKS[kind].w, FIELDWORKS[kind].d, 7);
      const b = layoutFieldwork(kind, 'england', FIELDWORKS[kind].w, FIELDWORKS[kind].d, 7);
      expect(a).toEqual(b);
      expect(a.some((s) => s.role === Role.Flag), kind).toBe(kind !== 'shieldWall' && kind !== 'pavise');
      expect(a.filter((s) => s.role === Role.Ground).length, kind).toBe(1);
      expect(a.filter((s) => s.role === Role.Part).length, kind).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('FieldworkRenderer', () => {
  it('every kind of every nation stands inside its footprint, turned and at other sizes too', () => {
    const cam = overview();
    for (const kind of KINDS) {
      const def = FIELDWORKS[kind];
      for (const owner of [0, 1, 2]) {
        for (const [w, d, rot] of [[def.w, def.d, 0.7], [def.w * 1.6, def.d * 1.2, -2.1], [def.w * 0.6, def.d, 3.0]] as const) {
          const world = makeWorld();
          const f = addWork(world, kind, owner, 300, 300, rot, { w, d });
          const scene = new THREE.Scene();
          const r = seeAll(scene, world);
          r.sync(0, 1 / 60, cam, 0);
          expect(r.info(f.id)!.standing, kind).toBe(r.info(f.id)!.pieces);
          const c = Math.cos(rot);
          const s = Math.sin(rot);
          let above = 0;
          let worst = 0;
          drawnVertices(scene, (_key, v) => {
            expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
            // What shows above the ground stays on the footprint (planted ends go below it).
            if (v.y <= GROUND + 0.02) return;
            above++;
            const dx = v.x - f.x;
            const dz = v.z - f.z;
            const lx = c * dx - s * dz;
            const lz = s * dx + c * dz;
            worst = Math.max(worst, Math.abs(lx) - w / 2, Math.abs(lz) - d / 2);
          });
          expect(above, kind).toBeGreaterThan(30);
          expect(worst, `${kind} ${PLAYERS[owner]!.nation} ${w}x${d}`).toBeLessThan(0.06);
          r.dispose();
        }
      }
    }
  });

  it('parts rise out of the ground one after another as the work is built', () => {
    const cam = overview();
    for (const kind of ['stakes', 'palisade', 'pavise', 'gabion'] as const) {
      const world = makeWorld();
      const f = addWork(world, kind, 0, 300, 300, 0, { state: 'site', built: 0 });
      const scene = new THREE.Scene();
      const r = seeAll(scene, world);
      r.sync(0, 1 / 60, cam, 0);
      const info = r.info(f.id)!;
      expect(info.hidden, kind).toBe(info.pieces);
      // The dug earth (and the pennant) mark the site from the start.
      expect(meshes(scene).has('scar'), kind).toBe(true);
      let lastShown = 0;
      let lastTop = -Infinity;
      for (const share of [0.2, 0.45, 0.7, 1]) {
        f.progress = FIELDWORKS[kind].buildTime * share;
        if (share === 1) f.state = 'done';
        settle(r, cam, 60, 1 / 20);
        const now = r.info(f.id)!;
        const shown = now.pieces - now.hidden;
        expect(shown, `${kind} ${share}`).toBeGreaterThanOrEqual(lastShown);
        let top = -Infinity;
        drawnVertices(scene, (key, v) => {
          if (key !== 'scar' && key !== 'pennant') top = Math.max(top, v.y);
        });
        expect(top, `${kind} ${share}`).toBeGreaterThanOrEqual(lastTop - 1e-6);
        lastShown = shown;
        lastTop = top;
      }
      expect(lastShown, kind).toBe(r.info(f.id)!.pieces);
      // A quarter built: the first parts are up, the last still below ground.
      f.state = 'site';
      f.progress = FIELDWORKS[kind].buildTime * 0.25;
      settle(r, cam, 2);
      const half = r.info(f.id)!;
      expect(half.hidden, kind).toBeGreaterThan(0);
      expect(half.standing, kind).toBeGreaterThan(0);
      r.dispose();
    }
  });

  it('progress eases in, so parts rise smoothly between sim ticks', () => {
    const world = makeWorld();
    const f = addWork(world, 'palisade', 0, 300, 300, 0, { state: 'site', built: 0 });
    const r = seeAll(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    f.progress = FIELDWORKS.palisade.buildTime;
    f.state = 'done';
    r.sync(0, 1 / 60, cam, 0);
    const p1 = r.info(f.id)!.shownProgress;
    expect(p1).toBeGreaterThan(0);
    expect(p1).toBeLessThan(0.3);
    settle(r, cam, 120, 1 / 60);
    expect(r.info(f.id)!.shownProgress).toBe(1);
    r.dispose();
  });

  it('below half integrity parts lean and fall, leaving gaps; repairs stand them up again', () => {
    const cam = overview();
    for (const kind of KINDS) {
      const world = makeWorld();
      const f = addWork(world, kind, 1, 300, 300, 0.4, { w: FIELDWORKS[kind].w * 2 });
      const scene = new THREE.Scene();
      const r = seeAll(scene, world);
      r.sync(0, 1 / 60, cam, 0);
      const snapshot = (): Float32Array => {
        const out: number[] = [];
        for (const [key, mesh] of meshes(scene)) if (key !== 'scar' && key !== 'pennant') out.push(...(mesh.instanceMatrix.array as Float32Array).subarray(0, mesh.count * 16));
        return Float32Array.from(out);
      };
      const whole = snapshot();
      f.integrity = f.maxIntegrity * 0.7;
      settle(r, cam, 2);
      let i = r.info(f.id)!;
      expect(i.leaning + i.fallen, kind).toBe(0);
      expect(snapshot(), kind).toEqual(whole);
      f.integrity = f.maxIntegrity * 0.3;
      settle(r, cam, 2);
      i = r.info(f.id)!;
      expect(i.leaning, kind).toBeGreaterThan(0);
      expect(i.standing + i.leaning + i.fallen, kind).toBe(i.pieces);
      expect(snapshot(), kind).not.toEqual(whole);
      f.integrity = 1;
      settle(r, cam, 2);
      i = r.info(f.id)!;
      expect(i.fallen, kind).toBeGreaterThanOrEqual(Math.floor(i.pieces * 0.25));
      expect(i.fallen, kind).toBeLessThan(i.pieces);
      f.integrity = f.maxIntegrity;
      settle(r, cam, 2);
      expect(r.info(f.id)!.standing, kind).toBe(i.pieces);
      expect(snapshot(), kind).toEqual(whole);
      r.dispose();
    }
  });

  it('razed works leave scattered bits for a while, then sink away', () => {
    const cam = overview();
    // Razed in place (the sim keeps it) and razed by event (the sim drops it at once).
    for (const how of ['state', 'event'] as const) {
      const world = makeWorld();
      const f = addWork(world, 'palisade', 0, 300, 300);
      const scene = new THREE.Scene();
      const r = seeAll(scene, world);
      r.sync(0, 1 / 60, cam, 0);
      expect(meshes(scene).has('debris')).toBe(false);
      f.integrity = 0;
      if (how === 'state') f.state = 'razed';
      else {
        world.events.push({ kind: 'fieldworkRazed', fieldwork: f.id, owner: f.owner, x: f.x, z: f.z }, world.tick);
        world.removeFieldwork(f.id);
      }
      r.sync(0, 1 / 60, cam, 0);
      const i = r.info(f.id)!;
      expect(i.wreck, how).toBeGreaterThanOrEqual(0);
      expect(i.standing + i.leaning, how).toBe(0);
      expect(i.fallen, how).toBeGreaterThan(0);
      expect(i.hidden, how).toBeGreaterThan(0);
      const m = meshes(scene);
      expect(m.has('debris'), how).toBe(true);
      expect(m.has('pennant'), how).toBe(false);
      // Everything lies low.
      let top = -Infinity;
      drawnVertices(scene, (_k, v) => (top = Math.max(top, v.y)));
      expect(top - GROUND, how).toBeLessThan(0.9);
      // A paused game keeps it however long the pause.
      settle(r, cam, WRECK_HOLD + 30, 1);
      expect(r.info(f.id)!.wreck, how).toBeLessThan(0.1);
      expect(meshes(scene).has('debris'), how).toBe(true);
      // Still there a while later, then sunk and gone.
      run(r, world, cam, WRECK_HOLD - 2, 1);
      expect(r.info(f.id), how).toBeDefined();
      expect(meshes(scene).has('debris'), how).toBe(true);
      run(r, world, cam, 10, 1);
      expect(meshes(scene).size, how).toBe(0);
      if (how === 'event') expect(r.info(f.id)).toBeUndefined();
      r.dispose();
    }
  });

  it('a razed site leaves only what was built, however the renderer met it', () => {
    const cam = overview();
    const world = makeWorld();
    const f = addWork(world, 'palisade', 0, 300, 300, 0, { state: 'site', built: 0.3 });
    const r = seeAll(new THREE.Scene(), world);
    settle(r, cam, 60, 1 / 20);
    const built = r.info(f.id)!;
    expect(built.hidden).toBeGreaterThan(0);
    f.state = 'razed';
    f.integrity = 0;
    r.sync(0, 1 / 60, cam, 0);
    const wreck = r.info(f.id)!;
    expect(wreck.wreck).toBeGreaterThanOrEqual(0);
    expect(wreck.fallen).toBeGreaterThan(0);
    expect(wreck.fallen).toBeLessThanOrEqual(built.pieces - built.hidden);
    // A renderer that first meets it razed (a new viewer, a loaded game) shows the same wreck.
    const late = seeAll(new THREE.Scene(), world);
    late.sync(0, 1 / 60, cam, 0);
    expect(late.info(f.id)!.fallen).toBe(wreck.fallen);
    r.dispose();
    late.dispose();
  });

  it('a work removed without being razed goes at once', () => {
    const world = makeWorld();
    const f = addWork(world, 'stakes', 0, 300, 300);
    const scene = new THREE.Scene();
    const r = seeAll(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnWorks).toBe(1);
    world.removeFieldwork(f.id);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.info(f.id)).toBeUndefined();
    expect(r.drawCalls).toBe(0);
    r.dispose();
  });

  it("other players' works show once seen, as last seen, until the spot is seen again", () => {
    const world = makeWorld();
    const mine = addWork(world, 'stakes', 0, 200, 300);
    const theirs = addWork(world, 'palisade', 1, 400, 300);
    let sees = false;
    let version = 1;
    world.vision.visible = (player: number) => player === 0 && sees;
    world.vision.version = () => version;
    const look = (on: boolean): void => {
      sees = on;
      version++;
    };
    const r = new FieldworkRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.info(mine.id)!.drawable).toBe(true);
    expect(r.info(theirs.id)!.drawable).toBe(false);
    expect(r.drawnWorks).toBe(1);
    look(true);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnWorks).toBe(2);
    // Out of sight it keeps the look it had when last seen.
    look(false);
    theirs.integrity = 1;
    settle(r, cam, 3);
    expect(r.info(theirs.id)!.fallen).toBe(0);
    world.removeFieldwork(theirs.id);
    settle(r, cam, 3);
    expect(r.info(theirs.id)!.drawable).toBe(true);
    expect(r.drawnWorks).toBe(2);
    // Seen again: it is gone.
    look(true);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.info(theirs.id)).toBeUndefined();
    expect(r.drawnWorks).toBe(1);
    // An observer (-1) sees everything.
    const spy = addWork(world, 'gabion', 2, 300, 200);
    look(false);
    r.setViewer(-1);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.info(spy.id)!.drawable).toBe(true);
    r.dispose();
  });

  it('an enemy work finished out of sight shows finished at once when seen, not rising again', () => {
    const world = makeWorld();
    const theirs = addWork(world, 'palisade', 1, 400, 300, 0, { state: 'site', built: 0 });
    let sees = false;
    let version = 1;
    world.vision.visible = (player: number) => player === 0 && sees;
    world.vision.version = () => version;
    const r = new FieldworkRenderer(new THREE.Scene(), world);
    const cam = overview();
    settle(r, cam, 3);
    theirs.progress = FIELDWORKS.palisade.buildTime;
    theirs.state = 'done';
    settle(r, cam, 3);
    expect(r.info(theirs.id)!.drawable).toBe(false);
    sees = true;
    version++;
    r.sync(0, 1 / 60, cam, 0);
    const i = r.info(theirs.id)!;
    expect(i.drawable).toBe(true);
    expect(i.shownProgress).toBe(1);
    expect(i.standing).toBe(i.pieces);
    r.dispose();
  });

  it('a long enemy work shows when only an end of it is in sight', () => {
    const world = makeWorld();
    // Barbed wire is 6 m along the line; turned 0 the line runs along world x.
    const theirs = addWork(world, 'wire', 1, 400, 300, 0);
    world.vision.visible = (player: number, x: number) => player === 0 && x > 402;
    world.vision.version = () => 1;
    const r = new FieldworkRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    expect(world.vision.visible(0, theirs.x, theirs.z)).toBe(false);
    expect(r.info(theirs.id)!.drawable).toBe(true);
    r.dispose();
  });

  it('allies see each other\'s works', () => {
    const players: PlayerInfo[] = [
      { ...PLAYERS[0]!, team: 1 },
      { ...PLAYERS[1]!, team: 1 },
      { ...PLAYERS[2]!, team: 2 },
    ];
    const world = makeWorld(flatMap(SIZE), players);
    world.vision.visible = () => false;
    const ally = addWork(world, 'stakes', 1, 200, 300);
    const enemy = addWork(world, 'stakes', 2, 400, 300);
    const r = new FieldworkRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.info(ally.id)!.drawable).toBe(true);
    expect(r.info(enemy.id)!.drawable).toBe(false);
    r.dispose();
  });

  it('the dug earth lies on sloped ground and every part stands on it', () => {
    const world = makeWorld(slopedMap(0.15));
    const f = addWork(world, 'gabion', 0, 300, 300, Math.PI / 2);
    const scene = new THREE.Scene();
    const r = seeAll(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    const scar = meshes(scene).get('scar')!;
    const m = new THREE.Matrix4();
    scar.getMatrixAt(0, m);
    // Its up axis leans back against the slope (ground rises toward +x).
    const up = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
    expect(up.x).toBeLessThan(-0.1);
    const gab = meshes(scene).get('gabion')!;
    const p = new THREE.Vector3();
    for (let i = 0; i < gab.count; i++) {
      gab.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const ground = 5 + (p.x / 4) * 4 * 0.15;
      expect(Math.abs(p.y - ground)).toBeLessThan(0.05);
    }
    expect(f.rot).toBeCloseTo(Math.PI / 2);
    r.dispose();
  });

  it('strategic zoom fades the works out and hides them', () => {
    const world = makeWorld();
    addWork(world, 'stakes', 0, 300, 300);
    const r = seeAll(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawCalls).toBeGreaterThan(0);
    r.sync(0, 1 / 60, cam, 0.4);
    expect(r.drawCalls).toBeGreaterThan(0);
    r.sync(0, 1 / 60, cam, 1);
    expect(r.drawCalls).toBe(0);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawCalls).toBeGreaterThan(0);
    r.dispose();
  });

  it('120 works of every age and nation cost a handful of draw calls', () => {
    const world = makeWorld();
    const kinds = DIG_IN.slice(1, 6).flat();
    for (let i = 0; i < 120; i++) {
      const kind = kinds[i % kinds.length]!;
      const f = addWork(world, kind, i % 3, 40 + (i % 12) * 45, 40 + Math.floor(i / 12) * 50, (i * 0.37) % 6.28, { state: i % 9 === 4 ? 'site' : 'done', built: 0.6 });
      if (i % 7 === 2) f.integrity = f.maxIntegrity * 0.3;
      if (i % 11 === 5) f.state = 'razed';
    }
    const r = seeAll(new THREE.Scene(), world);
    r.setViewer(-1);
    const cam = overview();
    settle(r, cam, 3);
    expect(r.drawnWorks).toBe(120);
    // Dug earth, pennants, razed bits, stakes, shields x 3, palisade logs x 2, pavises x 3, gabions, abatis.
    expect(r.drawCalls).toBeLessThanOrEqual(15);
    r.dispose();
    // One age's set for two nations: a few draws.
    const one = makeWorld();
    for (let i = 0; i < 120; i++) addWork(one, DIG_IN[4]![i % 2]!, i % 2, 40 + (i % 12) * 45, 40 + Math.floor(i / 12) * 50, 0);
    const r2 = seeAll(new THREE.Scene(), one);
    r2.sync(0, 1 / 60, cam, 0);
    expect(r2.drawCalls).toBeLessThanOrEqual(4);
    r2.dispose();
  });

  it('steady frames pose nothing and create nothing, even with the camera moving', () => {
    const world = makeWorld();
    for (let i = 0; i < 60; i++) addWork(world, (['stakes', 'palisade', 'gabion', 'pavise'] as const)[i % 4]!, i % 2, 60 + (i % 10) * 50, 60 + Math.floor(i / 10) * 80, i);
    const r = seeAll(new THREE.Scene(), world);
    const cam = overview();
    settle(r, cam, 3);
    const created = r.created;
    const models = r.modelsBuilt;
    const pieces = r.drawnPieces;
    const rebuilt = r.rebuilt;
    for (let k = 0; k < 30; k++) {
      cam.position.x = SIZE / 2 + k * 0.5;
      cam.updateMatrixWorld();
      r.sync(0, 1 / 60, cam, 0);
      expect(r.posed).toBe(0);
    }
    expect(r.created).toBe(created);
    expect(r.modelsBuilt).toBe(models);
    expect(r.drawnPieces).toBe(pieces);
    // Every work stayed in view, so the instance lists were left as they were.
    expect(r.rebuilt).toBe(rebuilt);
    r.dispose();
  });

  it('works out of the camera view are culled, and drawn again when it turns back', () => {
    const world = makeWorld();
    const near = addWork(world, 'palisade', 0, 300, 300);
    addWork(world, 'stakes', 0, 300, 380);
    const r = seeAll(new THREE.Scene(), world);
    // A close camera looking down at the first work only.
    const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 4000);
    cam.position.set(300, 30, 301);
    cam.lookAt(300, 0, 300);
    cam.updateMatrixWorld();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnWorks).toBe(1);
    const pieces = r.drawnPieces;
    expect(pieces).toBe(r.info(near.id)!.pieces + 2);
    // Looking at the far edge of the map: nothing to draw.
    cam.lookAt(300, 0, 0);
    cam.position.set(300, 30, 40);
    cam.updateMatrixWorld();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnWorks).toBe(0);
    expect(r.drawCalls).toBe(0);
    // Back over both.
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.drawnWorks).toBe(2);
    r.dispose();
  });

  it.skipIf(!process.env.PERF)('120 works sync in under 0.2 ms a frame with the camera moving and works being built', () => {
    // One pass: 600 frames, the camera panning every frame and 12 sites rising. The best of three
    // passes is the CPU cost (other processes on the machine only ever add to a pass).
    const pass = (): number => {
      const world = makeWorld();
      const kinds = DIG_IN.slice(1, 6).flat();
      const sites: Fieldwork[] = [];
      for (let i = 0; i < 120; i++) {
        const f = addWork(world, kinds[i % kinds.length]!, i % 3, 40 + (i % 12) * 45, 40 + Math.floor(i / 12) * 50, i * 0.5, { state: i % 10 === 0 ? 'site' : 'done', built: 0 });
        if (f.state === 'site') sites.push(f);
      }
      const r = seeAll(new THREE.Scene(), world);
      const cam = overview();
      settle(r, cam, 30);
      const frames = 600;
      let posed = 0;
      const t0 = performance.now();
      for (let k = 0; k < frames; k++) {
        cam.position.x = SIZE / 2 + Math.sin(k * 0.01) * 50;
        cam.updateMatrixWorld();
        for (const s of sites) s.progress = Math.min(FIELDWORKS[s.kind].buildTime * 0.95, s.progress + 0.05);
        r.sync(0, 1 / 60, cam, 0);
        posed += r.posed;
      }
      const ms = (performance.now() - t0) / frames;
      // The sites really were rising (posed) for most of the run.
      expect(posed).toBeGreaterThan(frames * 4);
      r.dispose();
      return ms;
    };
    expect(Math.min(pass(), pass(), pass())).toBeLessThan(0.2);
  });
});
