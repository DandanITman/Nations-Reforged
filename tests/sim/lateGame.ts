// A heavy late-game scene for the perf probes (play-test round 10, perf): a large generated map, four AI
// players, three cities each full of Houses (families), markets and barracks, slitted Watch Forts with
// fire arrows, and four battles at once (one at each capital, about 100 soldiers a side, archers
// behind), plus rams and trebuchets on one capital. No vitest import, so a scratch page can bundle it.

import { MAP_SIDE } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, rich } from './fortsHelpers';

const NATIONS: NationId[] = ['japan', 'england', 'egypt', 'rome'];
const MELEE = ['jp_yari_ashigaru', 'en_man_at_arms', 'jp_sohei', 'en_billman', 'eg_fatimid_guard'];
const RANGED = ['jp_bushi_archer', 'en_longbowman'];

export interface LateGame {
  world: World;
  cities: City[];
  houses: number;
  soldiers: number;
}

/** True when a `half` m square round (x, z) is all walkable. */
function open(world: World, x: number, z: number, half: number): boolean {
  const nav = world.map.nav;
  for (let dx = -half; dx <= half; dx += 2) for (let dz = -half; dz <= half; dz += 2) if (!nav.isWalkable(x + dx, z + dz)) return false;
  return true;
}

/** The nearest open spot to (x, z) on rings out to `reach` m, or null. */
function spot(world: World, x: number, z: number, half: number, reach: number): { x: number; z: number } | null {
  if (open(world, x, z, half)) return { x, z };
  for (let r = 6; r <= reach; r += 6) {
    const n = Math.max(6, Math.floor((2 * Math.PI * r) / 8));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (open(world, px, pz, half)) return { x: px, z: pz };
    }
  }
  return null;
}

/** A finished building of `p` in `city` on open ground near (x, z) (no placement rules). */
function put(world: World, p: number, type: 'house' | 'market' | 'barracks', city: City, x: number, z: number): Building | null {
  const s = spot(world, x, z, type === 'house' ? 5 : 9, 40);
  if (s === null) return null;
  const b = placeBuilding(world, p, type, s.x, s.z, 0, city.id, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** Fill a city: a market, a barracks and ten Houses on rings round its hall. */
function fill(world: World, p: number, city: City): number {
  put(world, p, 'market', city, city.x - 26, city.z + 14);
  put(world, p, 'barracks', city, city.x + 26, city.z - 14);
  let houses = 0;
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + 0.3;
    const r = 30 + (k % 2) * 12;
    if (put(world, p, 'house', city, city.x + Math.cos(a) * r, city.z + Math.sin(a) * r) !== null) houses++;
  }
  return houses;
}

/** A squad of `p` at the nearest open spot to (x, z), or null. */
function squad(world: World, p: number, type: string, x: number, z: number, facing: number): Squad | null {
  const s = spot(world, x, z, 4, 30);
  return s === null ? null : world.spawnSquad(p, type, s, facing);
}

export function lateGame(seed = 7, rows = 1): LateGame {
  const players: PlayerInfo[] = NATIONS.map((nation, i) => ({
    id: i,
    name: `P${i}`,
    nation,
    color: 0x2f6fdb + i * 0x203010,
    isHuman: false,
    difficulty: 'normal',
  }));
  players.push({ id: 4, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.large, depth: MAP_SIDE.large, kind: 'openPlains', players: 4 });
  const world = new World(map, { players, seed });
  setupSkirmish(world);
  setupObjectives(world);
  const g = populate(world, rows);
  world.recorder = [];
  return g;
}

/**
 * Add the late-game cities, forts and battles to a skirmish world of four players (ids 0 to 3). `rows`
 * lines of squads a side in each battle (1 gives about 1,000 soldiers in all).
 */
export function populate(world: World, rows = 1): LateGame {
  const map = world.map;
  const mid = { x: map.width / 2, z: map.depth / 2 };
  const cities: City[] = [];
  let houses = 0;
  for (let p = 0; p < 4; p++) {
    rich(world, p, 1e6);
    world.player(p).age = 4;
    const cap = world.getCity(world.player(p).capital)!;
    cities.push(cap);
    houses += fill(world, p, cap);
    // Two more cities 170 m from the capital, 50 degrees either side of the way to the map centre.
    const base = Math.atan2(mid.z - cap.z, mid.x - cap.x);
    for (const turn of [-0.9, 0.9]) {
      const s = spot(world, cap.x + Math.cos(base + turn) * 170, cap.z + Math.sin(base + turn) * 170, 12, 50);
      if (s === null) continue;
      const c = addCity(world, p, s.x, s.z);
      cities.push(c);
      houses += fill(world, p, c);
    }
    // Two Watch Forts toward the centre, slits and fire arrows bought at once (they finish in the warm-up).
    for (const turn of [-0.5, 0.5]) {
      const s = spot(world, cap.x + Math.cos(base + turn) * 55, cap.z + Math.sin(base + turn) * 55, 5, 30);
      if (s === null) continue;
      const f = addBuilding(world, 'watch_fort', p, cap.id, s.x, s.z);
      world.issue({ kind: 'upgradePiece', player: p, building: f.id, upgrade: 'arrowSlits' });
    }
  }
  // A battle at each capital: the next player attacks from the map centre side, the owner defends.
  for (let p = 0; p < 4; p++) {
    const cap = world.getCity(world.player(p).capital)!;
    const foe = (p + 1) % 4;
    const dir = Math.atan2(mid.z - cap.z, mid.x - cap.x);
    const fx = Math.cos(dir);
    const fz = Math.sin(dir);
    const sx = -fz;
    const sz = fx;
    const defend: Squad[] = [];
    const attack: Squad[] = [];
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < 6; i++) {
        const o = (i - 2.5) * 17;
        const d = squad(world, p, MELEE[(i + r) % MELEE.length]!, cap.x + fx * (70 - r * 12) + sx * o, cap.z + fz * (70 - r * 12) + sz * o, dir);
        if (d !== null) defend.push(d);
        const a = squad(world, foe, MELEE[(i + r + 2) % MELEE.length]!, cap.x + fx * (105 + r * 12) + sx * o, cap.z + fz * (105 + r * 12) + sz * o, dir + Math.PI);
        if (a !== null) attack.push(a);
      }
    }
    for (let i = 0; i < 3; i++) {
      const o = (i - 1) * 22;
      squad(world, p, RANGED[i % 2]!, cap.x + fx * 55 + sx * o, cap.z + fz * 55 + sz * o, dir);
      squad(world, foe, RANGED[(i + 1) % 2]!, cap.x + fx * 122 + sx * o, cap.z + fz * 122 + sz * o, dir + Math.PI);
    }
    for (let i = 0; i < attack.length; i++) world.issue({ kind: 'attack', squadIds: [attack[i]!.id], target: defend[i % defend.length]!.id });
  }
  // A siege on player 0's capital: two rams and two trebuchets of player 3 on its houses and hall.
  {
    const cap = world.getCity(world.player(0).capital)!;
    const dir = Math.atan2(mid.z - cap.z, mid.x - cap.x);
    const own = world.buildings.filter((b) => b.city === cap.id && b.type !== 'watch_fort');
    for (let i = 0; i < 2; i++) {
      const ram = squad(world, 3, 'en_ram', cap.x + Math.cos(dir + 0.8) * 80, cap.z + Math.sin(dir + 0.8) * 80, dir + Math.PI);
      if (ram !== null) world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: own[i + 1]!.id });
      const treb = squad(world, 3, 'en_trebuchet', cap.x + Math.cos(dir - 0.8) * 150, cap.z + Math.sin(dir - 0.8) * 150, dir + Math.PI);
      if (treb !== null) world.issue({ kind: 'attackBuilding', squadIds: [treb.id], target: own[i]!.id });
    }
  }
  let soldiers = 0;
  for (const sq of world.squads) soldiers += sq.soldiers.length;
  return { world, cities, houses, soldiers };
}

/** Buy fire arrows on every slitted Watch Fort that can take them (call after the slits finish). */
export function buyFireArrows(world: World): void {
  for (const b of world.buildings) {
    if (b.type === 'watch_fort' && b.owner < 4) world.issue({ kind: 'upgradePiece', player: b.owner, building: b.id, upgrade: 'fireArrows' });
  }
}
