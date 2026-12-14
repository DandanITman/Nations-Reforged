// Defend City, play-test round 8 (armies/orders/defend.ts): in peace the foot spread over the city and
// walk short beats at a walk, riders ride a loop and the wall men shift along the wall walk; an enemy in
// the alarm range sends everyone to the fight posts; against enemies outside the walls the army sallies
// when it can win (siege engines first, a reserve kept at the gate, the archers stay on the walls),
// holds the walls when it cannot, and falls back inside when the fight turns. The AI's home army
// answers a siege camped outside its capital.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { DEFAULT_RULES } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiMilitary } from '../../src/sim/ai/military';
import { defendNote } from '../../src/sim/armies/orders/defend';
import { setFootprint } from '../../src/sim/cities/footprint';
import { cityRadiusOf } from '../../src/sim/cities';
import { onWall, wallPiece } from '../../src/sim/combat/wallMen';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { setGate, structureDefaults } from '../../src/sim/structures';
import type { Army, ArmyOrder, Building, City, Squad } from '../../src/sim/types';
import { motionOf } from '../../src/sim/units/motion';
import { SIM_DT, World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';
import { flatMap } from './helpers';

/** A finished wooden wall piece of `city`. */
function piece(w: World, city: City, type: 'wall' | 'gate' | 'tower', x: number, z: number, rot: number, len: number): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner: city.owner,
    city: city.id,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 300,
    maxIntegrity: 300,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  b.w = type === 'tower' ? 5 : len;
  b.d = type === 'tower' ? 5 : type === 'gate' ? 4 : 3;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 60, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: type === 'tower' ? 7 : 4 };
  w.addBuilding(b);
  setFootprint(w, b, true);
  if (type === 'gate') setGate(w, b, true);
  return b;
}

/** A square wooden ring of half-size 30 m around the city: gates mid-west and mid-east. */
function ring(w: World, city: City): void {
  const h = 30;
  for (const side of [0, 1, 2, 3]) {
    const along = side < 2;
    const sgn = side % 2 === 0 ? -1 : 1;
    const rot = along ? 0 : Math.PI / 2;
    const at = (t: number): [number, number] => (along ? [city.x + t, city.z + sgn * h] : [city.x + sgn * h, city.z + t]);
    for (const t of [-25, -15, 15, 25]) piece(w, city, 'wall', ...at(t), rot, 10);
    if (!along) {
      piece(w, city, 'gate', ...at(0), rot, 10);
      piece(w, city, 'wall', ...at(-7.5), rot, 5);
      piece(w, city, 'wall', ...at(7.5), rot, 5);
    } else {
      piece(w, city, 'wall', ...at(-5), rot, 10);
      piece(w, city, 'wall', ...at(5), rot, 10);
    }
  }
}

function run(w: World, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) break;
  }
}

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + (i % 4) * 14, z: z + Math.floor(i / 4) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies[w.armies.length - 1]!, s };
}

function order(w: World, a: Army, o: ArmyOrder): void {
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: o });
  w.step();
}

/** Enemy squads of player 1 that stand their ground and do not shoot. */
function foes(w: World, type: string, at: { x: number; z: number }[]): Squad[] {
  return at.map((p) => {
    const q = w.spawnSquad(1, type, p, 0);
    w.issue({ kind: 'setStance', squadIds: [q.id], stance: 'holdFire' });
    return q;
  });
}

const CX = 240;
const CZ = 240;
const fromCentre = (q: Squad): number => Math.hypot(q.anchor.x - CX, q.anchor.z - CZ);
const angleOf = (q: Squad): number => Math.atan2(q.anchor.x - CX, q.anchor.z - CZ);
/** Inside the 30 m ring (the corners reach 42 m; this keeps to its sides). */
const inside = (q: Squad): boolean => Math.abs(q.anchor.x - CX) < 29 && Math.abs(q.anchor.z - CZ) < 29;

/** Player 0's walled city at (240, 240), a hostile city far off, and every squad in sight. */
function walledCity(seed: number): { w: World; home: City } {
  const w = makeWorld(flat(480), seed);
  addCity(w, 1, 440, 440);
  const home = addCity(w, 0, CX, CZ, 0, false);
  ring(w, home);
  w.vision.revealAll = true;
  return { w, home };
}

describe('Defend City: the patrol', () => {
  it('spreads the foot over the city, walks short beats at a walk with pauses, riders loop, wall men shift', () => {
    const { w, home } = walledCity(11);
    const types = ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_mounted_samurai'];
    const { a, s } = army(w, types, 140, 140);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 100);
    expect(a.label).toBe(`Manning the walls of ${home.name}`);
    const foot = s.slice(0, 6);
    const archers = s[6]!;
    const rider = s[7]!;
    expect(onWall(archers)).toBe(true);
    // Watch for two minutes: positions every half second.
    const path = foot.map(() => [] as { x: number; z: number }[]);
    const pieces = new Set<number>();
    const sectors = new Set<number>();
    let maxSpeed = 0;
    let running = 0;
    let moving = 0;
    const last = foot.map((q) => ({ x: q.anchor.x, z: q.anchor.z }));
    let tick = 0;
    run(w, 120, () => {
      if (++tick % 10 !== 0) return;
      foot.forEach((q, i) => {
        path[i]!.push({ x: q.anchor.x, z: q.anchor.z });
        const v = Math.hypot(q.anchor.x - last[i]!.x, q.anchor.z - last[i]!.z) / 0.5;
        maxSpeed = Math.max(maxSpeed, v / q.type.walkSpeed);
        for (const so of q.soldiers) {
          if (!so.alive || so.gait === 'idle') continue;
          moving++;
          if (so.gait === 'run') running++;
        }
        last[i] = { x: q.anchor.x, z: q.anchor.z };
      });
      const p = wallPiece(archers);
      if (p !== null) pieces.add(p.id);
      sectors.add(Math.floor(((angleOf(rider) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 3)));
    });
    expect(a.label).toBe(`Manning the walls of ${home.name}`);
    const means = path.map((ps) => ({ x: ps.reduce((t, p) => t + p.x, 0) / ps.length, z: ps.reduce((t, p) => t + p.z, 0) / ps.length }));
    // Spread out: no two squads share a spot; most on the outer ring, at least one in the inner streets.
    for (let i = 0; i < means.length; i++) {
      for (let j = i + 1; j < means.length; j++) expect(Math.hypot(means[i]!.x - means[j]!.x, means[i]!.z - means[j]!.z)).toBeGreaterThan(6);
    }
    const r = means.map((m) => Math.hypot(m.x - CX, m.z - CZ));
    expect(r.filter((d) => d > 15).length).toBeGreaterThanOrEqual(3);
    expect(r.some((d) => d < 14)).toBe(true);
    const quarters = new Set(means.filter((_, i) => r[i]! > 15).map((m) => Math.round(((Math.atan2(m.x - CX, m.z - CZ) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 2)) % 4));
    expect(quarters.size).toBeGreaterThanOrEqual(3);
    // Every foot squad walks its beat (it is not always at one spot) and pauses on the way.
    for (let i = 0; i < foot.length; i++) {
      const ps = path[i]!;
      const span = Math.max(...ps.map((p) => Math.hypot(p.x - means[i]!.x, p.z - means[i]!.z)));
      expect(span).toBeGreaterThan(4);
      let still = 0;
      for (let k = 1; k < ps.length; k++) if (Math.hypot(ps[k]!.x - ps[k - 1]!.x, ps[k]!.z - ps[k - 1]!.z) < 0.05) still++;
      expect(still).toBeGreaterThan(ps.length * 0.3);
    }
    // At a walk, not a run (a few men run a step to keep their places when the squad turns).
    expect(maxSpeed).toBeLessThan(1.6);
    expect(running).toBeLessThan(moving * 0.3);
    // Staggered: the squads do not all set off together.
    const starts = path.map((ps) => ps.findIndex((p, k) => k > 0 && Math.hypot(p.x - ps[k - 1]!.x, p.z - ps[k - 1]!.z) > 0.05));
    expect(new Set(starts).size).toBeGreaterThanOrEqual(3);
    // The rider rides its loop round the city; the archers shift along the wall walk, staying up.
    expect(sectors.size).toBeGreaterThanOrEqual(3);
    expect(pieces.size).toBeGreaterThanOrEqual(2);
    expect(onWall(archers)).toBe(true);
    expect(defendNote(w, a.id)).toContain('patrolling');
  });

  it('stops the patrol at the alarm: every squad runs to its fight post, the gate facing the threat first', () => {
    const { w, home } = walledCity(12);
    const { a, s } = army(w, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 140, 140);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 120);
    expect(a.label).toBe(`Manning the walls of ${home.name}`);
    // A strong enemy group comes up 85 m east of the city (in reach of a sally) and stands there.
    foes(w, 'en_billman', [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: CX + 85 + (i % 2) * 12, z: CZ - 30 + i * 9 })));
    run(w, 2);
    // No walking pace is left on any squad, and the east gate (facing the threat) is held.
    for (const q of s.slice(0, 3)) expect(motionOf(q).paceOrder).toBeNull();
    run(w, 20);
    expect(s.slice(0, 3).some((q) => Math.hypot(q.anchor.x - (CX + 30), q.anchor.z - CZ) < 14)).toBe(true);
    // Too strong to sally: they hold the walls and wait, all inside.
    expect(a.label).toBe(`Holding the walls of ${home.name} (too strong to sally)`);
    for (const q of s.slice(0, 3)) expect(inside(q)).toBe(true);
    expect(defendNote(w, a.id)).toMatch(/^No sally: enemy too strong/);
  });
});

describe('Defend City: the sally', () => {
  it('strikes at siege engines standing outside, keeps a reserve at the gate and the archers on the walls', () => {
    const { w, home } = walledCity(13);
    const { a, s } = army(w, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer'], 140, 140);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 100);
    // Two engines set up 75 m west of the city, a strong guard of billmen stands far off to the north east.
    const engines = foes(w, 'en_trebuchet', [
      { x: CX - 75, z: CZ - 6 },
      { x: CX - 75, z: CZ + 8 },
    ]);
    foes(w, 'en_billman', [0, 1, 2, 3].map((i) => ({ x: CX + 60 + i * 10, z: CZ + 90 })));
    const labels = new Set<string>();
    let hit = false;
    run(w, 40, () => {
      labels.add(a.label);
      hit ||= s.slice(0, 4).some((q) => q.order.kind === 'attack' && engines.some((e) => e.id === (q.order as { target: number }).target));
      return hit;
    });
    expect(hit).toBe(true);
    expect(labels.has(`Forming a sally at ${home.name}`)).toBe(true);
    expect(a.label).toBe('Sallying at the siege engines');
    expect(defendNote(w, a.id)).toMatch(/^Sally at the siege engines/);
    // One foot squad stays at the gate; the archers stay up on the walls, shooting in support.
    run(w, 6);
    expect(s.slice(0, 4).filter((q) => inside(q)).length).toBeGreaterThanOrEqual(1);
    expect(s.slice(0, 4).filter((q) => !inside(q)).length).toBeGreaterThanOrEqual(2);
    expect(onWall(s[4]!) && onWall(s[5]!)).toBe(true);
  });

  it('falls back inside when the enemy comes on too strong, then holds the walls', () => {
    const { w, home } = walledCity(14);
    const { a, s } = army(w, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 140, 140);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 100);
    // A lone enemy squad 80 m west: the army sallies out at it.
    const lone = foes(w, 'en_billman', [{ x: CX - 80, z: CZ }]);
    let out = false;
    run(w, 40, () => {
      out = s.slice(0, 3).some((q) => !inside(q) && fromCentre(q) > 45);
      return out;
    });
    expect(out).toBe(true);
    // A big enemy host comes up beside it.
    foes(w, 'en_billman', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ x: lone[0]!.anchor.x - 14 - (i % 2) * 10, z: CZ - 40 + i * 9 })));
    const labels = new Set<string>();
    run(w, 40, () => {
      labels.add(a.label);
      return labels.has(`Falling back into ${home.name}`) && s.slice(0, 3).every((q) => q.destroyed || inside(q));
    });
    expect(labels.has(`Falling back into ${home.name}`)).toBe(true);
    for (const q of s.slice(0, 3)) if (!q.destroyed) expect(inside(q)).toBe(true);
    run(w, 3);
    expect(a.label.startsWith(`Holding the walls of ${home.name}`) || a.label === `Defending ${home.name}`).toBe(true);
  });

  it('never sends its last foot squad out of an empty city', () => {
    const { w, home } = walledCity(15);
    const { a, s } = army(w, ['jp_samurai'], 140, 140);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 90);
    foes(w, 'en_trebuchet', [{ x: CX - 75, z: CZ }]);
    run(w, 30);
    expect(inside(s[0]!)).toBe(true);
    expect(defendNote(w, a.id)).toMatch(/^No sally: too few/);
  });
});

describe('Defend City: the AI answers a siege', () => {
  it('sends its home army to Defend City when an enemy army stands just outside its capital', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'Human', nation: 'japan', color: 0x2f6fdb, isHuman: true },
      { id: 1, name: 'AI', nation: 'england', color: 0xd63a2f, isHuman: false },
      { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const world = new World(flatMap(480), { players, seed: 5, rules: { ...DEFAULT_RULES } });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    world.recorder = [];
    const def = DIFFICULTY.normal;
    const mil = new AiMilitary(world, 1, PERSONALITY.england, def, new Rng(hash32(5)), newBlackboard());
    const step = (seconds: number): void => {
      const ticks = Math.round(seconds / SIM_DT);
      for (let i = 0; i < ticks; i++) {
        world.step();
        if (world.tick % Math.round(def.think / SIM_DT) === 0) mil.think(def.think);
      }
    };
    const cap = world.getCity(world.player(1).capital)!;
    const nav = world.map.nav;
    ['en_briton_spear', 'en_briton_warband', 'en_briton_spear'].forEach((t, i) => {
      world.spawnSquad(1, t, nav.nearestWalkable({ x: cap.x + 18 + i * 9, z: cap.z + 18 }, 40)!, 0);
    });
    step(10);
    expect(mil.armies.home.id).toBeGreaterThanOrEqual(0);
    // An enemy army stands just outside the AI's territory, toward the map centre.
    const out = cityRadiusOf(cap) + 30;
    const dx = 240 - cap.x;
    const dz = 240 - cap.z;
    const l = Math.hypot(dx, dz) || 1;
    for (let i = 0; i < 4; i++) {
      const p = nav.nearestWalkable({ x: cap.x + (dx / l) * out + i * 9, z: cap.z + (dz / l) * out }, 40)!;
      const q = world.spawnSquad(0, 'jp_hoko_spear', p, 0);
      world.issue({ kind: 'setStance', squadIds: [q.id], stance: 'holdFire' });
    }
    // Seen (its towers and the home army see that far): the home army takes Defend City.
    world.vision.revealAll = true;
    step(def.reaction + 10);
    const home = world.getArmy(mil.armies.home.id)!;
    expect(mil.strat.defending).toBe(false);
    expect(home.order).toEqual({ kind: 'defendCity', city: cap.id });
  });
});
