// Alerts (docs/TECH.md section 24.6, GDD 11): attack spots and their glow, attack alerts per region and
// cooldown, attribution of far shots, bursts, structure hits, plough shot and traps, city and objective
// losses, missing routes, idle squads, low income, the neutral side, real combat and determinism.

import { describe, expect, it } from 'vitest';
import type { AlertKind } from '../../src/data/alerts';
import { ALERTS, ATTACK_GLOW } from '../../src/data/alerts';
import type { PlayerInfo } from '../../src/data/players';
import { idleCount, stepAlerts } from '../../src/sim/alerts';
import { LOW_INCOME } from '../../src/sim/alerts/tuning';
import type { SimEvent, Soldier, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

type AlertEvent = Extract<SimEvent, { kind: 'alert' }> & { count?: number };

const NEUTRAL: PlayerInfo = { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true };

/** 400 m flat world with two regions: West (x below 200) and East. */
function makeWorld(players: PlayerInfo[] = PLAYERS): World {
  const map = flatMap(400);
  map.regions.push({ id: 0, name: 'West', x: 100, z: 200 }, { id: 1, name: 'East', x: 300, z: 200 });
  return new World(map, { players, seed: 3 });
}

/** Steps alerts only (no other module), collecting the alert events. */
class Driver {
  readonly alerts: AlertEvent[] = [];
  private seq = 0;
  constructor(readonly w: World) {}

  tick(n = 1): void {
    const w = this.w;
    for (let i = 0; i < n; i++) {
      w.events.trim(w.tick);
      stepAlerts(w, SIM_DT);
      this.seq = w.events.forEachSince(this.seq, (e) => {
        if (e.kind === 'alert') this.alerts.push(e as AlertEvent);
      });
      w.tick++;
      w.time += SIM_DT;
    }
  }

  seconds(s: number): void {
    this.tick(Math.round(s / SIM_DT));
  }

  of(kind: AlertKind, owner = 0): AlertEvent[] {
    return this.alerts.filter((a) => a.alert === kind && a.owner === owner);
  }
}

function blow(w: World, attacker: Soldier, victim: Soldier, victimSquad: Squad, result: 'wound' | 'kill' = 'wound'): void {
  w.events.push({ kind: 'swing', attacker: attacker.id, target: victim.id, result }, w.tick);
  if (result === 'wound') w.events.push({ kind: 'wound', soldier: victim.id, squad: victimSquad.id, cause: 'melee' }, w.tick);
  else w.events.push({ kind: 'death', soldier: victim.id, squad: victimSquad.id, cause: 'melee', dirX: 0, dirZ: 1, force: 0.2 }, w.tick);
}

function place(so: Soldier, x: number, z: number): void {
  so.pos.x = x;
  so.pos.z = z;
}

describe('attack alerts', () => {
  it('one alert per region per cooldown; the spot glows while hits continue and fades after', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 100, z: 205 }, Math.PI);
    // 30 s of blows: one spot, one alert.
    for (let t = 0; t < 600; t++) {
      blow(w, b.soldiers[t % b.soldiers.length]!, a.soldiers[t % a.soldiers.length]!, a);
      d.tick();
    }
    expect(d.of('attack')).toHaveLength(1);
    expect(d.of('attack')[0]!.region).toBe(0);
    expect(d.of('attack', 1)).toHaveLength(0);
    expect(w.attackSpots).toHaveLength(1);
    const spot = w.attackSpots[0]!;
    expect(spot.owner).toBe(0);
    expect(spot.region).toBe(0);
    expect(spot.first).toBe(0);
    expect(w.time - spot.last).toBeLessThan(SIM_DT * 1.5);
    // It keeps glowing for the hold time after the last hit, then goes.
    d.seconds(ATTACK_GLOW.hold - 1);
    expect(w.attackSpots).toHaveLength(1);
    d.seconds(1.5);
    expect(w.attackSpots).toHaveLength(0);
    // A new spot after the cooldown sounds again.
    expect(w.time).toBeGreaterThan(ALERTS.attack.cooldown);
    blow(w, b.soldiers[0]!, a.soldiers[0]!, a);
    d.tick();
    expect(d.of('attack')).toHaveLength(2);
    // Another spot in the same region inside the cooldown glows but stays quiet.
    place(a.soldiers[1]!, 100, 320);
    blow(w, b.soldiers[0]!, a.soldiers[1]!, a);
    d.tick();
    expect(w.attackSpots).toHaveLength(2);
    expect(d.of('attack')).toHaveLength(2);
    // A hit in another region sounds at once.
    place(a.soldiers[2]!, 300, 200);
    blow(w, b.soldiers[0]!, a.soldiers[2]!, a, 'kill');
    d.tick();
    expect(w.attackSpots).toHaveLength(3);
    const third = d.of('attack')[2]!;
    expect(third.region).toBe(1);
    expect(third.x).toBe(300);
    expect(third.z).toBe(200);
    expect(third.count).toBe(1);
  });

  it('hits close together merge into one spot', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 100, z: 205 }, Math.PI);
    blow(w, b.soldiers[0]!, a.soldiers[0]!, a);
    d.tick();
    place(a.soldiers[3]!, 100 + ATTACK_GLOW.radius * 0.8, 200);
    blow(w, b.soldiers[0]!, a.soldiers[3]!, a);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    expect(w.attackSpots[0]!.last).toBeCloseTo(SIM_DT, 9);
  });

  it('own blows, allied blows and attrition raise nothing', () => {
    const players: PlayerInfo[] = [{ ...PLAYERS[0]!, team: 1 }, { ...PLAYERS[1]!, team: 2 }, { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 1 }];
    const w = makeWorld(players);
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const c = w.spawnSquad(2, 'eg_fatimid_spear', { x: 100, z: 205 }, Math.PI);
    // An enemy stands close by, but the blow came from a friend.
    w.spawnSquad(1, 'en_billman', { x: 110, z: 200 }, 0);
    blow(w, a.soldiers[1]!, a.soldiers[0]!, a);
    blow(w, c.soldiers[0]!, a.soldiers[2]!, a);
    w.events.push({ kind: 'death', soldier: a.soldiers[4]!.id, squad: a.id, cause: 'attrition', dirX: 0, dirZ: 1, force: 0.1 }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(0);
    expect(d.alerts).toHaveLength(0);
  });

  it('a hit with no known shooter needs an enemy squad within 40 m', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 100, z: 300 }, Math.PI);
    w.events.push({ kind: 'wound', soldier: a.soldiers[0]!.id, squad: a.id, cause: 'charge' }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(0);
    b.anchor.z = 230;
    w.events.push({ kind: 'wound', soldier: a.soldiers[0]!.id, squad: a.id, cause: 'charge' }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    expect(d.of('attack')).toHaveLength(1);
  });

  it('far archers are found through their shot and its impact', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_longbowman', { x: 100, z: 350 }, Math.PI);
    const shooter = b.soldiers[0]!;
    w.events.push({ kind: 'shot', shooter: shooter.id, squad: b.id, projectile: 77, weapon: 'longbow', x: 100, y: 1.5, z: 350 }, w.tick);
    d.tick(40);
    const v = a.soldiers[0]!;
    w.events.push({ kind: 'impact', projectile: 77, projectileKind: 'arrow', target: v.id, result: 'wound', x: v.pos.x, y: 1.2, z: v.pos.z }, w.tick);
    w.events.push({ kind: 'wound', soldier: v.id, squad: a.id, cause: 'arrow' }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    expect(d.of('attack')).toHaveLength(1);
  });

  it('bursts, plough shot, tower canister and traps find their owner', () => {
    // A siege stone bursts among the soldiers.
    const w = makeWorld();
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 300, z: 380 }, 0);
    w.events.push({ kind: 'shot', shooter: b.soldiers[0]!.id, squad: b.id, projectile: 5, weapon: 'trebuchet', x: 300, y: 10, z: 380 }, w.tick);
    d.tick(60);
    w.events.push({ kind: 'impact', projectile: 5, projectileKind: 'stone', target: -1, result: 'miss', x: 100, y: 5, z: 200 }, w.tick);
    w.events.push({ kind: 'death', soldier: a.soldiers[0]!.id, squad: a.id, cause: 'stone', dirX: 0, dirZ: 1, force: 1 }, w.tick);
    d.tick();
    expect(w.attackSpots.map((s) => s.owner)).toEqual([0]);

    // Round shot ploughing through a line, still in flight.
    const w2 = makeWorld();
    const d2 = new Driver(w2);
    const a2 = w2.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const v = a2.soldiers[0]!;
    w2.projectiles.push({ id: 9, kind: 'roundshot', owner: 1, shooter: -1, building: -1, x: v.pos.x + 2, y: 1, z: v.pos.z, px: v.pos.x + 6, py: 1, pz: v.pos.z, vx: -80, vy: 0, vz: 0 });
    w2.events.push({ kind: 'death', soldier: v.id, squad: a2.id, cause: 'roundshot', dirX: -1, dirZ: 0, force: 1 }, w2.tick);
    d2.tick();
    expect(w2.attackSpots).toHaveLength(1);
    // A ball that ploughs men and strikes a wall on the same tick: the impact comes after the deaths.
    const b2 = w2.spawnSquad(1, 'en_billman', { x: 380, z: 380 }, 0);
    w2.events.push({ kind: 'shot', shooter: b2.soldiers[0]!.id, squad: b2.id, projectile: 12, weapon: 'cannon', x: 380, y: 1, z: 380 }, w2.tick);
    d2.tick(20);
    const v2 = a2.soldiers[5]!;
    place(v2, 100, 330);
    w2.events.push({ kind: 'death', soldier: v2.id, squad: a2.id, cause: 'roundshot', dirX: -1, dirZ: 0, force: 1 }, w2.tick);
    w2.events.push({ kind: 'impact', projectile: 12, projectileKind: 'roundshot', target: -1, result: 'miss', x: 98, y: 2, z: 330 }, w2.tick);
    d2.tick();
    expect(w2.attackSpots).toHaveLength(2);

    // A tower's canister blast (structure shot first, then the blast with no shooter).
    const w3 = makeWorld();
    const d3 = new Driver(w3);
    const a3 = w3.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const tower = stubBuilding(w3.newBuildingId(), 1, 100, 260);
    w3.addBuilding(tower);
    w3.events.push({ kind: 'structureShot', building: tower.id, projectile: -1, weapon: 'tower_cannon', x: 100, y: 8, z: 260 }, w3.tick);
    w3.events.push({ kind: 'canister', shooter: -1, squad: -1, x: 100, z: 260, dir: Math.PI }, w3.tick);
    w3.events.push({ kind: 'death', soldier: a3.soldiers[0]!.id, squad: a3.id, cause: 'canister', dirX: 0, dirZ: -1, force: 1 }, w3.tick);
    d3.tick();
    expect(w3.attackSpots).toHaveLength(1);

    // An enemy trap.
    const w4 = makeWorld();
    const d4 = new Driver(w4);
    const a4 = w4.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const so = a4.soldiers[0]!;
    w4.addTrap({ id: w4.newTrapId(), type: 'spike_pit', owner: 1, x: so.pos.x + 1, z: so.pos.z, host: -1, state: 'armed', charges: 1, timer: 0, seenBy: 2 });
    w4.events.push({ kind: 'death', soldier: so.id, squad: a4.id, cause: 'trap', dirX: 0, dirZ: 1, force: 0.4 }, w4.tick);
    d4.tick();
    expect(w4.attackSpots).toHaveLength(1);
  });

  it('structure hits by far siege and by nearby enemies mark spots', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const b = w.spawnSquad(1, 'en_billman', { x: 300, z: 380 }, 0);
    const hall = stubBuilding(w.newBuildingId(), 0, 100, 200);
    w.addBuilding(hall);
    w.events.push({ kind: 'shot', shooter: b.soldiers[0]!.id, squad: b.id, projectile: 11, weapon: 'trebuchet', x: 300, y: 10, z: 380 }, w.tick);
    d.tick(40);
    w.events.push({ kind: 'impact', projectile: 11, projectileKind: 'stone', target: -1, result: 'miss', x: 100, y: 6, z: 196 }, w.tick);
    w.events.push({ kind: 'structureHit', building: hall.id, owner: 0, cause: 'stone', damage: 200, x: 100, y: 6, z: 196 }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    expect(d.of('attack')).toHaveLength(1);
    // A hit with no impact before it and nobody near counts for nothing.
    w.events.push({ kind: 'structureHit', building: hall.id, owner: 0, cause: 'melee', damage: 5, x: 100, y: 2, z: 330 }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    // A ram at the gate.
    b.anchor.x = 110;
    b.anchor.z = 340;
    w.events.push({ kind: 'structureHit', building: hall.id, owner: 0, cause: 'ram', damage: 50, x: 100, y: 2, z: 330 }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(2);
  });

  it('riders wounded on enemy stakes with no defender near mark a spot', () => {
    const w = makeWorld();
    const d = new Driver(w);
    const cav = w.spawnSquad(0, 'jp_mounted_samurai', { x: 100, z: 200 }, 0);
    const rider = cav.soldiers[0]!;
    const stakes = (owner: number, state: 'site' | 'done'): void =>
      w.addFieldwork({
        id: w.newFieldworkId(),
        kind: 'stakes',
        owner,
        x: rider.pos.x,
        z: rider.pos.z + 2,
        rot: 0,
        w: 4,
        d: 1.2,
        state,
        progress: 20,
        integrity: 120,
        maxIntegrity: 120,
      });
    // Own stakes, and an enemy work still being built, hurt nobody on purpose.
    stakes(0, 'done');
    stakes(1, 'site');
    w.events.push({ kind: 'wound', soldier: rider.id, squad: cav.id, cause: 'charge' }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(0);
    stakes(1, 'done');
    w.events.push({ kind: 'wound', soldier: rider.id, squad: cav.id, cause: 'charge' }, w.tick);
    d.tick();
    expect(w.attackSpots).toHaveLength(1);
    expect(d.of('attack')).toHaveLength(1);
  });

  it('the neutral side attacks players but gets no spots or alerts itself', () => {
    const w = makeWorld([...PLAYERS, NEUTRAL]);
    const d = new Driver(w);
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const n = w.spawnSquad(2, 'en_billman', { x: 100, z: 205 }, Math.PI);
    blow(w, n.soldiers[0]!, a.soldiers[0]!, a);
    blow(w, a.soldiers[0]!, n.soldiers[0]!, n);
    w.events.push({ kind: 'cityCaptured', city: 50, from: 2, to: 0, x: 300, z: 200 }, w.tick);
    d.tick();
    expect(w.attackSpots.map((s) => s.owner)).toEqual([0]);
    expect(d.alerts.every((e) => e.owner === 0)).toBe(true);
    expect(d.of('attack')).toHaveLength(1);
  });
});

/** A finished Town Hall record for attribution tests (only owner, id and position matter). */
function stubBuilding(id: number, owner: number, x: number, z: number): World['buildings'][number] {
  return {
    id,
    type: 'town_hall',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 3000,
    maxIntegrity: 3000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    researchQueue: [],
    era: 1,
    w: 12,
    d: 12,
    fort: null,
    concealed: false,
    hitAt: -Infinity,
    variant: null,
  };
}

describe('other alerts', () => {
  it('city lost, objective lost and missing routes (rate-limited per region)', () => {
    const w = makeWorld();
    const d = new Driver(w);
    w.events.push({ kind: 'cityCaptured', city: 99, from: 0, to: 1, x: 300, z: 200 }, w.tick);
    w.events.push({ kind: 'cityDestroyed', city: 98, owner: 0, by: 1, x: 300, z: 220 }, w.tick);
    w.events.push({ kind: 'objectiveLost', objective: 5, owner: 1, by: 0, x: 100, z: 200 }, w.tick);
    w.events.push({ kind: 'routeMissing', owner: 0, route: 1, region: 0, x: 100, z: 200 }, w.tick);
    d.tick();
    const lost = d.of('cityLost');
    expect(lost).toHaveLength(2);
    expect(lost[0]!.region).toBe(1);
    expect(d.of('objectiveLost', 1)).toHaveLength(1);
    expect(d.of('objectiveLost', 1)[0]!.region).toBe(0);
    expect(d.of('routeMissing')).toHaveLength(1);
    d.seconds(10);
    w.events.push({ kind: 'routeMissing', owner: 0, route: 2, region: 0, x: 100, z: 200 }, w.tick);
    w.events.push({ kind: 'routeMissing', owner: 0, route: 3, region: 1, x: 300, z: 200 }, w.tick);
    d.tick();
    expect(d.of('routeMissing').map((e) => e.region)).toEqual([0, 1]);
    d.seconds(ALERTS.routeMissing.cooldown);
    w.events.push({ kind: 'routeMissing', owner: 0, route: 2, region: 0, x: 100, z: 200 }, w.tick);
    d.tick();
    expect(d.of('routeMissing').map((e) => e.region)).toEqual([0, 1, 0]);
  });

  it('a fallen capital alerts its owner, though the fall defeats them in the same tick', () => {
    const w = makeWorld();
    const d = new Driver(w);
    w.events.push({ kind: 'cityDestroyed', city: 7, owner: 0, by: 1, x: 300, z: 200 }, w.tick);
    w.player(0).defeated = true;
    w.events.push({ kind: 'playerDefeated', player: 0, by: 1 }, w.tick);
    d.tick();
    const lost = d.of('cityLost');
    expect(lost).toHaveLength(1);
    expect(lost[0]!.region).toBe(1);
    // Other alerts stay quiet for a defeated player.
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 100, z: 205 }, Math.PI);
    blow(w, b.soldiers[0]!, a.soldiers[0]!, a);
    d.tick();
    expect(d.of('attack')).toHaveLength(0);
    expect(w.attackSpots).toHaveLength(0);
  });

  it('idle military squads outside armies alert once they wait a minute', () => {
    const w = makeWorld();
    const d = new Driver(w);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 200 }, 0);
    w.spawnSquad(0, 'jp_citizen', { x: 120, z: 200 }, 0);
    const inArmy = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 140, z: 200 }, 0);
    inArmy.army = 1;
    const moving = w.spawnSquad(1, 'en_billman', { x: 300, z: 200 }, 0);
    moving.moving = true;
    d.seconds(58);
    expect(d.of('idle')).toHaveLength(0);
    d.seconds(4);
    expect(d.of('idle')).toHaveLength(1);
    expect(d.of('idle')[0]!.count).toBe(1);
    expect(d.of('idle')[0]!.region).toBe(0);
    expect(d.of('idle', 1)).toHaveLength(0);
    expect(idleCount(w, 0)).toBe(1);
    // The same idle squad is not reported again.
    d.seconds(130);
    expect(d.of('idle')).toHaveLength(1);
    // A new one joins it: after its minute, one more alert naming both.
    const second = w.spawnSquad(0, 'jp_bushi_archer', { x: 300, z: 300 }, 0);
    d.seconds(62);
    expect(d.of('idle')).toHaveLength(2);
    expect(d.of('idle')[1]!.count).toBe(2);
    expect(idleCount(w, 0)).toBe(2);
    // A direct order starts its wait again.
    second.manualAt = w.time;
    d.seconds(2);
    expect(idleCount(w, 0)).toBe(1);
  });

  it('low income alerts when the gather rate halves and drops below 60 a minute', () => {
    const w = makeWorld();
    const d = new Driver(w);
    w.spawnSquad(0, 'jp_citizen', { x: 100, z: 200 }, 0);
    w.spawnSquad(1, 'en_citizen', { x: 300, z: 200 }, 0);
    const r0 = w.player(0).rates;
    const r1 = w.player(1).rates;
    // Rates drift down slowly for a while: no alert.
    for (let t = 0; t < 200 / SIM_DT; t++) {
      r0.food = 300 - t * SIM_DT;
      r0.timber = 40;
      r1.food = 0;
      d.tick();
    }
    expect(d.of('lowIncome')).toHaveLength(0);
    // A raid burns the farms.
    r0.food = 10;
    r0.timber = 5;
    d.seconds(LOW_INCOME.sample + 1);
    const low = d.of('lowIncome');
    expect(low).toHaveLength(1);
    expect(low[0]!.region).toBe(0);
    expect(d.of('lowIncome', 1)).toHaveLength(0);
    // The cooldown holds it back afterwards.
    d.seconds(60);
    expect(d.of('lowIncome')).toHaveLength(1);
  });
});

describe('alerts in real combat', () => {
  function fight(seed: number): { w: World; alerts: AlertEvent[] } {
    const w = new World(flatMap(240), { players: PLAYERS, seed });
    const a = w.spawnSquad(0, 'en_man_at_arms', { x: 120, z: 80 }, 0);
    const b = w.spawnSquad(1, 'eg_fatimid_guard', { x: 120, z: 112 }, Math.PI);
    w.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
    const alerts: AlertEvent[] = [];
    let seq = 0;
    for (let t = 0; t < 40 / SIM_DT; t++) {
      w.step();
      seq = w.events.forEachSince(seq, (e) => {
        if (e.kind === 'alert') alerts.push(e as AlertEvent);
      });
    }
    return { w, alerts };
  }

  it('a melee raises an attack alert for both sides, the same way every run', () => {
    const one = fight(4);
    const owners = new Set(one.alerts.filter((e) => e.alert === 'attack').map((e) => e.owner));
    expect(owners).toEqual(new Set([0, 1]));
    const two = fight(4);
    const strip = (l: AlertEvent[]): unknown[] => l.map((e) => [e.seq, e.tick, e.alert, e.owner, e.region, e.x, e.z]);
    expect(strip(two.alerts)).toEqual(strip(one.alerts));
    expect(two.w.attackSpots).toEqual(one.w.attackSpots);
  });

  it('archers shooting from beyond 30 m still mark the spot', () => {
    const w = new World(flatMap(240), { players: PLAYERS, seed: 2 });
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 60 }, 0);
    const b = w.spawnSquad(1, 'en_longbowman', { x: 120, z: 140 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [a.id], stance: 'standGround' });
    w.issue({ kind: 'attack', squadIds: [b.id], target: a.id });
    let seq = 0;
    let alert: AlertEvent | null = null;
    for (let t = 0; t < 90 / SIM_DT && alert === null; t++) {
      w.step();
      seq = w.events.forEachSince(seq, (e) => {
        if (e.kind === 'alert' && e.alert === 'attack' && e.owner === 0) alert = e as AlertEvent;
      });
    }
    expect(alert).not.toBeNull();
    const hit = alert as unknown as AlertEvent;
    expect(Math.hypot(hit.x - b.anchor.x, hit.z - b.anchor.z)).toBeGreaterThan(30);
  });
});
