// Play-test round 13 verify: Conquer City on a real fortified town (a ring from the `fortify`
// command, towers that shoot, archers on the walls) with a general, two guns, a ram, a ladder, spears,
// swords and archers. Measures the phase timeline (stage, breach, first piece down, storm, capture),
// siege hits per wall piece, whether the archers shoot the wall men, whether the spears brace when
// knights sally, and whether the army ever goes back to the stage after the breach (the play-test
// complaint: "units just surround the city and siege does almost nothing"). Also the AI Siege order on
// a capital: it must bombard and storm.

import { describe, expect, it } from 'vitest';
import { armiesOf } from '../../src/sim/armies/state';
import { planFarmSlots } from '../../src/sim/cities';
import { onWall } from '../../src/sim/combat/wallMen';
import { applyFortCommand } from '../../src/sim/forts';
import type { Army, Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

const PIECES = new Set(['wall', 'gate', 'tower']);
const LOG = process.env.SCENARIO_LOG === '1';

/**
 * Player `def`'s town at (380, 300) (or its capital) inside a finished tight ring with shooting towers.
 * England age 4 (stone, gun towers) by default; `early` (round 13b): Egypt age 2 (mudbrick, arrow
 * towers) against a Japanese age 3 army.
 */
function town(seed: number, capital: boolean, reveal: boolean, early = false): { w: World; city: City; pieces: Building[] } {
  const def = early ? 2 : 1;
  const w = makeWorld(flat(600), seed);
  w.vision.revealAll = reveal;
  addCity(w, 0, 40, 40);
  const city = capital ? addCity(w, def, 380, 300, 0, false) : (addCity(w, def, 560, 560), addCity(w, def, 380, 300, 0, false));
  addBuilding(w, 'barracks', def, city.id, 398, 296);
  addBuilding(w, 'market', def, city.id, 364, 294);
  city.farmSlots = planFarmSlots(w, city);
  city.level = 5;
  city.patriotAge = early ? 2 : 4;
  w.player(0).age = early ? 3 : 4;
  w.player(def).age = early ? 2 : 4;
  rich(w, def);
  applyFortCommand(w, { kind: 'fortify', player: def, city: city.id, layout: 'tight' });
  applyFortCommand(w, { kind: 'upgradeWalls', player: def, city: city.id });
  const pieces = w.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  for (const b of pieces) {
    b.state = 'done';
    b.integrity = b.maxIntegrity;
  }
  w.step();
  return { w, city, pieces };
}

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + Math.floor(i / 4) * 14, z: z + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies[w.armies.length - 1]!, s };
}

const ARMY = [
  'jp_taisho',
  'jp_yari_ashigaru',
  'jp_yari_ashigaru',
  'jp_yari_ashigaru',
  'jp_samurai',
  'jp_samurai',
  'jp_bushi_archer',
  'jp_bushi_archer',
  'jp_kunikuzushi',
  'jp_kunikuzushi',
  'jp_ram',
  'eg_ladder_crew',
];

/** Round 13b: the age 3 army of 10 squads (ram, ladders, stone thrower) for the `early` ring. */
const EARLY = [
  'jp_taisho',
  'jp_yari_ashigaru',
  'jp_yari_ashigaru',
  'jp_tachi_warrior',
  'jp_tachi_warrior',
  'jp_yumi_archer',
  'jp_yumi_archer',
  'jp_ishihajiki',
  'jp_ram',
  'eg_ladder_crew',
];

export interface ConquerRun {
  phases: { phase: string; t: number }[];
  stageAt: number;
  breachAt: number;
  firstDownAt: number;
  firstDownType: string;
  /** The first piece down is the gate on the army's side (the west gate). */
  firstDownWestGate: boolean;
  stormAt: number;
  captureAt: number;
  takenAt: number;
  backToStage: boolean;
  backToBreach: number;
  hitsPerPiece: { type: string; hits: number; damage: number; razed: boolean }[];
  siegeHits: number;
  archerTicksOnWallMen: number;
  archerTicksBreach: number;
  wallMenStart: number;
  wallMenEnd: number;
  spearBraceTicks: number;
  bracedImpacts: number;
  impacts: number;
  sallyAt: number;
  label: string;
  goneAt: number;
  archerShots: number;
  wallMenShots: number;
  wallMenDeaths: number;
  armyDeaths: number;
  spearDeathsBeforeDown: number;
  /** Round 13b: towers standing when the storm began, and how many of them the army had seen. */
  towersAtStorm: number;
  towersSeenAtStorm: number;
  /** Round 13c: towers standing when the capture phase began (the foot go into the square). */
  towersAtCapture: number;
}

/** Conquer City (or an AI Siege when `siege`) on the town; knights sally from the west gate 40 s into the breach when `sally`. */
export function conquerRun(seed: number, opts: { capital?: boolean; reveal?: boolean; sally?: boolean; siege?: boolean; max?: number; big?: boolean; early?: boolean } = {}): ConquerRun {
  const { w, city, pieces } = town(seed, opts.capital ?? false, opts.reveal ?? false, opts.early ?? false);
  const def = opts.early ? 2 : 1;
  const bow = opts.early ? 'eg_composite_archer' : 'en_longbowman';
  const west = pieces.filter((p) => p.type === 'wall' && p.x < city.x - 10).sort((p, q) => p.z - q.z);
  const wallBows = [w.spawnSquad(def, bow, { x: city.x - 15, z: city.z - 8 }, -Math.PI / 2), w.spawnSquad(def, bow, { x: city.x - 15, z: city.z + 8 }, -Math.PI / 2)];
  w.issue({ kind: 'manWall', squadIds: [wallBows[0]!.id], building: west[Math.floor(west.length / 3)]!.id });
  w.issue({ kind: 'manWall', squadIds: [wallBows[1]!.id], building: west[Math.floor((2 * west.length) / 3)]!.id });
  const guard = w.spawnSquad(def, opts.early ? 'eg_menfat_spear' : 'en_billman', { x: city.x + 8, z: city.z }, -Math.PI / 2);
  guard.stance = 'standGround';
  const knights: Squad[] = [];
  const westGate = pieces.filter((p) => p.type === 'gate').sort((p, q) => p.x - q.x)[0]!;
  if (LOG) for (const p of pieces) console.log(`  piece ${p.type}${p.id} @${Math.round(p.x)},${Math.round(p.z)} w${p.w.toFixed(1)} hp${p.maxIntegrity} era${p.era} ${p.fort?.material}`);
  run(w, 20);
  if (opts.siege) w.players[0]!.isHuman = false;
  const { a, s } = army(w, opts.early ? EARLY : opts.big ? [...ARMY, ...ARMY.slice(1, 8), 'jp_kunikuzushi'] : ARMY, 80, 300);
  const archers = s.filter((q) => q.type.ranged !== null && q.type.gun === null);
  const spears = s.filter((q) => q.type.id === 'jp_yari_ashigaru');
  const alive = (q: Squad) => q.soldiers.filter((x) => x.alive).length;
  const wallMenStart = wallBows.reduce((n, q) => n + (onWall(q) ? alive(q) : 0), 0);
  const t0 = w.time;
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: opts.siege ? { kind: 'siege', city: city.id } : { kind: 'conquer', city: city.id } });
  const r: ConquerRun = {
    phases: [],
    stageAt: -1,
    breachAt: -1,
    firstDownAt: -1,
    firstDownType: '',
    firstDownWestGate: false,
    stormAt: -1,
    captureAt: -1,
    takenAt: -1,
    backToStage: false,
    backToBreach: 0,
    hitsPerPiece: [],
    siegeHits: 0,
    archerTicksOnWallMen: 0,
    archerTicksBreach: 0,
    wallMenStart,
    wallMenEnd: 0,
    spearBraceTicks: 0,
    bracedImpacts: 0,
    impacts: 0,
    sallyAt: -1,
    label: '',
    goneAt: -1,
    archerShots: 0,
    wallMenShots: 0,
    wallMenDeaths: 0,
    armyDeaths: 0,
    spearDeathsBeforeDown: 0,
    towersAtStorm: -1,
    towersSeenAtStorm: -1,
    towersAtCapture: -1,
  };
  let lastPhase = '';
  let lastLabel = '';
  const log = run(w, opts.max ?? 1100, () => {
    const b = armiesOf(w).brains.get(a.id);
    const t = Math.round(w.time - t0);
    if (b === undefined) {
      r.goneAt = t;
      return true;
    }
    if (b.phase !== lastPhase) {
      if (LOG) console.log(`seed ${seed} t=${t} phase ${lastPhase} -> ${b.phase} (${a.label})`);
      if (b.phase === 'stage' && r.firstDownAt >= 0) r.backToStage = true;
      if (b.phase === 'breach' && lastPhase === 'assault') r.backToBreach++;
      r.phases.push({ phase: b.phase, t });
      if (b.phase === 'stage' && r.stageAt < 0) r.stageAt = t;
      if (b.phase === 'breach' && r.breachAt < 0) r.breachAt = t;
      if (b.phase === 'capture' && r.captureAt < 0) {
        r.captureAt = t;
        r.towersAtCapture = pieces.filter((p) => p.type === 'tower' && p.state !== 'razed').length;
      }
      lastPhase = b.phase;
    }
    if (LOG && a.label !== lastLabel) {
      console.log(`seed ${seed} t=${t} label ${a.label}`);
      lastLabel = a.label;
    }
    if (r.firstDownAt < 0) {
      const down = pieces.find((p) => p.state === 'razed');
      if (down !== undefined) {
        r.firstDownAt = t;
        r.firstDownType = down.type;
        r.firstDownWestGate = down.id === westGate.id;
      }
    }
    if (b.storm && r.stormAt < 0) {
      r.stormAt = t;
      const up = pieces.filter((p) => p.type === 'tower' && p.state !== 'razed');
      r.towersAtStorm = up.length;
      r.towersSeenAtStorm = up.filter((p) => w.vision.buildingSeen(0, p)).length;
    }
    if (LOG && w.tick % 200 === 0) {
      const eng = s.filter((q) => q.type.gun !== null || q.type.ranged === 'cannon' || q.type.id === 'jp_ram');
      const desc = s.map((q) => {
        const tb = w.getBuilding(q.targetBuilding);
        return `${q.type.id.slice(3, 9)}${q.destroyed ? 'X' : alive(q)}@${Math.round(q.anchor.x)},${Math.round(q.anchor.z)} ${q.order.kind}${tb ? ':' + tb.type + tb.id + (tb.state === 'razed' ? 'R' : '') : ''}${q.target >= 0 ? ' t' + q.target : ''}`;
      });
      void eng;
      console.log(`  t=${t} ${b.phase} breach=${b.breachId} wallmen ${wallBows.map((q) => alive(q) + (onWall(q) ? 'w' : '')).join(',')} | ${desc.join(' | ')}`);
    }
    if (b.phase === 'breach') {
      for (const q of archers) {
        if (q.destroyed) continue;
        r.archerTicksBreach++;
        if (wallBows.some((e) => e.id === q.target && onWall(e))) r.archerTicksOnWallMen++;
      }
    }
    // The sally: knights ride out of the west gate 40 s into the breach and charge the nearest spears.
    if (opts.sally && r.sallyAt < 0 && r.breachAt >= 0 && t >= r.breachAt + 40) {
      r.sallyAt = t;
      const k = w.spawnSquad(def, 'en_knight', { x: westGate.x - 8, z: westGate.z }, -Math.PI / 2);
      knights.push(k);
      const live = spears.filter((q) => !q.destroyed);
      const sp = live.sort((p, q) => Math.hypot(p.anchor.x - k.anchor.x, p.anchor.z - k.anchor.z) - Math.hypot(q.anchor.x - k.anchor.x, q.anchor.z - k.anchor.z))[0] ?? s[0]!;
      w.issue({ kind: 'attack', squadIds: [k.id], target: sp.id });
    }
    if (r.sallyAt >= 0 && t < r.sallyAt + 40) for (const q of spears) if (!q.destroyed && q.soldiers.some((x) => x.alive && x.action === 'brace')) r.spearBraceTicks++;
    if (city.owner === 0 && r.takenAt < 0) r.takenAt = t;
    return city.owner === 0;
  });
  if (LOG) {
    for (const l of log) {
      const e = l.e;
      if (e.kind === 'structureHit' && pieces.some((p) => p.id === e.building) && e.cause !== 'arrow' && e.cause !== 'torch') console.log(`  hit t=${Math.round(l.time - t0)} ${e.cause} on ${w.getBuilding(e.building)?.type}${e.building} dmg ${e.damage}`);
      if (e.kind === 'buildingRazed' && pieces.some((p) => p.id === e.building)) console.log(`  razed t=${Math.round(l.time - t0)} ${w.getBuilding(e.building)?.type}${e.building}`);
    }
  }
  r.archerShots = ofKind(log, 'shot').filter((e) => archers.some((q) => q.id === e.squad)).length;
  r.wallMenShots = ofKind(log, 'shot').filter((e) => wallBows.some((q) => q.id === e.squad)).length;
  const mine = new Set(ofKind(log, 'shot').filter((e) => archers.some((q) => q.id === e.squad)).map((e) => e.projectile));
  const res: Record<string, number> = {};
  const wallSoldiers = new Set(wallBows.flatMap((q) => q.soldiers.map((x) => x.id)));
  for (const e of ofKind(log, 'impact')) if (mine.has(e.projectile)) {
    const k = e.result + (wallSoldiers.has(e.target) ? '@wall' : '@other');
    res[k] = (res[k] ?? 0) + 1;
  }
  if (LOG || process.env.SCENARIO_IMPACTS === '1') console.log('archer impacts', JSON.stringify(res), 'wall men hurt', wallBows.map((q) => q.hurt));
  r.wallMenDeaths = ofKind(log, 'death').filter((e) => wallBows.some((q) => q.id === e.squad)).length;
  r.armyDeaths = ofKind(log, 'death').filter((e) => s.some((q) => q.id === e.squad)).length;
  r.spearDeathsBeforeDown = log.filter((l) => l.e.kind === 'death' && spears.some((q) => q.id === (l.e as { squad: number }).squad) && (r.firstDownAt < 0 || l.time - t0 <= r.firstDownAt)).length;
  if (LOG || process.env.SCENARIO_IMPACTS === '1') {
    const src = new Map<number, string>();
    for (const e of ofKind(log, 'shot')) src.set(e.projectile, wallBows.some((q) => q.id === e.squad) ? 'wallmen' : 'squad' + e.squad);
    for (const e of ofKind(log, 'structureShot')) src.set(e.projectile, w.getBuilding(e.building)?.type ?? 'bld');
    const armySoldiers = new Map(s.flatMap((q) => q.soldiers.map((x) => [x.id, q.type.id.slice(3, 9)] as const)));
    const kills: Record<string, number> = {};
    for (const l of log) if (l.e.kind === 'impact' && l.e.result === 'kill' && armySoldiers.has(l.e.target)) {
      const k = `${src.get(l.e.projectile) ?? '?'}>${armySoldiers.get(l.e.target)}`;
      kills[k] = (kills[k] ?? 0) + 1;
    }
    const melee: Record<string, number> = {};
    for (const e of ofKind(log, 'death')) if (armySoldiers.has(e.soldier)) melee[e.cause] = (melee[e.cause] ?? 0) + 1;
    console.log('army kills by source', JSON.stringify(kills), 'deaths by cause', JSON.stringify(melee));
    const byTime: Record<string, number> = {};
    for (const l of log) if (l.e.kind === 'death' && armySoldiers.has(l.e.soldier)) {
      const k = `${Math.floor((l.time - t0) / 50) * 50}:${armySoldiers.get(l.e.soldier)}`;
      byTime[k] = (byTime[k] ?? 0) + 1;
    }
    console.log('army deaths by 50 s', JSON.stringify(byTime));
  }
  r.label = a.label;
  r.wallMenEnd = wallBows.reduce((n, q) => n + (q.destroyed ? 0 : alive(q)), 0);
  for (const p of pieces) {
    const hits = ofKind(log, 'structureHit').filter((e) => e.building === p.id && (e.cause === 'roundshot' || e.cause === 'ram' || e.cause === 'stone'));
    r.siegeHits += hits.length;
    if (hits.length > 0 || p.state === 'razed') r.hitsPerPiece.push({ type: p.type, hits: hits.length, damage: hits.reduce((n, e) => n + e.damage, 0), razed: p.state === 'razed' });
  }
  for (const e of ofKind(log, 'chargeImpact')) {
    if (!knights.some((k) => k.id === e.squad)) continue;
    r.impacts++;
    if (e.braced) r.bracedImpacts++;
  }
  return r;
}

const summary = (seed: number, cfg: object, r: ConquerRun): string => {
  const { hitsPerPiece, phases, ...rest } = r;
  return `SUMMARY seed ${seed} ${JSON.stringify(cfg)} ${JSON.stringify(rest)} phases ${phases.map((p) => p.phase + '@' + p.t).join(' ')} pieces ${hitsPerPiece.map((h) => `${h.type}:${h.hits}${h.razed ? 'R' : ''}`).join(' ')}`;
};

describe('scenario: Conquer City on a fortified town (round 13 verify)', () => {
  // Round 13b (siegetune): the engines break the towers over the way in first (the first piece down is a
  // tower), the spears lose no man before it falls, the foot go in once the towers over the square are
  // down (or TOWER_WAIT is up), and the 12 squad army takes the England age 4 stone ring in every seed.
  // Round 13c (siege2): no tower timers: the engines walk round the ring to a stand for each tower over the
  // way in, so the town falls in about 9 to 10 minutes (was 13 to 14) for fewer dead (was 51 to 91).
  it('breaks the towers over the way in first, loses no spear before that, never loops, and takes the town (3 seeds)', () => {
    for (const seed of [21, 22, 23]) {
      const r = conquerRun(seed);
      if (LOG) console.log(summary(seed, {}, r));
      // Round 13 (gun setup 12 s): the guns can raze the first tower over the way in while the army still
      // forms up, and then it storms from the stage without a breach phase.
      const order = r.phases.map((p) => p.phase).filter((p) => p !== 'breach');
      expect(order.slice(0, 4)).toEqual(['scout', 'approach', 'stage', 'assault']);
      expect(r.firstDownType).toBe('tower');
      expect(r.firstDownAt - r.breachAt).toBeLessThan(200);
      expect(r.spearDeathsBeforeDown).toBe(0);
      // Siege that works: every tower the engines razed took at most two hits.
      for (const h of r.hitsPerPiece) if (h.razed && h.type === 'tower') expect(h.hits).toBeLessThanOrEqual(2);
      // Round 16 (siege): the engines also bring down the wall under the men on it (fewer bow shots needed).
      expect(r.archerShots).toBeGreaterThan(30);
      expect(r.wallMenDeaths).toBeGreaterThan(0);
      // No loop: never back to the stage after the first piece fell, never back from the storm to the breach.
      expect(r.backToStage).toBe(false);
      expect(r.backToBreach).toBe(0);
      expect(r.phases.map((p) => p.phase)).toContain('capture');
      expect(r.takenAt).toBeGreaterThan(0);
      // Round 16 (siege): the storm waits for the towers and the men on the walls over the square (at most
      // one tower left, scenarioSiege16): 637 to 678 s here (under 600 before) for 40 to 83 dead.
      expect(r.takenAt).toBeLessThan(720);
      expect(r.armyDeaths).toBeLessThan(90);
    }
  }, 180_000);

  // Round 13c (siege2): the age 3 army with one stone thrower took the Egypt age 2 mudbrick ring in no
  // seed (it stormed with towers it had not seen yet); now it looks round the ring first and takes it.
  it('an early army with a stone thrower takes a mudbrick ring (2 seeds)', () => {
    for (const seed of [21, 22]) {
      const r = conquerRun(seed, { early: true });
      if (LOG) console.log(summary(seed, { early: true }, r));
      expect(r.backToBreach).toBe(0);
      expect(r.takenAt).toBeGreaterThan(0);
      expect(r.armyDeaths).toBeLessThan(70);
    }
  }, 180_000);

  it('an AI Siege order on a capital breaks the towers, goes for the hall and takes it', () => {
    const r = conquerRun(21, { capital: true, siege: true });
    if (LOG) console.log(summary(21, { capital: true, siege: true }, r));
    const phases = r.phases.map((p) => p.phase);
    expect(phases).toContain('breach');
    expect(phases).toContain('assault');
    expect(phases).toContain('capture');
    expect(r.firstDownType).toBe('tower');
    expect(r.firstDownAt - r.breachAt).toBeLessThan(150);
    expect(r.backToStage).toBe(false);
    expect(r.takenAt).toBeGreaterThan(0);
    expect(r.takenAt).toBeLessThan(800);
  }, 120_000);

  // Measurement only (SCENARIO_CFG='{"sally":true}' SCENARIO_SEEDS=21,22,23 SCENARIO_LOG=1): the numbers
  // in docs/feedback13-notes.md "scenario conquer and borders".
  it.skipIf(process.env.SCENARIO_CFG === undefined)('dump', () => {
    const cfg = JSON.parse(process.env.SCENARIO_CFG ?? '{}') as Parameters<typeof conquerRun>[1];
    for (const seed of (process.env.SCENARIO_SEEDS ?? '21').split(',').map(Number)) console.log(summary(seed, cfg ?? {}, conquerRun(seed, cfg)));
  }, 600_000);
});
