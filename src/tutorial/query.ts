// Read-only questions the tutorial steps ask of the world and the selection (docs/TECH.md section 29).
// Plain loops without allocations: steps ask them a few times a second.

import type { BuildingTypeId } from '../data/buildings';
import type { NationId } from '../data/nations';
import { UNIT_TYPES } from '../data/units';
import { buildTimeOf } from '../sim/economy';
import type { Army, Building, City, Squad } from '../sim/types';
import type { World } from '../sim/World';
import type { Spot } from './places';
import type { StepCtx } from './step';

/** A squad that fights for its owner: military, alive. */
export const isMilitary = (sq: Squad): boolean => !sq.destroyed && sq.type.role === 'military';

/** The human's capital, or undefined. */
export function capitalOf(c: StepCtx): City | undefined {
  const id = c.setup !== null ? c.setup.capital : c.world.player(c.player).capital;
  const city = c.world.getCity(id);
  return city !== undefined && city.owner === c.player ? city : undefined;
}

/** The capital's Town Hall, or undefined. */
export function hallOf(c: StepCtx): Building | undefined {
  const city = capitalOf(c);
  return city !== undefined ? c.world.getBuilding(city.townHall) : undefined;
}

/** True when `ids` name one of the human's military squads. */
export function hasOwn(c: StepCtx, ids: readonly number[]): boolean {
  for (let i = 0; i < ids.length; i++) {
    const sq = c.world.getSquad(ids[i]!);
    if (sq !== undefined && sq.owner === c.player && isMilitary(sq)) return true;
  }
  return false;
}

/** True when `id` is one of the setup's enemies (any squad of another player when the setup has none). */
export function isEnemy(c: StepCtx, id: number): boolean {
  const s = c.setup;
  if (s !== null && s.enemies.length > 0) return s.enemies.includes(id);
  const sq = c.world.getSquad(id);
  return sq !== undefined && sq.owner !== c.player;
}

/** True when some own military squad passes `test`. */
export function anyOwn(c: StepCtx, test: (sq: Squad, c: StepCtx) => boolean): boolean {
  const list = c.world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.owner === c.player && isMilitary(sq) && test(sq, c)) return true;
  }
  return false;
}

/** True when the selection holds an own squad of `role` ('military' for any fighting squad). */
export function selectedOwn(c: StepCtx, role: 'military' | 'citizen'): boolean {
  for (const id of c.selection.selected) {
    const sq = c.world.getSquad(id);
    if (sq === undefined || sq.owner !== c.player || sq.destroyed) continue;
    if (sq.type.role === role) return true;
  }
  return false;
}

/** The army every selected squad belongs to (own squads only), or undefined. */
export function selectedArmy(c: StepCtx): Army | undefined {
  let army = -1;
  for (const id of c.selection.selected) {
    const sq = c.world.getSquad(id);
    if (sq === undefined || sq.owner !== c.player) continue;
    if (sq.army < 0 || (army >= 0 && sq.army !== army)) return undefined;
    army = sq.army;
  }
  return army >= 0 ? c.world.getArmy(army) : undefined;
}

/** The first own army that passes `test`, or undefined. */
export function ownArmy(c: StepCtx, test: (a: Army, c: StepCtx) => boolean): Army | undefined {
  const list = c.world.armies;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (a.owner === c.player && test(a, c)) return a;
  }
  return undefined;
}

/** Own buildings of `type` that stand (sites included, razed foundations not). */
export function countOwn(c: StepCtx, type: BuildingTypeId): number {
  let n = 0;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner === c.player && b.type === type && b.state !== 'razed') n++;
  }
  return n;
}

/** The own building of `type` furthest along (finished first), or undefined. */
export function bestOwn(c: StepCtx, type: BuildingTypeId, city = -1): Building | undefined {
  let best: Building | undefined;
  let bestShare = -1;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== c.player || b.type !== type || b.state === 'razed' || (city >= 0 && b.city !== city)) continue;
    const share = siteShare(b);
    if (share > bestShare) {
      bestShare = share;
      best = b;
    }
  }
  return best;
}

/** How far a building is built: 0 to 1 (1 when finished). */
export function siteShare(b: Building): number {
  if (b.state === 'done') return 1;
  const t = buildTimeOf(b);
  return t > 0 ? Math.min(1, Math.max(0, b.progress / t)) : 0;
}

/** Centre of the living squads among `ids` into `out`; false when none lives. */
export function centreOf(c: StepCtx, ids: readonly number[], out: Spot): boolean {
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    const sq = c.world.getSquad(ids[i]!);
    if (sq === undefined || sq.destroyed) continue;
    sx += sq.anchor.x;
    sz += sq.anchor.z;
    n++;
  }
  if (n === 0) return false;
  out.x = sx / n;
  out.z = sz / n;
  return true;
}

/** Centre of the human's squads of `role` into `out`; false when there are none. */
export function roleCentre(c: StepCtx, role: 'military' | 'citizen', out: Spot): boolean {
  let sx = 0;
  let sz = 0;
  let n = 0;
  const list = c.world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.owner !== c.player || sq.destroyed || sq.type.role !== role || sq.garrison >= 0) continue;
    sx += sq.anchor.x;
    sz += sq.anchor.z;
    n++;
  }
  if (n === 0) return false;
  out.x = sx / n;
  out.z = sz / n;
  return true;
}

/** Living soldiers in the squads `ids`. */
export function aliveIn(c: StepCtx, ids: readonly number[]): number {
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    const sq = c.world.getSquad(ids[i]!);
    if (sq === undefined || sq.destroyed) continue;
    const s = sq.soldiers;
    for (let k = 0; k < s.length; k++) if (s[k]!.alive) n++;
  }
  return n;
}

/** True when every squad of `ids` is destroyed or retreating. */
export function allBeaten(c: StepCtx, ids: readonly number[]): boolean {
  for (let i = 0; i < ids.length; i++) {
    const sq = c.world.getSquad(ids[i]!);
    if (sq !== undefined && !sq.destroyed && !sq.retreating) return false;
  }
  return true;
}

const citizenNames = new Map<NationId, string>();

/** Display name of a nation's citizen ("Citizen"). */
export function citizenName(nation: NationId): string {
  let name = citizenNames.get(nation);
  if (name === undefined) {
    name = UNIT_TYPES.find((u) => u.nation === nation && u.role === 'citizen')?.name ?? 'Citizen';
    citizenNames.set(nation, name);
  }
  return name;
}

/** Whole percent text of a 0 to 1 share. */
export const percent = (share: number): string => `${Math.floor(Math.min(1, Math.max(0, share)) * 100)}%`;

/** True when the world has squads `ids` of which at least one still stands. */
export function anyStanding(world: World, ids: readonly number[]): boolean {
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq !== undefined && !sq.destroyed) return true;
  }
  return false;
}
