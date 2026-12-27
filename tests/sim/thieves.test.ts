// Thieves on the Hill (play-test round 17): fair camps, a fight one spear squad and some archers win, a
// short leash, leaving at minute 10, the prizes, the rules that turn them off, and the replay.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import { THIEF_CAMPS, THIEVES, type ThiefKind, type ThiefPrize } from '../../src/data/objectives';
import { NEUTRAL_COLOR, PLAYER_COLORS, type PlayerInfo } from '../../src/data/players';
import type { GameOptions } from '../../src/game/Game';
import { createMatch } from '../../src/game/match';
import { setupSkirmish } from '../../src/game/skirmish';
import { allowedOrder } from '../../src/multiplayer/orders';
import { makeSave } from '../../src/save';
import { worldHash } from '../../src/save/hash';
import { Replay } from '../../src/save/replay';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { generateMap } from '../../src/sim/map/generate';
import { cartOf, setupObjectives, thievesOffer } from '../../src/sim/objectives';
import { unitForAge } from '../../src/data/roster';
import type { Objective, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';

type Nation = PlayerInfo['nation'];

function match(seed: number, kind: MapKind = 'openPlains', nations: Nation[] = ['england', 'japan'], size: MapSize = 'small', rules: object = {}): World {
  const side = MAP_SIDE[size];
  const map = generateMap(seed, { width: side, depth: side, kind, players: nations.length });
  const players: PlayerInfo[] = nations.map((nation, id) => ({ id, name: `P${id}`, nation, color: PLAYER_COLORS[id]!, isHuman: true }));
  players.push({ id: nations.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: kind, size, ...rules } });
  setupSkirmish(world);
  setupObjectives(world);
  return world;
}

const camps = (w: World): Objective[] => w.objectives.filter((o) => o.kind === 'thievesCamp');
const campOf = (w: World, p: number): Objective => {
  const s = w.map.starts[p]!;
  return camps(w).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0]!;
};
const thieves = (w: World, o: Objective): Squad => w.squads.find((q) => q.type.id === o.unit && Math.hypot(q.anchor.x - o.x, q.anchor.z - o.z) < 20)!;
const alive = (q: Squad): number => q.soldiers.filter((s) => s.alive).length;

/** A small match on open plains whose camps are of `kind`. */
function withKind(kind: ThiefKind, nations?: Nation[]): World {
  for (let seed = 1; seed < 40; seed++) {
    const w = match(seed, 'openPlains', nations);
    if (camps(w)[0]?.unit === kind) return w;
  }
  throw new Error(`no ${kind}`);
}

function run(w: World, seconds: number, until?: (e: SimEvent) => boolean): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = w.events.lastSeq;
  let done = false;
  for (let t = 0; t < seconds * 20 && !done; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

/** Player `p`'s first squad of a line, `d` m from the camp on the way home. */
function squadNear(w: World, p: number, line: 'spear' | 'archers', o: Objective, d: number, side = 0): Squad {
  const s = w.map.starts[p]!;
  const f = Math.atan2(o.x - s.x, o.z - s.z);
  const id = unitForAge(w.players[p]!.nation, line, 1)!;
  return w.spawnSquad(p, id, { x: o.x - Math.sin(f) * d + Math.cos(f) * side, z: o.z - Math.cos(f) * d - Math.sin(f) * side }, f);
}
const attack = (w: World, squads: Squad[], o: Objective): void =>
  w.issue({ kind: 'attackMove', squadIds: squads.map((q) => q.id), target: { x: o.x, z: o.z }, facing: null, frontage: null });

/** Kill the thieves of `o` with a squad of player `p` standing there. */
function beat(w: World, p: number, o: Objective): void {
  squadNear(w, p, 'spear', o, 30);
  const q = thieves(w, o);
  for (const s of q.soldiers) if (s.alive) killSoldier(w, combatStateOf(w), s, q, null, 'melee', s.pos.x, s.pos.z + 1, 0);
  run(w, 3);
}

describe('placing the camps', () => {
  it('gives every player the same kind at the same distance on free, reachable ground', () => {
    let none = 0;
    let n = 0;
    const kinds = new Set<string>();
    for (const [i, kind] of MAP_KINDS.entries()) {
      for (const seed of [i * 2 + 1, i * 2 + 2]) {
        const w = match(seed, kind, i % 3 === 2 && seed % 2 === 0 ? ['england', 'japan', 'egypt', 'rome'] : undefined, i % 3 === 2 && seed % 2 === 0 ? 'large' : 'small');
        const list = camps(w);
        n++;
        if (list.length === 0) {
          none++;
          continue;
        }
        const players = w.players.length - 1;
        expect(list).toHaveLength(players);
        expect(new Set(list.map((o) => o.unit)).size).toBe(1);
        kinds.add(list[0]!.unit);
        const far: number[] = [];
        for (let p = 0; p < players; p++) {
          const o = campOf(w, p);
          const s = w.map.starts[p]!;
          far.push(Math.hypot(o.x - s.x, o.z - s.z));
          expect(w.map.nav.findPath({ x: s.x, z: s.z + 14 }, { x: o.x, z: o.z })).not.toBeNull();
          for (const d of w.map.deposits) expect(Math.hypot(d.x - o.x, d.z - o.z)).toBeGreaterThan(d.radius + 6);
          for (const t of w.map.trees) expect(Math.hypot(t.x - o.x, t.z - o.z)).toBeGreaterThan(7);
          for (const q of w.objectives) if (q !== o) expect(Math.hypot(q.x - o.x, q.z - o.z)).toBeGreaterThan(20);
          expect(alive(thieves(w, o))).toBe(THIEF_CAMPS[o.unit as ThiefKind].men);
        }
        expect(Math.max(...far) - Math.min(...far)).toBeLessThan(3);
        expect(Math.min(...far)).toBeGreaterThanOrEqual(THIEVES.near - 1);
        expect(Math.max(...far)).toBeLessThanOrEqual(THIEVES.far + 1);
      }
    }
    expect(none).toBeGreaterThan(0);
    expect(none / n).toBeLessThan(0.5);
    expect(kinds.size).toBeGreaterThan(1);
  }, 60000);

  it('follows the match seed, and stays off with peace, events off or raiders off', () => {
    const spots = (w: World): unknown => camps(w).map((o) => [o.unit, o.x, o.z]);
    expect(spots(match(4))).toEqual(spots(match(4)));
    expect(camps(match(4)).length).toBe(2);
    for (const rules of [{ peaceMinutes: 5 }, { events: false }, { raiders: false }]) expect(camps(match(4, 'openPlains', undefined, 'small', rules))).toHaveLength(0);
  });
});

describe('the fight', () => {
  for (const kind of Object.keys(THIEF_CAMPS) as ThiefKind[]) {
    it(`one spear squad and one archer squad beat ${kind} and lose under half`, () => {
      const w = withKind(kind);
      const o = campOf(w, 0);
      const mine = [squadNear(w, 0, 'spear', o, 60, -8), squadNear(w, 0, 'archers', o, 68, 8)];
      const men = mine.reduce((a, q) => a + alive(q), 0);
      attack(w, mine, o);
      const log = run(w, 120, (e) => e.kind === 'thievesBeaten');
      expect(log.filter((e) => e.kind === 'thievesBeaten')).toMatchObject([{ objective: o.id, owner: 0, paid: false }]);
      expect(mine.reduce((a, q) => a + alive(q), 0)).toBeGreaterThan(men / 2);
      expect(o.owner).toBe(0);
      expect(o.used).toBe(false);
    });
  }

  it('riders chase no farther than their leash and ride home', () => {
    const w = withKind('thief_rider');
    const o = campOf(w, 0);
    const riders = thieves(w, o);
    const bait = squadNear(w, 0, 'archers', o, 34);
    run(w, 2);
    // The bait runs for home; the riders follow it.
    const s = w.map.starts[0]!;
    w.issue({ kind: 'move', squadIds: [bait.id], target: { x: s.x, z: s.z }, facing: null, frontage: null });
    let far = 0;
    for (let i = 0; i < 90; i++) {
      run(w, 1);
      far = Math.max(far, ...riders.soldiers.filter((m) => m.alive).map((m) => Math.hypot(m.pos.x - o.x, m.pos.z - o.z)));
    }
    expect(far).toBeGreaterThan(12);
    expect(far).toBeLessThan(THIEF_CAMPS.thief_rider.leash + 25);
    expect(Math.hypot(riders.anchor.x - o.x, riders.anchor.z - o.z)).toBeLessThan(14);
  }, 20000);

  it('they never leave their post alone, and pack up at minute 10', () => {
    const w = match(4);
    const o = campOf(w, 0);
    const q = thieves(w, o);
    const at = { x: q.anchor.x, z: q.anchor.z };
    w.vision.reveal(0, o.x, o.z, 30, 5);
    expect(run(w, 5).some((e) => e.kind === 'thievesFound' && e.owner === 0)).toBe(true);
    const log = run(w, THIEVES.leaveAt - 8);
    expect(log.some((e) => e.kind === 'thievesLeft')).toBe(false);
    expect(Math.hypot(q.anchor.x - at.x, q.anchor.z - at.z)).toBeLessThan(6);
    // Only the player who had found it hears of it.
    expect(run(w, 6).filter((e) => e.kind === 'thievesLeft')).toMatchObject([{ objective: o.id, owner: 0 }]);
    expect(camps(w).every((c) => c.used)).toBe(true);
    // They walk off into a wood or over the edge of the map (round 18): nobody vanishes in the open.
    expect(q.destroyed).toBe(false);
    run(w, 90);
    expect(w.squads.some((s) => s.type.id === o.unit && !s.destroyed)).toBe(false);
    expect(Math.hypot(q.anchor.x - at.x, q.anchor.z - at.z)).toBeGreaterThan(35);
  }, 60000);

  it('stand round their fire while one walks his rounds, and run to their ranks at an alarm', () => {
    const w = withKind('thief_club');
    const o = campOf(w, 0);
    const q = thieves(w, o);
    run(w, 20);
    const fire = q.soldiers.filter((s) => Math.hypot(s.pos.x - o.x, s.pos.z - o.z) < 4.5);
    expect(fire).toHaveLength(9);
    const sentry = q.soldiers[0]!;
    const seen = { ...sentry.pos };
    expect(Math.hypot(seen.x - o.x, seen.z - o.z)).toBeGreaterThan(6.5);
    run(w, 5);
    expect(Math.hypot(sentry.pos.x - seen.x, sentry.pos.z - seen.z)).toBeGreaterThan(3);
    const foe = squadNear(w, 0, 'spear', o, 30);
    attack(w, [foe], o);
    for (let i = 0; i < 20 && !q.engaged; i++) run(w, 1);
    expect(q.engaged).toBe(true);
  }, 20000);
});

describe('the prizes', () => {
  const choose = (w: World, player: number, o: Objective, choice: ThiefPrize | 'pay'): SimEvent[] => {
    w.issue({ kind: 'thieves', player, objective: o.id, choice });
    return run(w, 0.2);
  };

  it('the cart: only the winner, once', () => {
    const w = match(4);
    const o = campOf(w, 0);
    expect(thievesOffer(w, 0, o.id, 'cart')).toBe('Beat the thieves first');
    beat(w, 0, o);
    expect(thievesOffer(w, 1, o.id, 'cart')).not.toBeNull();
    const before = { ...w.player(0).resources };
    expect(choose(w, 1, o, 'cart').some((e) => e.kind === 'thievesPrize')).toBe(false);
    choose(w, 0, o, 'cart');
    choose(w, 0, o, 'cart');
    // It rolls to the town first (round 18), and counts when it gets there.
    const cart = cartOf(w, 0);
    const wagon = w.squads.filter((s) => s.owner === 0 && s.delivery && !s.destroyed);
    expect(wagon).toHaveLength(1);
    expect(wagon[0]!.levyPop).toBe(0);
    expect(w.player(0).resources.timber).toBe(before.timber);
    const log = run(w, 120, () => wagon[0]!.destroyed);
    expect(log.filter((e) => e.kind === 'delivered').map((e) => e.kind === 'delivered' && e.amount)).toEqual([cart.food, cart.timber, cart.stone].filter((n) => n));
    expect(w.player(0).resources.timber - before.timber).toBe(cart.timber);
    expect(w.player(0).resources.stone - before.stone).toBe(cart.stone);
    expect((cart.food ?? 0) + (cart.timber ?? 0) + (cart.stone ?? 0)).toBe(150);
    expect(o.used).toBe(true);
  });

  it('nobody chooses: the cart comes by itself', () => {
    const w = match(4);
    const o = campOf(w, 0);
    beat(w, 0, o);
    expect(run(w, THIEVES.choose + 2).filter((e) => e.kind === 'thievesPrize')).toMatchObject([{ owner: 0, prize: 'cart' }]);
  });

  it('the thieves join as one full squad, if there is room', () => {
    const w = match(4);
    const o = campOf(w, 0);
    beat(w, 0, o);
    const cap = w.player(0).popCap;
    w.player(0).popCap = 0;
    expect(thievesOffer(w, 0, o.id, 'join')).toMatch(/houses/);
    w.player(0).popCap = cap;
    choose(w, 0, o, 'join');
    const q = w.squads.find((s) => s.owner === 0 && s.type.id === o.unit)!;
    expect(alive(q)).toBe(THIEF_CAMPS[o.unit as ThiefKind].men);
    // They come to the town by themselves.
    run(w, 80);
    const home = w.map.starts[0]!;
    expect(Math.hypot(q.anchor.x - home.x, q.anchor.z - home.z)).toBeLessThan(30);
  });

  it('they show the enemy town and rob his caravans, up to the limit', () => {
    const w = match(4);
    const o = campOf(w, 0);
    beat(w, 0, o);
    const town = w.map.starts[1]!;
    expect(w.vision.visible(0, town.x, town.z)).toBe(false);
    choose(w, 0, o, 'enemy');
    run(w, 1);
    expect(w.vision.visible(0, town.x, town.z)).toBe(true);
    w.player(0).resources.wealth = 0;
    w.player(1).resources.wealth = 500;
    const trade = { kind: 'tradeArrived', route: 0, squad: 0, owner: 1, x: town.x, z: town.z, amount: 50 } as unknown as Parameters<World['events']['push']>[0];
    for (let i = 0; i < 3; i++) {
      w.events.push(trade, w.tick);
      run(w, 2);
    }
    expect(w.player(0).resources.wealth).toBe(THIEVES.rob);
    expect(w.player(1).resources.wealth).toBe(500 - THIEVES.rob);
  });

  it('a trader nation with a squad there may pay them off', () => {
    const w = match(4, 'openPlains', ['persians', 'japan']);
    const o = campOf(w, 0);
    expect(thievesOffer(w, 1, o.id, 'pay')).toMatch(/does not pay/);
    expect(thievesOffer(w, 0, o.id, 'pay')).toMatch(/squad/);
    const scout = w.squads.find((q) => q.owner === 0 && q.type.role === 'scout')!;
    w.issue({ kind: 'move', squadIds: [scout.id], target: { x: o.x + 14, z: o.z }, facing: null, frontage: null });
    for (let i = 0; i < 60 && thievesOffer(w, 0, o.id, 'pay') !== null; i++) run(w, 1);
    const food = w.player(0).resources.food;
    const log = choose(w, 0, o, 'pay');
    expect(log.filter((e) => e.kind === 'thievesBeaten')).toMatchObject([{ owner: 0, paid: true }]);
    expect(food - w.player(0).resources.food).toBe(THIEVES.pay.food);
    expect(thievesOffer(w, 0, o.id, 'cart')).toBeNull();
  });

  it('a remote player may order only for himself, with a known choice', () => {
    const w = match(4);
    const cmd = { kind: 'thieves', player: 1, objective: camps(w)[0]!.id, choice: 'cart' };
    expect(allowedOrder(w, 1, cmd as never)).toBe(true);
    expect(allowedOrder(w, 0, cmd as never)).toBe(false);
    expect(allowedOrder(w, 1, { ...cmd, choice: 'gold' } as never)).toBe(false);
  });
});

it.each(['join', 'cart'] as const)('a saved fight for the camp replays to the same world (%s)', (choice) => {
  const options: GameOptions = {
    seed: 4,
    debug: false,
    mode: 'skirmish',
    rules: { ...DEFAULT_RULES, map: 'openPlains', size: 'small' },
    players: ['persians', 'japan'].map((nation, id) => ({ id, name: `P${id}`, nation: nation as Nation, color: PLAYER_COLORS[id]!, isHuman: true })),
  };
  const w = createMatch(options).world;
  const o = campOf(w, 0);
  const scout = w.squads.find((q) => q.owner === 0 && q.type.role === 'scout')!;
  w.issue({ kind: 'move', squadIds: [scout.id], target: { x: o.x + 14, z: o.z }, facing: null, frontage: null });
  while (w.tick < 1200 && thievesOffer(w, 0, o.id, 'pay') !== null) w.step();
  w.issue({ kind: 'thieves', player: 0, objective: o.id, choice: 'pay' });
  w.step();
  w.issue({ kind: 'thieves', player: 0, objective: o.id, choice });
  // Long enough for the thieves to be out of sight and for the cart to be on its way.
  for (let i = 0; i < 700; i++) w.step();
  expect(w.squads.some((q) => q.owner === 0 && (choice === 'join' ? q.type.id === o.unit : q.name === 'Stolen cart'))).toBe(true);
  const save = JSON.parse(JSON.stringify(makeSave({ world: w, options, humanPlayer: 0 }, 'Thieves')));
  const again = createMatch(save.options);
  const replay = new Replay(again.world, save, again.setupQueued);
  while (!replay.done) replay.run(50);
  replay.finish();
  expect(replay.mismatches).toBe(0);
  expect(worldHash(again.world)).toEqual(worldHash(w));
  expect(campOf(again.world, 0).used).toBe(true);
}, 30000);
