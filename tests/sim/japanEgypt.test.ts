// Japan and Egypt uniques (play-test round 10b, docs/IDEAS_round10.md section 2; builder japan-egypt).
// Japan (fast): Hayagake, Bushido, Metsubushi, Yabusame, Umadome Fences, Nagashino Volley. Egypt (plenty
// and chariots): Nile Granaries, Chariot Runners, Ta-Seti Bowmen (Arrow Storm), Furusiyya, Naft Fire,
// Desert Heat. Each: the effect with the tech, nothing without it (or for another nation with the tech
// id forced in), and a replay or a second run that gives the same world.

import { describe, expect, it } from 'vitest';
import { ARROW_STORM, CHARIOT_RUNNERS, DESERT_HEAT, FURUSIYYA, NAFT, NILE } from '../../src/data/egypt';
import { HAYAGAKE, NAGASHINO, SMOKE, UMADOME, YABUSAME, BUSHIDO } from '../../src/data/japan';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { getTech, siteTechs } from '../../src/data/techs';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { worldHash } from '../../src/save/hash';
import { live } from '../../src/sim/abilities/state';
import { isBurning } from '../../src/sim/combat/burning';
import { killSoldier } from '../../src/sim/combat/damage';
import { rangedOf } from '../../src/sim/combat/gear';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { spawnFor } from '../../src/sim/economy/players';
import { applyResearch } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { heroBuffOf } from '../../src/sim/heroes/buffs';
import { desertHeat, naftFire, nileFood, nileHeal, runnersKill, stormRate } from '../../src/sim/nations/egypt';
import { bushidoFatigue, bushidoSkill, hayagakeRun, lastStand } from '../../src/sim/nations/japan';
import { signalArmed, signalAim, signalReload } from '../../src/sim/nations/nagashino';
import { moveShot, trotOnly, trotPace } from '../../src/sim/nations/onTheMove';
import { smokeAim, smokeAt, smokeClouds } from '../../src/sim/nations/smoke';
import type { Army, Building, City, Squad } from '../../src/sim/types';
import { World, type CommandRecord } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, rich, shapedMap } from './fortsHelpers';
import { flatMap } from './helpers';

/** Player 0 of `nation`, player 1 of `foe`. */
function worldOf(nation: NationId, foe: NationId, seed = 3, size = 240): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: foe, color: 0xd63a2f, isHuman: false },
  ];
  return new World(flatMap(size), { players, seed });
}

/** A world with both players set up for a skirmish (capitals, economy), player 0 of `nation`. */
function econWorld(nation: NationId, foe: NationId, seed = 1): World {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'Westmarch', x: 120, z: 360 }, { id: 1, name: 'Eastreach', x: 360, z: 120 });
  const players: PlayerInfo[] = [
    { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: foe, color: 0xd63a2f, isHuman: false },
  ];
  const world = new World(map, { players, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

/** A finished building of player `p` at (dx, dz) from its capital. */
function built(world: World, p: number, type: Building['type'], dx: number, dz: number): Building {
  const city = world.getCity(world.player(p).capital)!;
  const b = placeBuilding(world, p, type, city.x + dx, city.z + dz, 0, city.id, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

const grant = (world: World, p: number, ...ids: string[]): void => {
  world.player(p).techs.push(...ids);
};

const use = (world: World, sq: Squad, ability: 'metsubushi' | 'umadome' | 'arrowStorm'): void =>
  world.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability, mode: 'use' });

const holdFire = (world: World, sq: Squad): void => world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'holdFire' });

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

/** Kill the first `n` living men of `sq`. */
function kill(world: World, sq: Squad, n: number): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) {
    if (n <= 0) break;
    if (!so.alive) continue;
    killSoldier(world, cs, so, sq, null, 'arrow', so.pos.x, so.pos.z, 0);
    n--;
  }
}

/** Shots fired by squad `sq` in the log. */
const shotsOf = (log: ReturnType<typeof run>, sq: Squad): number => ofKind(log, 'shot').filter((e) => e.squad === sq.id).length;

/** Put `squads` in an army led by a general of their nation spawned beside the first one. */
function led(world: World, squads: Squad[], side = 8): { general: Squad; army: Army } {
  const s0 = squads[0]!;
  const type = UNIT_TYPES.find((u) => u.nation === s0.type.nation && u.special === 'general')!;
  const general = world.spawnSquad(s0.owner, type.id, { x: s0.anchor.x + side, z: s0.anchor.z }, s0.facing);
  const army: Army = {
    id: world.newArmyId(),
    owner: s0.owner,
    name: '1st Army',
    squads: [general.id, ...squads.map((q) => q.id)],
    general: general.id,
    doctrine: 'bold',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(army);
  for (const q of squads) q.army = army.id;
  general.army = army.id;
  return { general, army };
}

/** Run `a` with `script` (called each tick before the step), then replay its commands into `b`. */
function replays(make: () => World, setup: (w: World) => Squad[], ticks: number, script: (w: World, sq: Squad[], t: number) => void): void {
  const a = make();
  const sa = setup(a);
  a.recorder = [];
  for (let t = 0; t < ticks; t++) {
    script(a, sa, t);
    a.step();
  }
  const records: CommandRecord[] = a.recorder;
  expect(records.length).toBeGreaterThan(0);
  const b = make();
  setup(b);
  let i = 0;
  for (let t = 0; t < ticks; t++) {
    while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
    b.step();
  }
  expect(worldHash(b).all).toBe(worldHash(a).all);
}

describe('nation tech data', () => {
  it('has the 12 techs at the sites section 2 names, each for its own nation', () => {
    const at: Record<string, [string, NationId]> = {
      hayagake: ['barracks', 'japan'],
      bushido: ['forge', 'japan'],
      metsubushi: ['barracks', 'japan'],
      yabusame: ['stable', 'japan'],
      umadome: ['barracks', 'japan'],
      nagashino: ['forge', 'japan'],
      nile_granaries: ['farm', 'egypt'],
      chariot_runners: ['stable', 'egypt'],
      ta_seti: ['forge', 'egypt'],
      furusiyya: ['stable', 'egypt'],
      naft_fire: ['forge', 'egypt'],
      desert_heat: ['temple', 'egypt'],
    };
    for (const [id, [site, nation]] of Object.entries(at)) {
      const t = getTech(id)!;
      expect(t, id).toBeDefined();
      expect(t.at, id).toBe(site);
      expect(t.nation, id).toBe(nation);
    }
    // Only its own nation sees a nation tech at the site.
    expect(siteTechs('barracks', 'japan', true).map((t) => t.id)).toContain('hayagake');
    expect(siteTechs('barracks', 'egypt', true).map((t) => t.id)).not.toContain('hayagake');
  });
});

// ---- Japan ----

describe('Hayagake', () => {
  it('researched at the Barracks, Japanese foot run and charge 8 percent faster (walk and riders unchanged)', () => {
    const world = econWorld('japan', 'egypt');
    const ps = world.player(0);
    rich(world, 0);
    ps.age = 2;
    const th = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    const foot = spawnFor(world, 0, 'jp_yari_ashigaru', th.x + 30, th.z, 0);
    const rider = spawnFor(world, 0, 'jp_kofun_rider', th.x + 40, th.z, 0);
    const base = getUnitType('jp_yari_ashigaru');
    const barracks = built(world, 0, 'barracks', 0, 40);
    world.issue({ kind: 'research', player: 0, building: barracks.id, tech: 'hayagake' });
    const log = run(world, (getTech('hayagake')!.time ?? 45) + 5);
    expect(ofKind(log, 'refused')).toEqual([]);
    expect(ps.techs).toContain('hayagake');
    expect(foot.type.runSpeed).toBeCloseTo(base.runSpeed * HAYAGAKE.speed, 9);
    expect(foot.type.chargeSpeed).toBeCloseTo(base.chargeSpeed * HAYAGAKE.speed, 9);
    expect(foot.type.walkSpeed).toBe(base.walkSpeed);
    expect(rider.type.runSpeed).toBe(getUnitType('jp_kofun_rider').runSpeed);
  });

  it('does nothing without the tech, or for Egypt with the tech id forced in', () => {
    const world = econWorld('egypt', 'japan');
    const ps = world.player(0);
    const th = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    const foot = spawnFor(world, 0, 'eg_fatimid_spear', th.x + 30, th.z, 0);
    const jp = spawnFor(world, 1, 'jp_yari_ashigaru', 300, 300, 0);
    grant(world, 0, 'hayagake');
    applyResearch(world, econOf(world), 0);
    const late = spawnFor(world, 0, 'eg_fatimid_spear', th.x + 40, th.z, 0);
    expect(foot.type.runSpeed).toBe(getUnitType('eg_fatimid_spear').runSpeed);
    expect(late.type.runSpeed).toBe(getUnitType('eg_fatimid_spear').runSpeed);
    expect(jp.type.runSpeed).toBe(getUnitType('jp_yari_ashigaru').runSpeed);
    expect(hayagakeRun(world, 1, jp.type)).toBe(1);
  });
});

describe('Bushido', () => {
  /** A Japanese shock squad at half strength, all men tired, and an English squad far off. */
  function halfSquad(tech: boolean, nation: NationId = 'japan', seed = 3): { world: World; sq: Squad } {
    const world = worldOf(nation, 'england', seed);
    if (tech) grant(world, 0, 'bushido');
    const sq = world.spawnSquad(0, nation === 'japan' ? 'jp_sohei' : 'eg_fatimid_guard', { x: 120, z: 120 }, 0);
    run(world, 0.1);
    kill(world, sq, Math.ceil(sq.soldiers.length * (1 - BUSHIDO.share)));
    for (const so of sq.soldiers) so.fatigue = 0.8;
    return { world, sq };
  }

  it('a shock squad at half strength makes a last stand: more skill, no fatigue slowdown, a shout', () => {
    const { world, sq } = halfSquad(true);
    const log = run(world, 1.2);
    expect(lastStand(world, sq)).toBe(true);
    expect(bushidoSkill(world, sq)).toBe(BUSHIDO.skill);
    expect(bushidoFatigue(world, sq, 0.8)).toBe(0);
    expect(squadCombatOf(sq).speedScale).toBeCloseTo(1, 9);
    expect(sq.soldiers.some((s) => s.alive && s.action === 'cheer')).toBe(true);
    void log;
  });

  it('does nothing above half, without the tech, or for Egypt with the tech id forced in', () => {
    for (const [tech, nation] of [[false, 'japan'], [true, 'egypt']] as const) {
      const { world, sq } = halfSquad(tech, nation);
      run(world, 1.2);
      expect(lastStand(world, sq)).toBe(false);
      expect(bushidoSkill(world, sq)).toBe(0);
      expect(squadCombatOf(sq).speedScale).toBeLessThan(0.9);
      expect(sq.soldiers.some((s) => s.alive && s.action === 'cheer')).toBe(false);
    }
    const world = worldOf('japan', 'england');
    grant(world, 0, 'bushido');
    const full = world.spawnSquad(0, 'jp_sohei', { x: 120, z: 120 }, 0);
    run(world, 0.1);
    expect(lastStand(world, full)).toBe(false);
  });

  it('runs the same twice', () => {
    const a = halfSquad(true, 'japan', 9);
    const b = halfSquad(true, 'japan', 9);
    for (const w of [a.world, b.world]) {
      const foe = w.spawnSquad(1, 'en_billman', { x: 120, z: 140 }, Math.PI);
      w.issue({ kind: 'attack', squadIds: [foe.id], target: (w === a.world ? a.sq : b.sq).id });
      run(w, 20);
    }
    expect(worldHash(b.world).all).toBe(worldHash(a.world).all);
  });
});

describe('Metsubushi', () => {
  function shinobi(tech: boolean, seed = 3): { world: World; sq: Squad; foe: Squad } {
    const world = worldOf('japan', 'england', seed);
    if (tech) grant(world, 0, 'metsubushi');
    const sq = world.spawnSquad(0, 'jp_iga_shinobi', { x: 120, z: 120 }, 0);
    // An English squad 12 m off: inside the Shinobi's normal spot range, outside the smoke's.
    const foe = world.spawnSquad(1, 'en_billman', { x: 120, z: 132 }, Math.PI);
    holdFire(world, foe);
    run(world, 0.1);
    return { world, sq, foe };
  }

  it('throws a smoke cloud: two men throw, shots in it aim at half, and the Shinobi hide in it at once', () => {
    const { world, sq } = shinobi(true);
    // Without smoke, the enemy 12 m off sees them.
    run(world, 0.5);
    expect(heroBuffOf(sq).hidden & 2).toBe(0);
    use(world, sq, 'metsubushi');
    run(world, 0.1);
    expect(smokeClouds(world)).toHaveLength(1);
    expect(sq.soldiers.filter((s) => s.action === 'torch')).toHaveLength(SMOKE.throwers);
    expect(smokeAt(world, sq.anchor.x, sq.anchor.z, 0)).not.toBeNull();
    expect(smokeAim(world, sq.anchor.x, sq.anchor.z, 200, 200)).toBe(SMOKE.aim);
    expect(smokeAim(world, 200, 200, sq.anchor.x, sq.anchor.z)).toBe(SMOKE.aim);
    expect(smokeAim(world, 200, 200, 220, 220)).toBe(1);
    // Just shot at: still hidden in the smoke.
    squadCombatOf(sq).shotAt = world.time;
    run(world, 0.2);
    expect(heroBuffOf(sq).hidden & 2).toBe(2);
    run(world, SMOKE.duration);
    expect(smokeClouds(world)).toHaveLength(0);
  });

  it('does nothing without the tech', () => {
    const { world, sq } = shinobi(false);
    use(world, sq, 'metsubushi');
    const log = run(world, 0.2);
    expect(ofKind(log, 'refused').length).toBeGreaterThan(0);
    expect(smokeClouds(world)).toHaveLength(0);
    expect(smokeAim(world, sq.anchor.x, sq.anchor.z, 200, 200)).toBe(1);
  });

  it('replays the command to the same world', () => {
    replays(
      () => {
        const w = worldOf('japan', 'england', 5);
        grant(w, 0, 'metsubushi');
        return w;
      },
      (w) => [w.spawnSquad(0, 'jp_iga_shinobi', { x: 120, z: 120 }, 0), w.spawnSquad(1, 'en_longbowman', { x: 120, z: 150 }, Math.PI)],
      400,
      (w, [sq, bows], t) => {
        if (t === 2) w.issue({ kind: 'attack', squadIds: [bows!.id], target: sq!.id });
        if (t === 60) use(w, sq!, 'metsubushi');
      },
    );
  });
});

describe('Yabusame and Furusiyya', () => {
  /** Horse archers of player 0 riding away from an English squad they target. */
  function kite(nation: NationId, tech: string | null, seed = 3): { world: World; sq: Squad; foe: Squad } {
    const world = worldOf(nation, 'england', seed, 400);
    if (tech !== null) grant(world, 0, tech);
    const sq = world.spawnSquad(0, nation === 'japan' ? YABUSAME.unit : FURUSIYYA.unit, { x: 200, z: 200 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 200, z: 225 }, Math.PI);
    holdFire(world, foe);
    run(world, 0.1);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 200, z: 60 }, facing: null, frontage: null });
    run(world, 0.1);
    return { world, sq, foe };
  }

  /** Keep the archers' target on the foe while they ride away (they would not pick one on a move). */
  function rideAway(world: World, sq: Squad, foe: Squad, seconds: number): ReturnType<typeof run> {
    const log: ReturnType<typeof run> = [];
    for (let t = 0; t < seconds * 20; t++) {
      sq.target = foe.id;
      run(world, 0.05, undefined, log);
    }
    return log;
  }

  it('Yabusame: the riders trot and shoot while riding away', () => {
    const { world, sq, foe } = kite('japan', 'yabusame');
    expect(moveShot(world, sq)).toBe(YABUSAME.aim);
    expect(trotOnly(sq)).toBe(true);
    sq.target = foe.id;
    expect(trotPace(world, sq)).toBe(YABUSAME.trot);
    const log = rideAway(world, sq, foe, 8);
    expect(shotsOf(log, sq)).toBeGreaterThan(0);
  });

  it('Furusiyya: the Mamluk horse archers shoot while riding away at any pace', () => {
    const { world, sq, foe } = kite('egypt', 'furusiyya');
    expect(moveShot(world, sq)).toBe(FURUSIYYA.aim);
    expect(trotOnly(sq)).toBe(false);
    sq.target = foe.id;
    expect(trotPace(world, sq)).toBe(1);
    const log = rideAway(world, sq, foe, 8);
    expect(shotsOf(log, sq)).toBeGreaterThan(0);
  });

  it('without the tech (or the other nation with it forced in) the no kiting rule holds', () => {
    for (const [nation, tech] of [['japan', null], ['egypt', null], ['egypt', 'yabusame']] as const) {
      const { world, sq, foe } = kite(nation, tech);
      expect(moveShot(world, sq)).toBe(0);
      sq.target = foe.id;
      expect(trotPace(world, sq)).toBe(1);
      const log = rideAway(world, sq, foe, 8);
      expect(shotsOf(log, sq), `${nation} ${tech}`).toBe(0);
    }
  });

  it('runs the same twice', () => {
    const hashes = [1, 2].map(() => {
      const { world, sq, foe } = kite('japan', 'yabusame', 7);
      rideAway(world, sq, foe, 10);
      return worldHash(world).all;
    });
    expect(hashes[1]).toBe(hashes[0]);
  });
});

describe('Umadome Fences', () => {
  function gunners(tech: boolean, seed = 3): { world: World; sq: Squad } {
    const world = worldOf('japan', 'england', seed);
    world.player(0).resources.timber = 500;
    if (tech) grant(world, 0, 'umadome');
    const sq = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 120 }, 0);
    run(world, 0.1);
    return { world, sq };
  }
  const fences = (world: World): number => world.fieldworks.filter((f) => f.kind === 'umadome' && f.state !== 'razed').length;

  it('the gunners plant bamboo fences in front of them', () => {
    const { world, sq } = gunners(true);
    use(world, sq, 'umadome');
    const log = run(world, 40);
    expect(ofKind(log, 'refused')).toEqual([]);
    expect(fences(world)).toBe(UMADOME.pieces);
    expect(world.fieldworks.filter((f) => f.kind === 'umadome').every((f) => f.owner === 0)).toBe(true);
  });

  it('does nothing without the tech', () => {
    const { world, sq } = gunners(false);
    use(world, sq, 'umadome');
    const log = run(world, 20);
    expect(ofKind(log, 'refused').length).toBeGreaterThan(0);
    expect(fences(world)).toBe(0);
  });

  it('replays the command to the same world', () => {
    replays(
      () => {
        const w = worldOf('japan', 'england', 6);
        w.player(0).resources.timber = 500;
        grant(w, 0, 'umadome');
        return w;
      },
      (w) => [w.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 120 }, 0)],
      600,
      (w, [sq], t) => {
        if (t === 2) use(w, sq!, 'umadome');
      },
    );
  });
});

describe('Nagashino Volley', () => {
  function line(tech: boolean, seed = 3): { world: World; guns: Squad; general: Squad; foe: Squad } {
    const world = worldOf('japan', 'england', seed);
    if (tech) grant(world, 0, 'nagashino');
    const guns = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 100 }, 0);
    const { general } = led(world, [guns]);
    const foe = world.spawnSquad(1, 'en_billman', { x: 120, z: 132 }, Math.PI);
    holdFire(world, foe);
    holdFire(world, guns);
    run(world, 0.1);
    return { world, guns, general, foe };
  }
  const cast = (world: World, general: Squad): void =>
    world.issue({ kind: 'generalSkill', player: general.owner, squad: general.id, skill: 'nagashino' });

  it('the general raises his arm and the gunners fire one volley together, then reload faster', () => {
    const { world, guns, general, foe } = line(true);
    cast(world, general);
    let log = run(world, 0.1);
    expect(ofKind(log, 'refused')).toEqual([]);
    expect(signalArmed(guns)).toBe(true);
    expect(general.soldiers.some((s) => s.alive && s.action === 'point')).toBe(true);
    world.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: foe.id });
    // Held until the arm drops.
    log = run(world, NAGASHINO.signal - 0.2);
    expect(shotsOf(log, guns)).toBe(0);
    log = run(world, 4);
    expect(signalArmed(guns)).toBe(false);
    const shots = ofKind(log, 'shot').filter((e) => e.squad === guns.id);
    const loaded = guns.soldiers.length;
    expect(shots.length).toBeGreaterThan(loaded / 2);
    // All the volley's shots leave on one tick.
    const first = log.find((l) => l.e.kind === 'shot' && l.e.squad === guns.id)!.time;
    expect(log.filter((l) => l.e.kind === 'shot' && l.e.squad === guns.id && l.time === first).length).toBe(shots.length);
    expect(signalReload(guns, world.time)).toBe(NAGASHINO.reload);
    expect(signalAim(guns, world.time + NAGASHINO.fast)).toBe(1);
  });

  it('is refused without the tech', () => {
    const { world, guns, general } = line(false);
    cast(world, general);
    const log = run(world, 0.2);
    expect(ofKind(log, 'refused').length).toBeGreaterThan(0);
    expect(signalArmed(guns)).toBe(false);
  });

  it('replays the command to the same world', () => {
    replays(
      () => {
        const w = worldOf('japan', 'england', 4);
        grant(w, 0, 'nagashino');
        return w;
      },
      (w) => {
        const guns = w.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 100 }, 0);
        const { general } = led(w, [guns]);
        const foe = w.spawnSquad(1, 'en_billman', { x: 120, z: 132 }, Math.PI);
        return [guns, general, foe];
      },
      300,
      (w, [guns, general, foe], t) => {
        if (t === 2) cast(w, general!);
        if (t === 3) w.issue({ kind: 'attack', squadIds: [guns!.id], target: foe!.id });
      },
    );
  });
});

// ---- Egypt ----

describe('Nile Granaries', () => {
  /** An Egyptian city by the river (x below 60 is water), a farm on the bank and one far from it. */
  function bank(nation: NationId, tech: boolean): { world: World; near: Building; far: Building; city: City } {
    const map = shapedMap(400, (x) => (x < 60 ? 0 : 5));
    const players: PlayerInfo[] = [
      { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
      { id: 1, name: 'Foe', nation: 'japan', color: 0xd63a2f, isHuman: false },
    ];
    const world = new World(map, { players, seed: 2 });
    const city = addCity(world, 0, 120, 200);
    city.water = { x: 70, z: 200 };
    city.waterCut = false;
    if (tech) grant(world, 0, 'nile_granaries');
    const near = addBuilding(world, 'farm', 0, city.id, 72, 200);
    const far = addBuilding(world, 'farm', 0, city.id, 200, 200);
    return { world, near, far, city };
  }

  it('farms by the water make more food and a watered city heals faster', () => {
    const { world, near, far, city } = bank('egypt', true);
    expect(nileFood(world, 0, near)).toBe(NILE.food);
    expect(nileFood(world, 0, far)).toBe(1);
    expect(nileHeal(world, 0, city)).toBe(NILE.heal);
    city.waterCut = true;
    expect(nileHeal(world, 0, city)).toBe(1);
  });

  it('does nothing without the tech, or for Japan with the tech id forced in', () => {
    for (const [nation, tech] of [['egypt', false], ['japan', true]] as const) {
      const { world, near, city } = bank(nation, tech);
      expect(nileFood(world, 0, near)).toBe(1);
      expect(nileHeal(world, 0, city)).toBe(1);
    }
  });
});

describe('Chariot Runners', () => {
  it('chariot charges kill more of the men they knock down', () => {
    const world = worldOf('egypt', 'japan');
    const ch = world.spawnSquad(0, 'eg_heavy_chariot', { x: 120, z: 120 }, 0);
    const horse = world.spawnSquad(0, 'eg_bedouin_raider', { x: 140, z: 120 }, 0);
    expect(runnersKill(world, ch)).toBe(-1);
    grant(world, 0, 'chariot_runners');
    expect(runnersKill(world, ch)).toBe(CHARIOT_RUNNERS.kill);
    expect(runnersKill(world, horse)).toBe(-1);
  });

  it('does nothing for Japan with the tech id forced in', () => {
    const world = worldOf('japan', 'egypt');
    grant(world, 0, 'chariot_runners');
    const ch = world.spawnSquad(0, 'eg_heavy_chariot', { x: 120, z: 120 }, 0);
    expect(runnersKill(world, ch)).toBe(-1);
  });

  it('kills more in a charge over a few seeds, and runs the same twice', () => {
    const deaths = (tech: boolean, seed: number): { n: number; hash: string } => {
      const world = worldOf('egypt', 'japan', seed);
      if (tech) grant(world, 0, 'chariot_runners');
      const ch = world.spawnSquad(0, 'eg_heavy_chariot', { x: 120, z: 60 }, 0);
      const foe = world.spawnSquad(1, 'jp_bushi_archer', { x: 120, z: 130 }, Math.PI);
      holdFire(world, foe);
      run(world, 0.1);
      world.issue({ kind: 'attack', squadIds: [ch.id], target: foe.id });
      const log = run(world, 15);
      return { n: ofKind(log, 'death').filter((e) => e.squad === foe.id && e.cause === 'charge').length, hash: worldHash(world).all };
    };
    let on = 0;
    let off = 0;
    for (const seed of [1, 2, 3, 4]) {
      on += deaths(true, seed).n;
      off += deaths(false, seed).n;
    }
    expect(on).toBeGreaterThan(off);
    expect(deaths(true, 8).hash).toBe(deaths(true, 8).hash);
  });
});

describe('Ta-Seti Bowmen (Arrow Storm)', () => {
  function bows(tech: boolean, seed = 3): { world: World; sq: Squad; foe: Squad } {
    const world = worldOf('egypt', 'england', seed);
    if (tech) grant(world, 0, 'ta_seti');
    const sq = world.spawnSquad(0, 'eg_composite_archer', { x: 120, z: 100 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 120, z: 130 }, Math.PI);
    holdFire(world, foe);
    run(world, 0.1);
    world.issue({ kind: 'attack', squadIds: [sq.id], target: foe.id });
    run(world, 3);
    return { world, sq, foe };
  }

  it('the bowmen shoot half again as fast for 10 s, then tire', () => {
    // Seed 4 (round 13): the one-roll hit draws changed the reload timing; seed 3 lined both runs up on one volley each.
    const storm = bows(true, 4);
    const plain = bows(true, 4);
    use(storm.world, storm.sq, 'arrowStorm');
    run(storm.world, 0.1);
    expect(live(storm.sq, 'arrowStorm')).toBe(true);
    expect(stormRate(storm.sq)).toBeCloseTo(1 / ARROW_STORM.rate, 9);
    const fast = shotsOf(run(storm.world, 9.5), storm.sq);
    const slow = shotsOf(run(plain.world, 9.6), plain.sq);
    expect(fast).toBeGreaterThan(slow);
    const before = Math.max(...storm.sq.soldiers.filter((s) => s.alive).map((s) => s.fatigue));
    run(storm.world, 1);
    expect(live(storm.sq, 'arrowStorm')).toBe(false);
    const after = Math.min(...storm.sq.soldiers.filter((s) => s.alive).map((s) => s.fatigue));
    expect(after).toBeGreaterThan(before + ARROW_STORM.fatigue * 0.5);
  });

  it('is refused without the tech', () => {
    const { world, sq } = bows(false);
    use(world, sq, 'arrowStorm');
    const log = run(world, 0.2);
    expect(ofKind(log, 'refused').length).toBeGreaterThan(0);
    expect(stormRate(sq)).toBe(1);
  });

  it('replays the command to the same world', () => {
    replays(
      () => {
        const w = worldOf('egypt', 'england', 4);
        grant(w, 0, 'ta_seti');
        return w;
      },
      (w) => [w.spawnSquad(0, 'eg_composite_archer', { x: 120, z: 100 }, 0), w.spawnSquad(1, 'en_billman', { x: 120, z: 130 }, Math.PI)],
      400,
      (w, [sq, foe], t) => {
        if (t === 2) w.issue({ kind: 'attack', squadIds: [sq!.id], target: foe!.id });
        if (t === 60) use(w, sq!, 'arrowStorm');
      },
    );
  });
});

describe('Naft Fire', () => {
  it('fire pots reach farther and set men alight', () => {
    const world = econWorld('egypt', 'japan');
    const ps = world.player(0);
    const th = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    const pots = spawnFor(world, 0, 'eg_naffatun', th.x + 30, th.z, 0);
    expect(rangedOf(pots)!.range).toBe(RANGED.firepot.range);
    grant(world, 0, 'naft_fire');
    applyResearch(world, econOf(world), 0);
    expect(rangedOf(pots)!.range).toBe(NAFT.range);
    expect(naftFire(world, 0)).toBe(true);
  });

  /** Fire pots of player 0 thrown at a packed Japanese squad; returns how many men caught fire. */
  function burnt(nation: NationId, tech: boolean, seed: number): { burning: number; hash: string } {
    const world = worldOf(nation, 'japan', seed);
    if (tech) grant(world, 0, 'naft_fire');
    const pots = world.spawnSquad(0, 'eg_naffatun', { x: 120, z: 110 }, 0);
    const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 125 }, Math.PI);
    holdFire(world, foe);
    run(world, 0.1);
    world.issue({ kind: 'attack', squadIds: [pots.id], target: foe.id });
    let burning = 0;
    const seen = new Set<number>();
    for (let t = 0; t < 30 * 20; t++) {
      run(world, 0.05);
      for (const so of foe.soldiers) {
        if (!seen.has(so.id) && isBurning(world, so.id)) {
          seen.add(so.id);
          burning++;
        }
      }
    }
    return { burning, hash: worldHash(world).all };
  }

  it('sets enemy men alight with the tech, not without it, nor for Japan with the tech id forced in', () => {
    let on = 0;
    for (const seed of [1, 2]) on += burnt('egypt', true, seed).burning;
    expect(on).toBeGreaterThan(0);
    for (const seed of [1, 2]) {
      expect(burnt('egypt', false, seed).burning).toBe(0);
      expect(burnt('japan', true, seed).burning).toBe(0);
    }
    const w = worldOf('japan', 'egypt');
    grant(w, 0, 'naft_fire');
    expect(naftFire(w, 0)).toBe(false);
  });

  it('runs the same twice', () => {
    expect(burnt('egypt', true, 5).hash).toBe(burnt('egypt', true, 5).hash);
  });
});

describe('Desert Heat', () => {
  /** An Egyptian city and a Japanese spear squad of player 1 inside its land. */
  function intruder(nation: NationId, tech: boolean, cut: number, seed = 3): { world: World; sq: Squad } {
    const players: PlayerInfo[] = [
      { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
      { id: 1, name: 'Foe', nation: nation === 'japan' ? 'egypt' : 'japan', color: 0xd63a2f, isHuman: false },
    ];
    const world = new World(flat(400), { players, seed });
    addCity(world, 0, 200, 200);
    if (tech) grant(world, 0, 'desert_heat');
    const sq = world.spawnSquad(1, nation === 'japan' ? 'eg_fatimid_spear' : 'jp_yari_ashigaru', { x: 200, z: 225 }, 0);
    sq.supplyCut = cut;
    return { world, sq };
  }
  const tired = (world: World, sq: Squad): number => {
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 230, z: 225 }, facing: null, frontage: null });
    // March back and forth for 30 s, keeping the squad out of supply.
    for (let t = 0; t < 30 * 20; t++) {
      sq.supplyCut = Math.max(sq.supplyCut, 1);
      if (t % 200 === 100) world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 170, z: 225 }, facing: null, frontage: null });
      if (t % 200 === 0 && t > 0) world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 230, z: 225 }, facing: null, frontage: null });
      world.step();
    }
    return sq.soldiers.reduce((s, so) => s + (so.alive ? so.fatigue : 0), 0);
  };

  it('enemies out of supply in Egyptian land tire faster', () => {
    const { world, sq } = intruder('egypt', true, 1);
    expect(desertHeat(world, sq)).toBe(DESERT_HEAT.tire);
    const hot = tired(world, sq);
    const b = intruder('egypt', false, 1);
    const plain = tired(b.world, b.sq);
    expect(hot).toBeGreaterThan(plain);
  });

  it('does nothing in supply, without the tech, or for Japan with the tech id forced in', () => {
    expect(desertHeat(intruder('egypt', true, 0).world, intruder('egypt', true, 0).sq)).toBe(1);
    const a = intruder('egypt', true, 0);
    expect(desertHeat(a.world, a.sq)).toBe(1);
    const b = intruder('egypt', false, 1);
    expect(desertHeat(b.world, b.sq)).toBe(1);
    const c = intruder('japan', true, 1);
    expect(desertHeat(c.world, c.sq)).toBe(1);
    // The owner's own squads never.
    const d = intruder('egypt', true, 1);
    const own = d.world.spawnSquad(0, 'eg_fatimid_spear', { x: 200, z: 215 }, 0);
    own.supplyCut = 1;
    expect(desertHeat(d.world, own)).toBe(1);
  });

  it('runs the same twice', () => {
    const a = intruder('egypt', true, 1, 6);
    const b = intruder('egypt', true, 1, 6);
    tired(a.world, a.sq);
    tired(b.world, b.sq);
    expect(worldHash(b.world).all).toBe(worldHash(a.world).all);
  });
});
