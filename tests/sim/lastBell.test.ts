// The Last Bell (play-test round 17, sim/capture/lastBell.ts): once a match, only while an enemy's countdown
// runs on the capital, and every nation's own last stand.

import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/forts';
import { HERO_OF, heroAbilityOf } from '../../src/data/heroes';
import { EMPTY_FORT, LAST_BELL, LAST_LEVY, LOOSE_ELEPHANTS, MUD, ROME_HOLDS, SAMURAI, SMOKE_AWAY, TENT, TEN_THOUSAND, YEOMEN } from '../../src/data/lastBell';
import type { NationId } from '../../src/data/nations';
import { unitForAge } from '../../src/data/roster';
import type { UnitLine } from '../../src/data/units';
import { allowedOrder } from '../../src/multiplayer/orders';
import { applyReplica, createReplica } from '../../src/multiplayer/replica';
import { worldHash } from '../../src/save/hash';
import { Replay } from '../../src/save/replay';
import { bellMoment, chaseTent } from '../../src/sim/ai/military/lastBell';
import { hallInfo, lastBellProblem, newHallInfo } from '../../src/sim/capture';
import { bellHidden, bellRuns, isLoose, mudPace } from '../../src/sim/capture/bellState';
import { burningMen } from '../../src/sim/combat/burning';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { spawnFor } from '../../src/sim/economy/players';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { heroBuffOf, mustStand, truced } from '../../src/sim/heroes/buffs';
import { hurtSquads } from '../../src/sim/heroes/cries';
import { shaken } from '../../src/sim/nations/warState';
import { damageBuilding } from '../../src/sim/structures';
import type { City, SimEvent, Squad } from '../../src/sim/types';
import { aliveCount } from '../../src/sim/units/formation';
import { World } from '../../src/sim/World';
import { noteFor } from '../../src/ui/notify';
import { flatMap } from './helpers';

/** Player 1 (`nation`) has a capital in the middle, a town far north and four citizens; player 0 is Rome. */
function start(nation: NationId, foes = 3) {
  const map = flatMap(480);
  map.starts = [{ x: 60, z: 60, radius: 20 }, { x: 240, z: 240, radius: 20 }] as never;
  const w = new World(map, { seed: 5, players: [
    { id: 0, name: 'A', nation: nation === 'rome' ? 'england' : 'rome', color: 1, isHuman: true },
    { id: 1, name: 'B', nation, color: 2, isHuman: true },
  ], rules: { startAge: 3 } as never });
  setupSkirmishPlayer(w, 0);
  setupSkirmishPlayer(w, 1);
  const city = w.getCity(w.player(1).capital)!;
  const hall = w.getBuilding(city.townHall)!;
  finishBuilding(w, econOf(w), placeBuilding(w, 1, 'town_hall', 240, 420, 0, -1, false));
  const put = (p: number, line: UnitLine, x: number, z: number): Squad => {
    const sq = spawnFor(w, p, unitForAge(w.players[p]!.nation, line, 3)!, x, z, 0);
    sq.stance = 'standGround';
    return sq;
  };
  for (let i = 0; i < 4; i++) spawnFor(w, 1, civilTypeId(nation, 'citizen'), 225 + i * 10, 222, 0);
  const enemy: Squad[] = [];
  for (let i = 0; i < foes; i++) enemy.push(put(0, 'spear', 225 + i * 15, 258));
  const ring = { kind: 'lastBell', player: 1, city: city.id } as const;
  const log: SimEvent[] = [];
  let seq = w.events.lastSeq;
  const run = (s: number, each?: () => void): void => {
    for (let t = 0; t < Math.round(s * 20); t++) {
      w.step();
      seq = w.events.forEachSince(seq, (e) => void log.push(e));
      each?.();
    }
  };
  const smash = (c: City = city): void => {
    const b = w.getBuilding(c.townHall)!;
    damageBuilding(w, b, b.integrity * 0.95, 'stone', b.x, 5, b.z, 0);
  };
  return { w, city, hall, ring, log, run, smash, put, enemy };
}

/** The same, with the hall broken and the bell rung. */
function rung(nation: NationId, before?: (t: ReturnType<typeof start>) => void, foes = 3) {
  const t = start(nation, foes);
  before?.(t);
  t.smash();
  t.run(1);
  expect(lastBellProblem(t.w, 1)).toBeNull();
  t.w.issue(t.ring);
  t.run(0.05);
  const e = t.log.find((x) => x.kind === 'lastBell') as Extract<SimEvent, { kind: 'lastBell' }> | undefined;
  expect(e).toMatchObject({ nation, owner: 1, by: 0, city: t.city.id });
  return { ...t, e: e! };
}

const NATION_IDS = Object.keys(LAST_BELL) as NationId[];
const left = (w: World, city: City): number => {
  const h = newHallInfo();
  hallInfo(w, city, h);
  return h.left;
};
const own = (w: World, type: string): Squad[] => w.squads.filter((s) => s.owner === 1 && !s.destroyed && s.type.id === type);

describe('the Last Bell rules', () => {
  it('refuses with no countdown, on another town, and a second time', () => {
    const t = start('japan');
    const why = () => t.log.filter((e) => e.kind === 'refused').map((e) => (e as { reason: string }).reason);
    t.w.issue(t.ring);
    t.run(0.1);
    expect(why()).toEqual(['Only while an enemy takes your capital']);
    const other = t.w.cities.find((c) => c.owner === 1 && c !== t.city)!;
    // A broken hall in another town is no reason to ring.
    t.put(0, 'spear', other.x, other.z + 18);
    t.smash(other);
    t.run(1);
    expect(left(t.w, other)).toBeGreaterThan(0);
    expect(lastBellProblem(t.w, 1)).toBe('Only while an enemy takes your capital');
    t.smash();
    t.run(1);
    t.w.issue({ ...t.ring, city: other.id });
    t.run(0.1);
    expect(why()[1]).toBe('Only your capital has a Last Bell');
    expect(t.w.player(1).bellUsed).toBeFalsy();
    t.w.issue(t.ring);
    t.w.issue(t.ring);
    t.run(0.1);
    expect(t.w.player(1).bellUsed).toBe(true);
    expect(why()[2]).toBe('The Last Bell has rung already');
    expect(t.log.filter((e) => e.kind === 'lastBell')).toHaveLength(1);
  });

  it('has a name, a line for each side and a painted icon for every nation', () => {
    for (const n of NATION_IDS) {
      const d = LAST_BELL[n];
      expect(d.name.length * d.help.length * d.foe.length).toBeGreaterThan(0);
      expect(d.help.length).toBeLessThan(90);
      expect(existsSync(`src/assets/icons/${d.icon}.webp`), d.icon).toBe(true);
    }
  });

  it('tells both sides what happens', () => {
    const { w, e } = rung('khmer');
    expect(JSON.stringify(noteFor(w, e, 1))).toContain(LAST_BELL.khmer.name);
    expect(JSON.stringify(noteFor(w, e, 0))).toContain(LAST_BELL.khmer.foe);
  });
});

describe('each nation makes its own last stand', () => {
  it('Japan: seven elite samurai step out', () => {
    const { w } = rung('japan');
    expect(own(w, SAMURAI.unit).map(aliveCount)).toEqual([7]);
  });

  it('Egypt: the enemy wades at half pace and the countdown slows for 30 s', () => {
    const { w, city, enemy, run } = rung('egypt');
    expect(mudPace(w, enemy[0]!)).toBe(MUD.pace);
    expect(mudPace(w, w.squads.find((s) => s.owner === 1)!)).toBe(1);
    const was = left(w, city);
    run(10);
    expect(was - left(w, city)).toBeCloseTo(10 * MUD.clock, 0);
    expect(shaken(enemy[0]!, w.time)).toBe(true);
    run(MUD.time - 10);
    expect(mudPace(w, enemy[0]!)).toBe(1);
  });

  it('England: the citizens take longbows and go back to work after a minute', () => {
    const { w, run } = rung('england', undefined, 1);
    const men = own(w, YEOMEN.unit);
    expect(men.length).toBeGreaterThanOrEqual(4);
    run(YEOMEN.time + 1);
    expect(own(w, YEOMEN.unit)).toHaveLength(0);
    const back = men.filter((s) => !s.destroyed);
    expect(back.length).toBeGreaterThan(0);
    for (const s of back) expect(s.type.role).toBe('citizen');
  });

  it('Rome: the countdown goes up to 60 s', () => {
    const { w, city, run } = rung('rome');
    expect(left(w, city)).toBeGreaterThan(ROME_HOLDS.time - 0.5);
    run(CAPTURE.hallCountdown + 5);
    expect(city.owner).toBe(1);
  });

  it('Inca: three waves of stones hurt the crowd', () => {
    const { w, enemy, run } = rung('inca');
    const men = (): number => enemy.reduce((a, s) => a + aliveCount(s), 0);
    const was = men();
    let most = 0;
    run(14, () => (most = Math.max(most, w.projectiles.length)));
    expect(most).toBeGreaterThan(20);
    expect(men()).toBeLessThan(was - 5);
    expect(bellRuns(w)).toHaveLength(0);
  });

  it('Mexica: the levy comes in any age, even after a Final Levy', () => {
    const { w } = rung('mexica', (t) => (t.w.player(1).levyUsed = true));
    const men = w.squads.filter((s) => s.owner === 1 && s.levyPop);
    expect(w.player(1).age).toBe(3);
    expect(men.length).toBeGreaterThanOrEqual(2);
    for (const s of men) expect(aliveCount(s)).toBe(LAST_LEVY.men);
  });

  it('Mongols: the town is lost, and the tent founds a new capital 150 m away', () => {
    const { w, city, run, hall } = rung('mongols');
    const cart = bellRuns(w)[0]!.men[0]!.sq;
    expect(city.owner).toBe(0);
    expect(w.player(1).defeated).toBe(false);
    run(TENT.limit + 5);
    expect(cart.destroyed).toBe(true);
    const next = w.getCity(w.player(1).capital)!;
    expect(next).toMatchObject({ owner: 1, capital: true });
    expect(Math.hypot(next.x - hall.x, next.z - hall.z)).toBeGreaterThanOrEqual(TENT.away - 1);
    expect(w.player(1).defeated).toBe(false);
    expect(bellRuns(w)).toHaveLength(0);
  });

  it('Mongols: the player is out when the enemy catches the tent, and the computer goes after it', () => {
    const { w, run } = rung('mongols', (t) => void t.put(0, 'shock', 240, 275));
    const orders: unknown[] = [];
    chaseTent(w, 0, (c) => (orders.push(c), w.issue(c)));
    expect(orders).toHaveLength(1);
    const cart = bellRuns(w)[0]!.men[0]!.sq;
    for (const so of cart.soldiers) so.alive = false;
    cart.destroyed = true;
    run(0.2);
    expect(w.player(1).defeated).toBe(true);
  });

  it('Haudenosaunee: foot near the hall vanish on open ground, then strike', () => {
    const { w, e, run } = rung('haudenosaunee', (t) => void t.put(1, 'shock', 240, 215));
    const r = bellRuns(w)[0]!;
    const men = r.men.map((m) => m.sq);
    expect(men.length).toBeGreaterThan(0);
    expect(e.until - w.time).toBeCloseTo(SMOKE_AWAY.hide, 0);
    run(1);
    for (const s of men) {
      expect(bellHidden(s, w.time)).toBe(true);
      expect(w.vision.squadVisible(0, s)).toBe(false);
    }
    run(SMOKE_AWAY.hide);
    for (const s of men) expect(bellHidden(s, w.time)).toBe(false);
    expect(bellRuns(w)).toHaveLength(0);
  });

  it('Khmer: four riderless elephants trample friend and foe, then leave for good', () => {
    const t = rung('khmer', (x) => void x.put(1, 'spear', 240, 262));
    const beasts = t.w.squads.filter((s) => s.riderless);
    expect(beasts).toHaveLength(LOOSE_ELEPHANTS.count);
    const hurt = new Set<number>();
    const men = t.w.squads.filter((s) => s.type.role === 'military' && !s.riderless);
    t.run(LOOSE_ELEPHANTS.time + 16);
    for (const s of men) if (aliveCount(s) < s.type.squadSize) hurt.add(s.owner);
    expect([...hurt].sort()).toEqual([0, 1]);
    expect(beasts.every((s) => s.destroyed)).toBe(true);
  });

  it('Byzantines: enemies in the ring catch fire, own men do not', () => {
    const { w, run } = rung('byzantines', (t) => void t.put(1, 'spear', 240, 222));
    const seen = new Set<number>();
    run(6, () => burningMen(w).forEach((b) => seen.add(b.sq.owner)));
    expect([...seen]).toEqual([0]);
  });

  it('Kievan Rus: the other town sends a squad at a run', () => {
    const { w } = rung('kievan_rus');
    const men = bellRuns(w)[0]!.men.map((m) => m.sq);
    expect(men).toHaveLength(1);
    expect(men[0]!.speedMult).toBeGreaterThan(1);
  });

  it('Chinese: the countdown stands still for 25 s', () => {
    const { w, city, run } = rung('chinese');
    const was = left(w, city);
    run(EMPTY_FORT.time - 1);
    expect(left(w, city)).toBeCloseTo(was, 0);
    run(4);
    expect(left(w, city)).toBeLessThan(was - 1);
  });

  it('Persians: thinned shock squads are full again and two stand at the hall', () => {
    const { w } = rung('persians', (t) => {
      const sq = t.put(1, 'shock', 60, 420);
      for (const so of sq.soldiers.slice(4)) so.alive = false;
    });
    const men = w.squads.filter((s) => s.owner === 1 && !s.destroyed && s.type.line === 'shock');
    expect(men).toHaveLength(1 + TEN_THOUSAND.guard);
    for (const s of men) expect(aliveCount(s)).toBe(s.type.squadSize);
  });
});

describe('the Last Bell and the war cries', () => {
  it('a bell rung in Jigonhsasee\'s truce: nobody strikes for 6 s, the men still vanish, and then strike', () => {
    const t = rung('haudenosaunee', (x) => {
      x.put(1, 'shock', 240, 215);
      const h = spawnFor(x.w, 1, HERO_OF.haudenosaunee, 240, 250, 0);
      x.w.step();
      x.w.issue({ kind: 'heroAbility', player: 1, squad: h.id });
      x.w.step();
      expect(truced(x.enemy[0]!, x.w.time)).toBe(true);
    });
    const foes = (): number => t.enemy.reduce((a, s) => a + aliveCount(s), 0);
    const men = bellRuns(t.w)[0]!.men.map((m) => m.sq);
    const before = foes();
    t.run(3);
    expect(foes()).toBe(before);
    expect(men.every((s) => bellHidden(s, t.w.time))).toBe(true);
    expect(t.w.vision.squadVisible(0, men[0]!)).toBe(false);
    t.run(SMOKE_AWAY.hide + 14);
    expect(foes()).toBeLessThan(before);
    expect(bellRuns(t.w)).toHaveLength(0);
  });

  it('a loose elephant in a truce runs on and treads on nobody', () => {
    const t = rung('khmer');
    const men = t.w.squads.filter((s) => s.type.role === 'military' && !s.riderless);
    for (const s of t.w.squads) heroBuffOf(s).truceUntil = t.w.time + 6;
    const count = (): number => men.reduce((a, s) => a + aliveCount(s), 0);
    const before = count();
    t.run(5.5);
    expect(count()).toBe(before);
    expect(t.w.squads.filter((s) => s.riderless).every((s) => s.moving)).toBe(true);
    t.run(LOOSE_ELEPHANTS.time);
    expect(count()).toBeLessThan(before);
  });

  it('no hero or city fills the ranks of a loose elephant or a bowman of the bell', () => {
    const t = rung('khmer', undefined, 1);
    const hero = spawnFor(t.w, 1, HERO_OF.khmer, 240, 228, 0);
    expect(hurtSquads(t.w, hero, heroAbilityOf(HERO_OF.khmer)!).some((s) => s.riderless)).toBe(false);
    expect(t.w.squads.filter((s) => s.riderless).every(isLoose)).toBe(true);
    const e = rung('england', undefined, 1);
    const men = own(e.w, YEOMEN.unit);
    expect(men.length).toBeGreaterThan(0);
    e.run(YEOMEN.time + 1, () => expect(men.every((s) => aliveCount(s) <= 1)).toBe(true));
    expect(men.some(isLoose)).toBe(false);
  });

  it('Theodora\'s cry and the ring of fire end each at its own time', () => {
    const t = rung('byzantines', (x) => {
      const h = spawnFor(x.w, 1, HERO_OF.byzantines, 240, 228, 0);
      x.w.step();
      x.w.issue({ kind: 'heroAbility', player: 1, squad: h.id });
      x.w.step();
      expect(mustStand(h)).toBe(true);
    });
    t.run(21);
    expect(t.w.squads.some(mustStand)).toBe(false);
    expect(bellRuns(t.w)).toHaveLength(0);
  });
});

describe('the Last Bell in a match', () => {
  it('is an order its own player may send, and reaches both screens', () => {
    const { w, ring, city } = rung('rome');
    expect(allowedOrder(w, 1, ring)).toBe(true);
    expect(allowedOrder(w, 0, ring)).toBe(false);
    expect(allowedOrder(w, 1, { ...ring, city: 0.5 })).toBe(false);
    const guest = start('rome').w;
    for (const seat of [0, 1]) {
      const frame = createReplica(w, seat).capture(true);
      expect(frame).toContain('"lastBell"');
      applyReplica(guest, frame, seat);
    }
    expect(guest.player(1).bellUsed).toBe(true);
    expect(left(guest, guest.getCity(city.id)!)).toBeCloseTo(left(w, city));
  });

  it.each(NATION_IDS)('replays to the same hash: %s', (nation) => {
    const make = () => {
      const t = start(nation);
      t.put(1, 'spear', 240, 215);
      t.w.recorder = [];
      t.smash();
      return t;
    };
    const a = make();
    a.run(1);
    a.w.issue(a.ring);
    a.run(25);
    expect(a.w.player(1).bellUsed).toBe(true);
    const b = make().w;
    const replay = new Replay(b, { tick: a.w.tick, log: a.w.recorder! });
    replay.runAll();
    replay.finish();
    expect(worldHash(b)).toEqual(worldHash(a.w));
    delete b.player(1).bellUsed;
    expect(worldHash(b)).not.toEqual(worldHash(a.w));
  });

  it('the computer rings at its own moment: Egypt at once, the Mongols last', () => {
    const at = (nation: NationId): number => {
      const t = start(nation, 1);
      t.smash();
      for (let s = 0; s < 40; s++) {
        t.run(1);
        if (bellMoment(t.w, 1)) return s;
        if (t.city.owner !== 1) return 99;
      }
      return 99;
    };
    expect(at('egypt')).toBeLessThan(3);
    const m = at('mongols');
    expect(m).toBeGreaterThan(15);
    expect(m).toBeLessThan(30);
  });
});
