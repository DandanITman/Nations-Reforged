// Traps and active defenses (docs/TECH.md section 23.3, GDD 8.8): placing, arming, firing with their
// chances, charges, cooldowns, spent and re-armed traps, scouts finding them, gate and tower traps,
// hosts that fall, and determinism.

import { describe, expect, it } from 'vitest';
import { hpPerMan } from '../../src/data/counters';
import { getTrap, TRAP_ARM_TIME, TRAP_LIMIT, TRAP_REVEAL_RADIUS } from '../../src/data/traps';
import { poolHp } from '../../src/sim/combat/health';
import { applyFortCommand, rearmOffer, stepForts, trapProblem } from '../../src/sim/forts';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, Squad, Trap } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, fortTicks, makeWorld, ofKind, rich } from './fortsHelpers';

/** Player 0 (Japan) with a city at (100, 100) and plenty of resources. */
function setup(seed = 1): World {
  const w = makeWorld(flat(300), seed);
  addCity(w, 0, 100, 100, 0, false);
  rich(w, 0);
  return w;
}

function place(w: World, trap: string, x: number, z: number, host = -1): Trap | undefined {
  const before = w.traps.length;
  applyFortCommand(w, { kind: 'placeTrap', player: 0, trap, x, z, host });
  return w.traps.length > before ? w.traps[w.traps.length - 1] : undefined;
}

/** Put every soldier of a squad within `r` of (x, z) (a ring of positions). */
function crowd(sq: Squad, x: number, z: number, r: number): void {
  sq.soldiers.forEach((so, i) => {
    const a = (i / sq.soldiers.length) * Math.PI * 2;
    const d = r * (0.3 + 0.6 * ((i * 7) % 10) / 10);
    so.pos.x = so.prevPos.x = x + Math.sin(a) * d;
    so.pos.z = so.prevPos.z = z + Math.cos(a) * d;
  });
  sq.anchor.x = x;
  sq.anchor.z = z;
}

const arm = (w: World): void => {
  fortTicks(w, Math.ceil(TRAP_ARM_TIME / 0.05) + 1, stepForts);
};

describe('placing', () => {
  it('checks nation, age, ground, territory, buildings, spacing and the city limit', () => {
    const w = setup();
    expect(trapProblem(w, 0, 'nope', 100, 130, -1)).toBe('Unknown trap');
    expect(trapProblem(w, 0, 'sand_pit', 100, 130, -1)).toBe('Not for your nation');
    expect(trapProblem(w, 0, 'caltrops', 100, 130, -1)).toBe('Needs the Classical Age');
    expect(trapProblem(w, 0, 'spike_pit', 100, 100, -1)).toBe('Not on a building');
    expect(trapProblem(w, 0, 'spike_pit', 250, 250, -1)).toBe('Must be in your territory');
    expect(trapProblem(w, 0, 'spike_pit', 100, 130, -1)).toBeNull();
    expect(trapProblem(w, 0, 'rock_drop', 100, 130, -1)).not.toBeNull();
    const t = place(w, 'spike_pit', 100, 130)!;
    expect(t.state).toBe('arming');
    expect(t.timer).toBe(TRAP_ARM_TIME);
    expect(t.charges).toBe(getTrap('spike_pit')!.charges);
    expect(t.seenBy).toBe(1);
    expect(trapProblem(w, 0, 'spike_pit', 101, 130, -1)).toBe('Too close to another trap');
    for (let k = 1; k < TRAP_LIMIT[1]!; k++) expect(place(w, 'spike_pit', 70 + k * 8, 140)).toBeDefined();
    expect(trapProblem(w, 0, 'spike_pit', 100, 160, -1)).toBe('Trap limit reached');
  });

  it('pays the cost, refuses when poor', () => {
    const w = setup();
    const before = w.player(0).resources.timber;
    place(w, 'bamboo_stakes', 100, 130);
    expect(before - w.player(0).resources.timber).toBe(getTrap('bamboo_stakes')!.cost.timber);
    w.player(0).resources.timber = 0;
    const seq = w.events.lastSeq;
    expect(place(w, 'bamboo_stakes', 100, 150)).toBeUndefined();
    const refused: string[] = [];
    w.events.forEachSince(seq, (e) => {
      if (e.kind === 'refused') refused.push(e.reason);
    });
    expect(refused).toEqual(['Not enough Timber']);
  });
});

describe('firing', () => {
  it('arms, fires on enemies with its chances, cools down, goes spent and re-arms', () => {
    const w = setup();
    const t = place(w, 'spike_pit', 100, 140)!;
    const def = getTrap('spike_pit')!;
    // An enemy before it is armed: nothing happens.
    const sq = w.spawnSquad(1, 'en_billman', { x: 100, z: 140 }, 0);
    crowd(sq, 100, 140, def.radius);
    let log = fortTicks(w, Math.round((TRAP_ARM_TIME - 1) / 0.05), stepForts);
    expect(ofKind(log, 'trapFired').length).toBe(0);
    expect(t.state).toBe('arming');
    log = fortTicks(w, 40, stepForts);
    const fired = ofKind(log, 'trapFired');
    expect(fired.length).toBe(1);
    expect(fired[0]!.trap).toBe(t.id);
    expect(fired[0]!.trapType).toBe('spike_pit');
    const hurt = ofKind(log, 'death').filter((e) => e.cause === 'trap').length + ofKind(log, 'wound').filter((e) => e.cause === 'trap').length;
    expect(hurt).toBeGreaterThan(0);
    // The enemy saw it.
    expect(t.seenBy & 2).toBe(2);
    expect(ofKind(log, 'trapRevealed').some((e) => e.by === 1)).toBe(true);
    expect(t.charges).toBe(def.charges - 1);
    // Cooldown, then the last charge.
    crowd(sq, 100, 140, def.radius);
    log = fortTicks(w, Math.round(def.cooldown / 0.05) + 10, stepForts);
    expect(ofKind(log, 'trapFired').length).toBe(1);
    expect(t.state).toBe('spent');
    expect(t.charges).toBe(0);
    crowd(sq, 100, 140, def.radius);
    expect(ofKind(fortTicks(w, 40, stepForts), 'trapFired').length).toBe(0);
    // Re-arm: pay, arm, fire again.
    expect(rearmOffer(w, 0, t.id)!.problem).toBeNull();
    const before = w.player(0).resources.timber;
    applyFortCommand(w, { kind: 'rearmTrap', player: 0, trap: t.id });
    expect(before - w.player(0).resources.timber).toBe(def.rearmCost.timber);
    expect(t.state).toBe('arming');
    expect(t.charges).toBe(def.charges);
    expect(rearmOffer(w, 0, t.id)!.problem).toBe('Trap is arming');
    arm(w);
    expect(t.state === 'armed' || t.charges < def.charges).toBe(true);
  });

  it('kills about killChance and wounds about woundChance of the soldiers in its area', () => {
    // Round 13 (HP pool): a kill takes one man's HP off the squad pool and a wound half of it, so two
    // wounds in one squad add up to a death. What the trap takes is the HP lost per man in its area.
    const w = setup(7);
    const def = getTrap('bamboo_stakes')!;
    let soldiers = 0;
    let lost = 0;
    for (let k = 0; k < 40; k++) {
      const t: Trap = { id: w.newTrapId(), type: def.id, owner: 0, x: 60 + (k % 8) * 10, z: 120 + Math.floor(k / 8) * 10, host: -1, state: 'armed', charges: def.charges, timer: 0, seenBy: 1 };
      w.addTrap(t);
      const sq = w.spawnSquad(1, 'en_billman', { x: t.x, z: t.z }, 0);
      crowd(sq, t.x, t.z, def.radius);
      soldiers += sq.soldiers.length;
      const log = fortTicks(w, 6, stepForts);
      expect(ofKind(log, 'trapFired').length).toBe(1);
      expect(ofKind(log, 'death').filter((e) => e.cause === 'trap').length + ofKind(log, 'wound').filter((e) => e.cause === 'trap').length).toBeGreaterThan(0);
      lost += (sq.soldiers.length * hpPerMan(sq.type) - poolHp(sq)) / hpPerMan(sq.type);
      w.removeTrap(t.id);
      sq.destroyed = true;
      w.squads.splice(w.squads.indexOf(sq), 1);
    }
    expect(soldiers).toBeGreaterThan(400);
    const want = def.killChance + 0.5 * def.woundChance;
    expect(lost / soldiers).toBeGreaterThan(want - 0.07);
    expect(lost / soldiers).toBeLessThan(want + 0.07);
  });

  it('never kills siege or gun crews outright, and leaves its owner alone', () => {
    const w = setup(3);
    const t = place(w, 'bamboo_stakes', 100, 140)!;
    arm(w);
    const gun = w.spawnSquad(1, 'en_saker', { x: 100, z: 140 }, 0);
    crowd(gun, 100, 140, 2.5);
    const own = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 140 }, 0);
    crowd(own, 100, 140, 2.5);
    const log = fortTicks(w, 10, stepForts);
    expect(ofKind(log, 'trapFired').length).toBe(1);
    // A crewman is only wounded (half a man's HP); two such wounds in the crew add up to a death (round 13 pool).
    const deaths = ofKind(log, 'death');
    const wounds = ofKind(log, 'wound');
    expect(deaths.every((e) => e.squad === gun.id)).toBe(true);
    expect(wounds.every((e) => e.squad === gun.id)).toBe(true);
    expect(deaths.length * 2).toBeLessThanOrEqual(deaths.length + wounds.length + 1);
    expect(own.soldiers.every((so) => so.alive)).toBe(true);
    expect(own.hurt).toBe(0);
    void t;
  });
});

describe('scouts', () => {
  it('reveal hidden traps they come close to', () => {
    const w = setup();
    const t = place(w, 'spike_pit', 100, 140)!;
    const scout = w.spawnSquad(1, 'en_scout', { x: 100 + TRAP_REVEAL_RADIUS + 10, z: 140 }, 0);
    let log = fortTicks(w, 20, stepForts);
    expect(ofKind(log, 'trapRevealed').length).toBe(0);
    expect(t.seenBy & 2).toBe(0);
    for (const so of scout.soldiers) {
      so.pos.x = so.prevPos.x = 100 + TRAP_REVEAL_RADIUS - 3;
      so.pos.z = so.prevPos.z = 140;
    }
    log = fortTicks(w, 20, stepForts);
    const rev = ofKind(log, 'trapRevealed');
    expect(rev.length).toBe(1);
    expect(rev[0]!.by).toBe(1);
    expect(rev[0]!.owner).toBe(0);
    expect(t.seenBy & 2).toBe(2);
    // Once only; and own scouts reveal nothing.
    expect(ofKind(fortTicks(w, 40, stepForts), 'trapRevealed').length).toBe(0);
    w.spawnSquad(0, 'jp_scout', { x: 100, z: 145 }, 0);
    expect(ofKind(fortTicks(w, 40, stepForts), 'trapRevealed').length).toBe(0);
  });
});

/** A finished gate (of depth `gateDepth`) and tower of player 0 near its city (as a ring would have them). */
function pieces(w: World, gateDepth = 4): { gate: Building; tower: Building } {
  const city = w.cities[0]!;
  const gate = addBuilding(w, 'gate', 0, city.id, 100, 140);
  gate.d = gateDepth;
  gate.fort = { ring: 1, layout: 'tight', era: 2, material: 'stone', buildTime: 48, paid: {}, weapon: null, height: 8 };
  const tower = addBuilding(w, 'tower', 0, city.id, 130, 140);
  tower.fort = { ring: 1, layout: 'tight', era: 2, material: 'stone', buildTime: 48, paid: {}, weapon: 'guns', height: 11 };
  fortTicks(w, 1, stepForts);
  return { gate, tower };
}

describe('gate and tower traps', () => {
  it('go on an own finished host and fire at the gate or the wall foot only', () => {
    const w = setup(9);
    w.player(0).age = 3;
    const { gate, tower } = pieces(w);
    expect(trapProblem(w, 0, 'hot_oil', 0, 0, tower.id)).toBe('Must go on your gate');
    gate.state = 'site';
    expect(trapProblem(w, 0, 'hot_oil', 0, 0, gate.id)).toBe('The gate is not finished');
    gate.state = 'done';
    expect(trapProblem(w, 0, 'hot_oil', 0, 0, gate.id)).toBeNull();
    const oil = place(w, 'hot_oil', 0, 0, gate.id)!;
    expect(oil.host).toBe(gate.id);
    expect(oil.x).toBe(gate.x);
    expect(trapProblem(w, 0, 'hot_oil', 0, 0, gate.id)).toBe('Already has this trap');
    const drop = place(w, 'rock_drop', 0, 0, tower.id)!;
    expect(drop.host).toBe(tower.id);
    // Tower traps hit the wall foot in front of the tower.
    expect(Math.hypot(drop.x - tower.x, drop.z - tower.z)).toBeGreaterThan(tower.d * 0.5);
    arm(w);
    // An enemy 8 m from the gate: out of the hot oil's 4 m.
    const sq = w.spawnSquad(1, 'en_billman', { x: gate.x, z: gate.z - 9 }, 0);
    crowd(sq, gate.x, gate.z - 9, 1);
    expect(ofKind(fortTicks(w, 20, stepForts), 'trapFired').length).toBe(0);
    crowd(sq, gate.x, gate.z, 2);
    const log = fortTicks(w, 10, stepForts);
    expect(ofKind(log, 'trapFired').map((e) => e.trap)).toEqual([oil.id]);
    // At the wall foot of the tower.
    crowd(sq, drop.x, drop.z, 2);
    const log2 = fortTicks(w, 10, stepForts);
    expect(ofKind(log2, 'trapFired').map((e) => e.trap)).toEqual([drop.id]);
  });

  it('reach enemies at the face of a deep gatehouse, outside its closed cells', () => {
    const w = setup(4);
    w.player(0).age = 3;
    // An era 3 earth gatehouse is 7 m deep: its closed cells reach past murder holes' 3 m from the centre.
    const { gate } = pieces(w, 7);
    const holes = place(w, 'murder_holes', 0, 0, gate.id)!;
    arm(w);
    const nav = w.map.nav;
    const sq = w.spawnSquad(1, 'en_billman', { x: gate.x, z: gate.z - 12 }, 0);
    // Well clear of the gate (beyond its face plus the radius): nothing.
    crowd(sq, gate.x, gate.z - 12, 1.5);
    expect(ofKind(fortTicks(w, 20, stepForts), 'trapFired').length).toBe(0);
    // At the outer face, on cells an enemy may stand on.
    const z = gate.z - gate.d * 0.5 - 2;
    crowd(sq, gate.x, z, 1.2);
    nav.mover = 1;
    for (const so of sq.soldiers) expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
    nav.mover = -1;
    expect(sq.soldiers.every((so) => Math.hypot(so.pos.x - gate.x, so.pos.z - gate.z) > getTrap('murder_holes')!.radius)).toBe(true);
    expect(ofKind(fortTicks(w, 10, stepForts), 'trapFired').map((e) => e.trap)).toEqual([holes.id]);
  });

  it('refuse re-arming a trap that is not the player\'s', () => {
    const w = setup();
    const t = place(w, 'spike_pit', 100, 140)!;
    t.state = 'spent';
    t.charges = 0;
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'rearmTrap', player: 1, trap: t.id });
    applyFortCommand(w, { kind: 'rearmTrap', player: 0, trap: 9999 });
    const refused: string[] = [];
    w.events.forEachSince(seq, (e) => {
      if (e.kind === 'refused') refused.push(e.reason);
    });
    expect(refused).toEqual(['Not your trap', 'Not your trap']);
    expect(t.state).toBe('spent');
  });

  it('go when their host is razed or changes hands', () => {
    const w = setup();
    w.player(0).age = 3;
    const { gate, tower } = pieces(w);
    place(w, 'hot_oil', 0, 0, gate.id);
    place(w, 'rock_drop', 0, 0, tower.id);
    expect(w.traps.length).toBe(2);
    razeBuilding(w, gate);
    fortTicks(w, 1, stepForts);
    expect(w.traps.map((t) => t.host)).toEqual([tower.id]);
    tower.owner = 1;
    fortTicks(w, 1, stepForts);
    expect(w.traps.length).toBe(0);
  });
});

describe('determinism', () => {
  it('two equal worlds fire the same way', () => {
    const run = (): string => {
      const w = setup(11);
      w.player(0).age = 3;
      const { gate } = pieces(w);
      place(w, 'spike_pit', 100, 160);
      place(w, 'murder_holes', 0, 0, gate.id);
      arm(w);
      const a = w.spawnSquad(1, 'en_billman', { x: 100, z: 160 }, 0);
      const b = w.spawnSquad(1, 'en_billman', { x: 100, z: 140 }, 0);
      crowd(a, 100, 160, 2.5);
      crowd(b, 100, 140, 3);
      const log = fortTicks(w, 400, stepForts);
      return JSON.stringify({
        log: log.map((e) => [e.kind, e.tick, 'soldier' in e ? e.soldier : 0]),
        traps: w.traps,
        alive: [a, b].map((s) => [s.hurt, s.soldiers.map((so) => so.alive)]),
      });
    };
    expect(run()).toBe(run());
  });
});
