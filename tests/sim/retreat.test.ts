// Retreat (GDD 10.3, docs/TECH.md section 32): the Retreat button for an army and for selected squads.
// Each squad runs to the nearest own city at its own run speed, takes no orders, does not fight back and
// takes 25% less damage (takenShare()). An army defends the city once there; a lone squad holds.

import { describe, expect, it } from 'vitest';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { RETREAT, RETREATING } from '../../src/data/armies';
import type { PlayerInfo } from '../../src/data/players';
import { retreatCity } from '../../src/sim/armies';
import { spared, takenShare } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { cityCoreAt } from '../../src/sim/economy';
import { FORCED_MARCH_SPEED, skillProblem } from '../../src/sim/generals';
import type { Army, City, Command, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed = 1, size = 700): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  return new World(map, { players: PLAYERS, seed });
}

/** Step `seconds` (stops early once `until` holds), logging events. Returns the seconds run. */
function run(w: World, seconds: number, log: SimEvent[] = [], until?: () => boolean): number {
  let seq = w.events.lastSeq;
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    if (until?.()) return (t + 1) / 20;
  }
  return seconds;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

function spawn(w: World, owner: number, types: string[], x: number, z: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x, z: z + i * 16 }, -Math.PI / 2));
}

function makeArmy(w: World, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player: squads[0]!.owner, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

function retreat(w: World, squads: Squad[], log: SimEvent[] = []): void {
  w.issue({ kind: 'retreat', player: squads[0]!.owner, squadIds: squads.map((s) => s.id) });
  run(w, 0.05, log);
}

const hallOf = (w: World, c: City) => w.getBuilding(c.townHall)!;
const near = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);

describe('retreat', () => {
  it('an army runs home at run speed, each squad on its own, then defends the city', () => {
    const w = world();
    const home = addCity(w, 0, 80, 350);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer'], 580, 330);
    const a = makeArmy(w, s);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 580, z: 350, r: 40 } as never });
    run(w, 1);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'retreat' } });
    run(w, 1.5);
    expect(a.order.kind).toBe('retreat');
    for (const q of s) {
      expect(q.retreating).toBe(true);
      expect(retreatCity(q)).toBe(home.id);
    }
    expect(a.label).toBe(`Retreating to ${home.name}`);
    const th = hallOf(w, home);
    const d = near(s[0]!, th.x, th.z);
    const took = run(w, 400, [], () => s.every((q) => !q.retreating));
    // The old legs took 2.2 m/s for 3.0 m/s soldiers; now each squad runs at its own pace.
    expect(took).toBeLessThan((1.3 * d) / s[0]!.type.runSpeed);
    for (const q of s) expect(near(q, th.x, th.z)).toBeLessThan(60);
    run(w, 1.5);
    expect(a.order).toEqual({ kind: 'defendCity', city: home.id });
  });

  it('a priest in a retreating army runs home with it (play-test round 10)', () => {
    const w = world();
    const home = addCity(w, 0, 80, 350);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_priest'], 580, 330);
    const a = makeArmy(w, s);
    const priest = s[1]!;
    expect(a.squads).toContain(priest.id);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'retreat' } });
    run(w, 1.5);
    expect(priest.retreating).toBe(true);
    expect(retreatCity(priest)).toBe(home.id);
  });

  it('a gun runs at its own run speed (the old march waited for it at a walk)', () => {
    const w = world();
    const home = addCity(w, 0, 80, 350);
    const [gun] = spawn(w, 0, ['jp_ozutsu'], 330, 350);
    retreat(w, [gun!]);
    expect(gun!.retreating).toBe(true);
    const th = hallOf(w, home);
    const d = near(gun!, th.x, th.z);
    const took = run(w, 600, [], () => !gun!.retreating);
    expect(gun!.retreating).toBe(false);
    expect(took).toBeLessThan((1.4 * d) / gun!.type.runSpeed);
    expect(gun!.type.runSpeed).toBeGreaterThan(gun!.type.walkSpeed);
  });

  it('part of an army leaves it; a whole army in the list retreats as an army', () => {
    const w = world();
    addCity(w, 0, 80, 350);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 500, 330);
    const a = makeArmy(w, s);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 380, z: 240, r: 35 } });
    run(w, 1);
    retreat(w, [s[0]!]);
    expect(s[0]!.retreating).toBe(true);
    expect(s[0]!.army).toBe(-1);
    expect(a.squads).toEqual([s[1]!.id, s[2]!.id]);
    expect(a.order.kind).toBe('attackRegion');
    expect(s[1]!.retreating).toBe(false);
    retreat(w, [s[1]!, s[2]!]);
    expect(a.order.kind).toBe('retreat');
    expect(s[1]!.army).toBe(a.id);
    expect(s[1]!.retreating && s[2]!.retreating).toBe(true);
  });

  it('a retreating squad ignores move, stop, attack and stance; its army refuses orders', () => {
    const w = world();
    const home = addCity(w, 0, 80, 350);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 500, 330);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 520, z: 420 }, 0);
    const a = makeArmy(w, s);
    retreat(w, s);
    expect(a.order.kind).toBe('retreat');
    const goal = s[0]!.order.kind === 'move' ? { ...s[0]!.order.target } : null;
    expect(goal).not.toBeNull();
    const stance = s[0]!.stance;
    const ids = s.map((q) => q.id);
    const cmds: Command[] = [
      { kind: 'move', squadIds: ids, target: { x: 600, z: 600 }, facing: null, frontage: null },
      { kind: 'stop', squadIds: ids },
      { kind: 'attack', squadIds: ids, target: enemy.id },
      { kind: 'setStance', squadIds: ids, stance: stance === 'holdFire' ? 'aggressive' : 'holdFire' },
    ];
    for (const c of cmds) {
      w.issue(c);
      run(w, 0.05);
      expect(s[0]!.order.kind).toBe('move');
      expect(s[0]!.order.kind === 'move' && s[0]!.order.target).toEqual(goal);
      expect(s[0]!.stance).toBe(stance);
      expect(s[0]!.target).toBe(-1);
    }
    const log: SimEvent[] = [];
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'defendCity', city: home.id } });
    run(w, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual([RETREATING]);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'retreat' } });
    run(w, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual([RETREATING, 'Already retreating']);
  });

  it('does not fight back: no swings, no shots from the retreating squads', () => {
    const w = world();
    addCity(w, 0, 80, 350);
    const mine = spawn(w, 0, ['jp_yari_ashigaru', 'jp_bushi_archer'], 400, 340);
    const foes = [w.spawnSquad(1, 'en_billman', { x: 392, z: 340 }, Math.PI / 2), w.spawnSquad(1, 'en_billman', { x: 392, z: 356 }, Math.PI / 2)];
    w.issue({ kind: 'attack', squadIds: foes.map((f) => f.id), target: mine[0]!.id });
    const log: SimEvent[] = [];
    run(w, 4, log);
    retreat(w, mine, log);
    const from = log.length;
    // A pursuer may catch the retreat for PIN_HOLD s (pin.ts): it fights back then, by design. Note the
    // ticks while caught (and a swing clip after) and leave those swings out.
    const cs = combatStateOf(w);
    const held = new Set<number>();
    run(w, 20, log, () => {
      for (const q of mine) {
        if (w.time < cs.scs[w.squads.indexOf(q)]!.caughtUntil + 1) held.add(w.tick);
      }
      return false;
    });
    const mineSoldiers = new Set(mine.flatMap((q) => q.soldiers.map((so) => so.id)));
    const after = log.slice(from);
    expect(ofKind(after, 'swing').filter((e) => mineSoldiers.has(e.attacker) && !held.has(e.tick))).toHaveLength(0);
    expect(ofKind(after, 'shot').filter((e) => mine.some((q) => q.id === e.squad))).toHaveLength(0);
  });

  it('re-targets when its city is lost; with no city left it stops and holds', () => {
    const w = world();
    const a = addCity(w, 0, 80, 350);
    const b = addCity(w, 0, 620, 100);
    const [sq] = spawn(w, 0, ['jp_yari_ashigaru'], 300, 350);
    retreat(w, [sq!]);
    expect(retreatCity(sq!)).toBe(a.id);
    run(w, 3);
    a.owner = 1;
    run(w, 0.5);
    expect(sq!.retreating).toBe(true);
    expect(retreatCity(sq!)).toBe(b.id);
    b.owner = 1;
    run(w, 0.5);
    expect(sq!.retreating).toBe(false);
    expect(sq!.order.kind).toBe('hold');
  });

  it('ends within the replan bound when the city cannot be reached', () => {
    const w = world();
    const home = addCity(w, 0, 120, 350);
    // A closed ring of blocked ground around the city.
    const nav = w.map.nav;
    for (let k = 0; k < 720; k++) {
      const t = (k / 720) * Math.PI * 2;
      for (const r of [44, 45, 46]) nav.setCell(nav.cellX(120 + Math.sin(t) * r), nav.cellZ(350 + Math.cos(t) * r), 0);
    }
    nav.version++;
    const [sq] = spawn(w, 0, ['jp_yari_ashigaru'], 300, 350);
    retreat(w, [sq!]);
    const bound = 120 / sq!.type.runSpeed + (RETREAT.replans + 1) * (RETREAT.stuck + 1);
    run(w, bound, [], () => !sq!.retreating);
    expect(sq!.retreating).toBe(false);
    expect(near(sq!, home.x, home.z)).toBeGreaterThan(44);
  });

  it('is refused with no own city', () => {
    const w = world();
    const [sq] = spawn(w, 0, ['jp_yari_ashigaru'], 300, 350);
    const log: SimEvent[] = [];
    retreat(w, [sq!], log);
    expect(sq!.retreating).toBe(false);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['No city to fall back to']);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 320, z: 350 }, 0);
    addCity(w, 0, 80, 350);
    retreat(w, [citizen], log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['No city to fall back to', 'Select military squads']);
  });

  it('takenShare(): a retreating squad takes RETREAT.damage of each hit (round 13 pool), no rng draw', () => {
    const w1 = world(9);
    const w2 = world(9);
    const [sq] = spawn(w1, 0, ['jp_yari_ashigaru'], 300, 350);
    expect(takenShare(w1, sq!)).toBe(1);
    sq!.retreating = true;
    expect(takenShare(w1, sq!)).toBeCloseTo(RETREAT.damage);
    expect(spared(w1, sq!)).toBe(false);
    expect(w1.rng.next()).toBe(w2.rng.next());
  });

  it('an army on a long retreat casts Forced March; Rally and Inspire wait', () => {
    const w = world(2, 900);
    addCity(w, 0, 80, 450);
    const s = [w.spawnSquad(0, 'jp_taisho', { x: 800, z: 450 }, 0), w.spawnSquad(0, 'jp_yari_ashigaru', { x: 800, z: 470 }, 0)];
    const a = makeArmy(w, s);
    const g = w.getSquad(a.general)!;
    expect(a.autoSkills.forcedMarch).toBe(true);
    const log: SimEvent[] = [];
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'retreat' } });
    run(w, 0.05, log);
    expect(g.retreating).toBe(true);
    // The brain casts it at once, so it is cooling down now, not refused for the retreat.
    expect(skillProblem(w, g, 'forcedMarch')).not.toBe('The general is retreating');
    expect(skillProblem(w, g, 'rally')).toBe('The general is retreating');
    expect(skillProblem(w, g, 'inspire')).toBe('The general is retreating');
    let fast = s[1]!.speedMult === FORCED_MARCH_SPEED;
    run(w, 20, log, () => (fast ||= s[1]!.speedMult === FORCED_MARCH_SPEED) && false);
    expect(ofKind(log, 'skillUsed').map((e) => e.skill)).toEqual(['forcedMarch']);
    expect(fast).toBe(true);
    expect(s.every((q) => q.retreating)).toBe(true);
  });

  it('a lone retreating general may not cast Forced March', () => {
    const w = world();
    addCity(w, 0, 80, 350);
    const [g] = spawn(w, 0, ['jp_taisho'], 500, 350);
    retreat(w, [g!]);
    expect(g!.retreating).toBe(true);
    expect(skillProblem(w, g!, 'forcedMarch')).toBe('The general is retreating');
  });

  it('squads retreating together gather inside the city core and heal there', () => {
    const w = world(3);
    const home = addCity(w, 0, 120, 350);
    const s: Squad[] = [];
    for (let i = 0; i < 12; i++) {
      s.push(w.spawnSquad(0, i % 3 === 2 ? 'jp_bushi_archer' : 'jp_yari_ashigaru', { x: 520, z: 250 + i * 18 }, -Math.PI / 2));
    }
    for (const q of s) woundSquad(q, 1);
    retreat(w, s);
    run(w, 300, [], () => s.every((q) => !q.retreating));
    expect(s.every((q) => !q.retreating)).toBe(true);
    run(w, 40);
    for (const q of s) {
      expect(cityCoreAt(w, 0, q.anchor.x, q.anchor.z), `squad ${q.id}`).toBe(home);
      expect(woundSteps(q), `squad ${q.id} healed`).toBe(0);
    }
  });

  it('is deterministic', () => {
    const script = (): string => {
      const w = world(3);
      addCity(w, 0, 80, 350);
      const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_bushi_archer', 'jp_ozutsu'], 450, 330);
      const foe = w.spawnSquad(1, 'en_billman', { x: 440, z: 340 }, Math.PI / 2);
      w.issue({ kind: 'attack', squadIds: [foe.id], target: s[0]!.id });
      run(w, 3);
      retreat(w, s);
      run(w, 60);
      return JSON.stringify(s.map((q) => [q.anchor.x.toFixed(4), q.anchor.z.toFixed(4), q.retreating, q.soldiers.filter((so) => so.alive).length]));
    };
    expect(script()).toBe(script());
  });
});
