// Conquer City in phases (play-test round 8, src/sim/armies/orders/assault.ts): a brisk march to the
// stage (the engines catch up there instead of slowing everyone), forming up out of reach, the engines
// bombarding one piece while the archers cover them from a support line behind free pavises and the
// melee wait, the general's rally once the way is open, the storm (archers follow, riders on the flanks),
// and a sally met in the open. Play-test round 13 (conquer): the spears brace in front of the archers, the
// storm goes in as soon as the wall is open (the rally only when no enemy is near), and the engines keep
// at their piece through a sally, even when defenders reach them.

import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { armiesOf } from '../../src/sim/armies/state';
import { conquerPlanText } from '../../src/sim/armies/orders/assault';
import { hasMantlets } from '../../src/sim/combat/siegeCover';
import { siegeOf } from '../../src/sim/combat/siegeState';
import { setFootprint } from '../../src/sim/cities/footprint';
import { onWall } from '../../src/sim/combat/wallMen';
import { setGate, structureDefaults } from '../../src/sim/structures';
import { sprinting } from '../../src/sim/units/group';
import type { Army, Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';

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

/** A square wooden ring of half-size 30 m: gates mid-west and mid-east, `towers` corner towers (north-east first). */
function ring(w: World, city: City, towers: number): Building[] {
  const out: Building[] = [];
  const h = 30;
  for (const side of [0, 1, 2, 3]) {
    const along = side < 2;
    const sgn = side % 2 === 0 ? -1 : 1;
    const rot = along ? 0 : Math.PI / 2;
    const at = (t: number): [number, number] => (along ? [city.x + t, city.z + sgn * h] : [city.x + sgn * h, city.z + t]);
    for (const t of [-25, -15, 15, 25]) out.push(piece(w, city, 'wall', ...at(t), rot, 10));
    if (!along) {
      out.push(piece(w, city, 'gate', ...at(0), rot, 10));
      out.push(piece(w, city, 'wall', ...at(-7.5), rot, 5));
      out.push(piece(w, city, 'wall', ...at(7.5), rot, 5));
    } else {
      out.push(piece(w, city, 'wall', ...at(-5), rot, 10));
      out.push(piece(w, city, 'wall', ...at(5), rot, 10));
    }
  }
  const corners: [number, number][] = [
    [h, -h],
    [-h, h],
    [h, h],
    [-h, -h],
  ];
  for (let i = 0; i < towers; i++) out.push(piece(w, city, 'tower', city.x + corners[i]![0], city.z + corners[i]![1], 0, 5));
  return out;
}

function run(w: World, seconds: number, each?: () => boolean | void): boolean {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return true;
  }
  return false;
}

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + Math.floor(i / 4) * 14, z: z + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies[w.armies.length - 1]!, s };
}

const brain = (w: World, a: Army) => armiesOf(w).brains.get(a.id)!;
const d = (q: Squad, x: number, z: number): number => Math.hypot(q.anchor.x - x, q.anchor.z - z);
const mean = (list: Squad[], x: number, z: number): number => list.reduce((v, q) => v + d(q, x, z), 0) / Math.max(1, list.length);

/** General, three spears, a sword squad, two archer squads and a stone engine. */
const ARMY = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_ishihajiki'];

/** A walled enemy city 300 m east of the army's start; the owner sees everything (no scouting). */
function scene(seed = 2, towers = 2): { w: World; city: City; pieces: Building[] } {
  const w = makeWorld(flat(600), seed);
  w.vision.revealAll = true;
  addCity(w, 1, 560, 560);
  addCity(w, 0, 40, 40);
  const city = addCity(w, 1, 380, 300, 0, false);
  city.patriotAge = w.player(1).age;
  const pieces = ring(w, city, towers);
  return { w, city, pieces };
}

describe('Conquer City: the march', () => {
  it('keeps a long siege column moving forward in its lanes until deployment', () => {
    const { w, city } = scene(27);
    w.vision.revealAll = false;
    const rank = ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_samurai'];
    const types = ['jp_taisho', ...Array.from({ length: 8 }, () => rank).flat(), 'jp_ram', 'jp_kunikuzushi'];
    const squads = types.map((type, i) => w.spawnSquad(0, type, {
      x: 140 - Math.floor(i / 4) * 13, z: city.z + (i % 4 - 1.5) * 13,
    }, Math.PI / 2));
    w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((q) => q.id) });
    w.step();
    const a = w.armies[0]!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    // Only the scout rides ahead and returns to the column. On level, empty
    // ground everybody else should keep advancing toward the city.
    const peak = squads.map((q) => q.anchor.x);
    let scout = -1;
    let back = 0;
    let spread = 0;
    const arrived = run(w, 120, () => {
      const phase = brain(w, a).phase;
      if (phase === 'stage' || phase === 'breach') return true;
      for (const [i, q] of squads.entries()) {
        if (phase === 'scout' && q.order.kind === 'move') {
          if (q.order.target.x >= city.x) scout = q.id;
          else spread = Math.max(spread, Math.abs(q.order.target.z - city.z));
        }
        if (q.id === scout) continue;
        peak[i] = Math.max(peak[i]!, q.anchor.x);
        back = Math.max(back, peak[i]! - q.anchor.x);
      }
    });
    expect(arrived).toBe(true);
    expect(scout).toBeGreaterThanOrEqual(0);
    expect(spread).toBeLessThan(40);
    expect(back).toBeLessThan(3);
  });

  it('a larger wave of reinforcements catches up without pulling a torch assault off the wall', () => {
    const { w, city } = scene(29, 0);
    const { a, s } = army(w, ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru', 'jp_yumi_archer'], 80, 300);
    const archers = s[4]!;
    const front = s.slice(1, 4);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 160, () => a.label === 'Deploying archers')).toBe(true);
    expect(archers.order.kind).toBe('move');
    expect(front.every((q) => q.order.kind !== 'attackBuilding')).toBe(true);
    expect(run(w, 12, () => front.every((q) => q.order.kind === 'attackBuilding'))).toBe(true);
    const wall = w.getBuilding(front[0]!.targetBuilding)!;
    const late = Array.from({ length: 7 }, (_, i) => w.spawnSquad(0, 'jp_tachi_warrior', { x: 40, z: 260 + i * 12 }, Math.PI / 2));
    w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: late.map((q) => q.id) });
    run(w, 4);
    expect(late.every((q) => q.army === a.id && sprinting(q) && q.anchor.x > 40)).toBe(true);
    expect(front.every((q) => q.targetBuilding === wall.id)).toBe(true);
    expect(run(w, 45, () => wall.state === 'razed')).toBe(true);
    expect(run(w, 90, () => city.owner === 0)).toBe(true);
    expect(run(w, 75, () => brain(w, a).joining.size === 0)).toBe(true);
  });

  it('marches the foot to the stage at a brisk pace, well ahead of a plain move held to the engine pace; the engines catch up there', () => {
    const { w, city } = scene();
    const { a, s } = army(w, ARMY, 80, 300);
    const foot = s.filter((q) => q.type.gun === null);
    const engine = s[s.length - 1]!;
    const t0 = w.time;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 400, () => brain(w, a).phase === 'stage')).toBe(true);
    const arrive = w.time - t0;
    const b = brain(w, a);
    const sx = b.stageX;
    const sz = b.stageZ;
    const route = Math.hypot(sx - 101, sz - 300);
    // The foot (3 m/s) at a quick march: the route at their speed plus a little for the box and the
    // formed last leg. The engine (1.75 m/s) is still on its way.
    expect(arrive).toBeLessThan(route / 3 + 25);
    expect(mean(foot, sx, sz)).toBeLessThan(35);
    expect(d(engine, sx, sz)).toBeGreaterThan(30);
    // Round 16 (siege, "they wait a lot"): the foot form up for a few seconds and the breach starts; the
    // late engine is not waited for, it goes to its work from where it is.
    const labels = new Set<string>();
    const t2 = w.time;
    expect(run(w, 200, () => {
      labels.add(a.label);
      return brain(w, a).phase === 'breach';
    })).toBe(true);
    expect(w.time - t2).toBeLessThan(15);
    expect(labels).toContain('Forming up');
    expect(labels).not.toContain('Waiting for the siege engines');
    expect(run(w, 120, () => engine.order.kind === 'attackBuilding' || d(engine, sx, sz) < 60)).toBe(true);

    // The same army with a plain move to the same stage: the group march keeps the engine's pace.
    const two = scene();
    const { s: s2 } = army(two.w, ARMY, 80, 300);
    const foot2 = s2.filter((q) => q.type.gun === null);
    const t1 = two.w.time;
    two.w.issue({ kind: 'move', squadIds: s2.map((q) => q.id), target: { x: sx, z: sz }, facing: null, frontage: null });
    expect(run(two.w, 400, () => mean(foot2, sx, sz) < 35)).toBe(true);
    const moved = two.w.time - t1;
    expect(arrive).toBeLessThan(moved * 0.8);
  });
});

describe('Conquer City: stage and breach', () => {
  it('forms up out of reach, the engine bombards one piece, the archers cover it behind free pavises, the spears brace in front and the swords work at the wall behind mantlets', () => {
    const { w, city, pieces } = scene(3);
    // Enemy archers man the west walls.
    const west = pieces.filter((p) => p.type === 'wall' && p.x < city.x - 20);
    const wallBows = [w.spawnSquad(1, 'en_longbowman', { x: city.x - 20, z: city.z - 8 }, -Math.PI / 2), w.spawnSquad(1, 'en_longbowman', { x: city.x - 20, z: city.z + 8 }, -Math.PI / 2)];
    w.issue({ kind: 'manWall', squadIds: [wallBows[0]!.id], building: west[1]!.id });
    w.issue({ kind: 'manWall', squadIds: [wallBows[1]!.id], building: west[2]!.id });
    run(w, 20);
    expect(wallBows.every(onWall)).toBe(true);
    const { a, s } = army(w, ARMY, 80, 300);
    const melee = s.filter((q) => q.type.gun === null && q.type.ranged === null && q.type.special === null);
    const swords = melee.filter((q) => q.type.id === 'jp_samurai');
    const spears = melee.filter((q) => q.type.id === 'jp_yari_ashigaru');
    const archers = s.filter((q) => q.type.ranged !== null && q.type.gun === null);
    const engine = s[s.length - 1]!;
    const timber = w.player(0).resources.timber;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    // Formed up at the stage: melee in front (nearer the city), archers behind them.
    expect(run(w, 400, () => brain(w, a).phase === 'breach')).toBe(true);
    // Round 16b (siege3): 3 m (the line's rows stand 4 m nearer each other since the round 16b line layout).
    expect(mean(melee, city.x, city.z)).toBeLessThan(mean(archers, city.x, city.z) - 3);
    const b = brain(w, a);
    const target = w.getBuilding(b.breachId)!;
    expect(target).toBeDefined();
    expect(target.city).toBe(city.id);
    // Breach: the engine works on the towers over the way in, the men's wall and that piece; the archers
    // stand in range of it with pavises once no tower reaches their spots; the melee wait out of reach.
    let engineOn = 0;
    let ticks = 0;
    let started = false;
    let workTicks = 0;
    let shotAtWalls = false;
    let meleeClose = Infinity;
    let swordsCovered = false;
    let spearsAhead = 0;
    const labels = new Set<string>();
    let plan = '';
    run(w, 240, () => {
      if (brain(w, a).phase !== 'breach') return true;
      labels.add(a.label);
      plan = conquerPlanText(w, a);
      ticks++;
      const on = w.getBuilding(engine.targetBuilding);
      const working = on !== undefined && on.city === city.id && on.state !== 'razed';
      // Round 16 (siege): the breach no longer waits for the engine at the stage: count from its first work.
      if (working) started = true;
      if (started) workTicks++;
      if (working) engineOn++;
      for (const q of archers) if (q.target >= 0 && wallBows.some((e) => e.id === q.target)) shotAtWalls = true;
      for (const q of swords) {
      meleeClose = Math.min(meleeClose, d(q, city.x, city.z));
      if (d(q, city.x, city.z) < 50 && hasMantlets(w, q)) swordsCovered = true;
    }
      const sp = spears.filter((q) => !q.destroyed);
      // Round 16b (siege3): the spears work at the wall too; one keeps between the engine and the city as its guard.
      if (sp.some((q) => q.order.kind !== 'attackBuilding' && d(q, city.x, city.z) < d(engine, city.x, city.z))) spearsAhead++;
      return target.state === 'razed';
    });
    expect(ticks).toBeGreaterThan(100);
    // Round 13b (siegetune): the engine works on the city all along: the tower over the way in first,
    // then the wall under the men on it ('Clearing the walls'), then the breach piece. Round 16 (siege
    // pass 2): the foot hack the wooden wall meanwhile and may open it before the late engine starts.
    if (workTicks > 40) expect(engineOn / workTicks).toBeGreaterThan(0.8);
    // Round 16 (siege): the label counts the towers left ("Breaking towers (2 left)").
    expect([...labels].some((l) => l.startsWith('Breaking towers'))).toBe(true);
    // Round 13c (siege2): no wait on the men on the walls: once a razed piece opens a way in and no tower
    // stands over it, the storm goes (here the razed corner tower), else the engine goes on to the breach piece.
    // Round 16 (siege pass 2): the foot that hacked the wall open may go straight on to the capture.
    const ph = brain(w, a).phase;
    const opened = (ph === 'assault' || ph === 'capture' || target.state === 'razed') && pieces.some((p) => p.state === 'razed');
    expect(labels.has('Breaking wall') || labels.has('Breaking gate') || opened).toBe(true);
    const yumi = RANGED.yumi.range;
    // The archers stand in range of the breach piece; with the storm through the corner they stayed back
    // out of the other tower's reach (its bows reach 70 m), and lost no squad.
    for (const q of archers) {
      const gap = d(q, target.x, target.z);
      if (!opened) expect(gap).toBeLessThan(yumi);
      else expect(q.destroyed).toBe(false);
      expect(gap).toBeGreaterThan(yumi * 0.5);
    }
    // Pavises laid free at the archers' line (round 13b: at the line out of reach where they stood while the
    // tower and the men's wall were broken; moved up late, they shoot at once).
    expect(w.fieldworks.some((f) => f.owner === 0 && f.kind === 'pavise' && f.state === 'done')).toBe(true);
    expect(w.player(0).resources.timber).toBe(timber);
    // With the storm through the corner, the archers shoot the men on the walls as they follow it in.
    if (opened && !shotAtWalls) {
      run(w, 90, () => {
        for (const q of archers) if (q.target >= 0 && wallBows.some((e) => e.id === q.target)) shotAtWalls = true;
        return shotAtWalls;
      });
    }
    expect(shotAtWalls).toBe(true);
    // Round 13: the spears brace in front of the archers' line (most of the time once formed). Round 16
    // (siege pass 2): the swords no longer wait out of reach: they work at the wall behind mantlets.
    // Round 16b (siege3): one spear squad keeps between the engine and the city (its guard); the others work.
    expect(spearsAhead / ticks).toBeGreaterThan(0.6);
    expect(meleeClose).toBeLessThan(50);
    expect(swordsCovered).toBe(true);
    expect(plan).toMatch(/^Plan: 3 of 5/);
  });
});

describe('Conquer City: the storm', () => {
  it('once the way in is open the general rallies the storm group, the melee go in, the archers follow and the riders guard the flanks', () => {
    const { w, city, pieces } = scene(4, 0);
    // Defenders inside the walls, holding their ground.
    const guards = [w.spawnSquad(1, 'en_billman', { x: city.x + 6, z: city.z - 10 }, -Math.PI / 2), w.spawnSquad(1, 'en_billman', { x: city.x + 6, z: city.z + 10 }, -Math.PI / 2)];
    for (const g of guards) g.stance = 'standGround';
    const { a, s } = army(w, [...ARMY, 'jp_mounted_samurai', 'jp_samurai', 'jp_samurai'], 80, 300);
    const melee = s.filter((q) => q.type.gun === null && q.type.ranged === null && q.type.special === null && q.type.mount === 'none');
    const archers = s.filter((q) => q.type.ranged !== null && q.type.gun === null);
    const rider = s.find((q) => q.type.mount === 'horse' && q.type.special === null)!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 400, () => brain(w, a).phase === 'breach')).toBe(true);
    // No rally before the breach: the general rides once the way in is open.
    const labels: string[] = [];
    let razedAt = -1;
    let rallyAt = -1;
    let stormAt = -1;
    let riderInside = 0;
    let stormTicks = 0;
    let archersHeld = 0;
    let earlyTicks = 0;
    let archersIn = false;
    run(w, 600, () => {
      if (labels[labels.length - 1] !== a.label) labels.push(a.label);
      // Round 16 (siege pass 2): the way in is open once a piece falls or a foot squad's own ladder stands.
      if (razedAt < 0 && (pieces.some((p) => p.state === 'razed') || s.some((q) => siegeOf(q).ladder !== null))) razedAt = w.time;
      if (rallyAt < 0 && a.label === 'Rallying the troops') rallyAt = w.time;
      if (stormAt < 0 && a.label.startsWith('Storming')) stormAt = w.time;
      if (a.label.startsWith('Storming')) {
        stormTicks++;
        if (d(rider, city.x, city.z) < 34) riderInside++;
        if (w.time < stormAt + 5) {
          earlyTicks++;
          if (archers.every((q) => d(q, city.x, city.z) > 40)) archersHeld++;
        }
      }
      if (archers.some((q) => !q.destroyed && d(q, city.x, city.z) < 30)) archersIn = true;
      return guards.every((g) => g.destroyed) && archersIn;
    });
    expect(razedAt).toBeGreaterThan(0);
    // Round 13: the storm goes in soon after the wall falls; the general rallies first only when no
    // enemy is near the line (the braced spears stand close to the walls).
    expect(stormAt).toBeGreaterThan(razedAt);
    expect(stormAt - razedAt).toBeLessThan(40);
    if (rallyAt > 0) {
      expect(rallyAt).toBeGreaterThan(razedAt);
      expect(stormAt).toBeGreaterThan(rallyAt);
    }
    expect(stormTicks).toBeGreaterThan(20);
    // The archers shoot from their line as the melee go in, then follow; the rider stays out on a flank.
    expect(archersHeld / earlyTicks).toBeGreaterThan(0.9);
    expect(riderInside).toBe(0);
    expect(melee.some((q) => !q.destroyed && d(q, city.x, city.z) < 30)).toBe(true);
    expect(guards.every((g) => g.destroyed)).toBe(true);
    expect(archersIn).toBe(true);
  });
});

describe('Conquer City: a sally', () => {
  it('answers a sally with the escort and keeps the player’s battery working even through a close raid', () => {
    const { w, city, pieces } = scene(5);
    // Round 16 (siege pass 2): stout walls, so the foot hacking at them do not open the ring before the sally.
    for (const p of pieces) if (p.type !== 'tower') p.integrity = p.maxIntegrity = 3000;
    const { a, s } = army(w, ARMY, 80, 300);
    const engine = s[s.length - 1]!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 400, () => brain(w, a).phase === 'breach' && engine.targetBuilding >= 0)).toBe(true);
    // A sally as the engine sets up. With torch squads already sapping,
    // another ten seconds can put the attackers through the wall.
    const sally = [w.spawnSquad(1, 'en_billman', { x: city.x - 50, z: city.z - 20 }, -Math.PI / 2), w.spawnSquad(1, 'en_billman', { x: city.x - 50, z: city.z + 20 }, -Math.PI / 2)];
    w.issue({ kind: 'attack', squadIds: sally.map((q) => q.id), target: engine.id });
    // Round 16 (siege): at work is at a piece, or walking on round the ring to its next stand (not pulled
    // back: the move does not end by the stage).
    const atWork = (): boolean => {
      const eo = engine.order;
      const st = brain(w, a);
      return eo.kind === 'attackBuilding' || (eo.kind === 'move' && Math.hypot(eo.target.x - st.stageX, eo.target.z - st.stageZ) > 20);
    };
    let fought = false;
    let bombardedInFight = 0;
    let fightTicks = 0;
    let attackers = 0;
    run(w, 120, () => {
      if (a.label.startsWith('Fighting near')) {
        fought = true;
        fightTicks++;
        if (atWork()) bombardedInFight++;
        for (const q of s) {
          const o = q.order;
          if (o.kind === 'attack' && sally.some((e) => e.id === o.target)) attackers++;
        }
      }
      return sally.every((q) => q.destroyed);
    });
    expect(fought).toBe(true);
    expect(attackers).toBeGreaterThan(0);
    // Round 13: the spears met the sally out in front, so the engine kept at its piece. Round 16 (siege pass
    // 2): the foot work at the walls, but one spear squad stays back as the engines' guard.
    expect(bombardedInFight / Math.max(1, fightTicks)).toBeGreaterThan(0.8);
    expect(sally.every((q) => q.destroyed)).toBe(true);
    expect(brain(w, a).phase).toBe('breach');
    // A second raid starts right beside the engine. The guards meet it without
    // recalling the engine to the staging line in the middle of its attack.
    const g = engine.gun!.pos;
    const raid = w.spawnSquad(1, 'en_billman', { x: g.x + 8, z: g.z + 8 }, 0);
    w.issue({ kind: 'attack', squadIds: [raid.id], target: engine.id });
    expect(run(w, 10, () => !atWork())).toBe(false);
    run(w, 120, () => raid.destroyed);
    expect(raid.destroyed).toBe(true);
    expect(run(w, 30, atWork)).toBe(true);
    // Round 16 (siege pass 2): the faster siege may have gone on to the storm meanwhile, never back.
    expect(['breach', 'assault', 'capture']).toContain(brain(w, a).phase);
  });
});

describe('Conquer City without engines', () => {
  it('the archers set up behind pavises and the foot sap the timber wall without waiting on ladders', () => {
    const { w, city } = scene(6);
    const { a, s } = army(w, ARMY.slice(0, -1), 80, 300);
    const archers = s.filter((q) => q.type.ranged !== null);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    const labels = new Set<string>();
    run(w, 300, () => {
      labels.add(a.label);
      return archers.every((q) => w.fieldworks.some((f) => f.owner === 0 && f.kind === 'pavise' && Math.hypot(f.x - q.anchor.x, f.z - q.anchor.z) < 10));
    });
    expect(labels).toContain('Deploying archers');
    expect(labels).toContain('Sapping the wall');
    for (const q of archers) expect(w.fieldworks.some((f) => f.owner === 0 && f.kind === 'pavise' && Math.hypot(f.x - q.anchor.x, f.z - q.anchor.z) < 10)).toBe(true);
  });
});
