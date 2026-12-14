// Nation uniques (play-test round 10b, data/techs.ts `nation` techs): which of them each player has, as
// plain flags. Combat, movement and economy hooks read these in hot loops, so a read is a WeakMap get, an
// array index and one length compare (the flags are rebuilt only when the player's tech list grew). A
// tech only counts for a player of its own nation (data/techs.ts TechDef.nation).

import { getTech } from '../../data/techs';
import type { World } from '../World';

/** The nation uniques a player has researched. */
export interface NationFx {
  // England (the castle nation).
  murderHoles: boolean;
  palings: boolean;
  network: boolean;
  billHooks: boolean;
  warwolf: boolean;
  hollowSquare: boolean;
  // Rome (the infantry nation).
  viae: boolean;
  pila: boolean;
  camps: boolean;
  cohortDrill: boolean;
  marian: boolean;
  theodosian: boolean;
  // Japan (the fast nation; builder japan-egypt, data/japan.ts, ./japan.ts).
  hayagake: boolean;
  bushido: boolean;
  metsubushi: boolean;
  yabusame: boolean;
  umadome: boolean;
  nagashino: boolean;
  // Egypt (plenty and chariots; data/egypt.ts, ./egypt.ts).
  nileGranaries: boolean;
  chariotRunners: boolean;
  taSeti: boolean;
  furusiyya: boolean;
  naftFire: boolean;
  desertHeat: boolean;
  /** Tech count the flags were read from. */
  seen: number;
}

/** Tech id of each flag. */
const FLAG_OF: Readonly<Record<string, keyof Omit<NationFx, 'seen'>>> = {
  murder_holes: 'murderHoles',
  longbow_palings: 'palings',
  network_of_castles: 'network',
  bill_hooks: 'billHooks',
  warwolf_train: 'warwolf',
  hollow_square: 'hollowSquare',
  viae: 'viae',
  pila: 'pila',
  marching_camps: 'camps',
  cohort_drill: 'cohortDrill',
  marian_reforms: 'marian',
  theodosian_walls: 'theodosian',
  hayagake: 'hayagake',
  bushido: 'bushido',
  metsubushi: 'metsubushi',
  yabusame: 'yabusame',
  umadome: 'umadome',
  nagashino: 'nagashino',
  nile_granaries: 'nileGranaries',
  chariot_runners: 'chariotRunners',
  ta_seti: 'taSeti',
  furusiyya: 'furusiyya',
  naft_fire: 'naftFire',
  desert_heat: 'desertHeat',
};

const fresh = (): NationFx => ({
  murderHoles: false,
  palings: false,
  network: false,
  billHooks: false,
  warwolf: false,
  hollowSquare: false,
  viae: false,
  pila: false,
  camps: false,
  cohortDrill: false,
  marian: false,
  theodosian: false,
  hayagake: false,
  bushido: false,
  metsubushi: false,
  yabusame: false,
  umadome: false,
  nagashino: false,
  nileGranaries: false,
  chariotRunners: false,
  taSeti: false,
  furusiyya: false,
  naftFire: false,
  desertHeat: false,
  seen: -1,
});

const NONE: NationFx = fresh();
const byWorld = new WeakMap<World, NationFx[]>();

/** The nation uniques of `owner` (a shared all-false record for no player). Allocation free once made. */
export function nationFx(world: World, owner: number): NationFx {
  const ps = world.playerStates[owner];
  if (ps === undefined) return NONE;
  let list = byWorld.get(world);
  if (list === undefined) {
    list = [];
    byWorld.set(world, list);
  }
  let fx = list[owner];
  if (fx === undefined) {
    fx = fresh();
    list[owner] = fx;
  }
  if (fx.seen !== ps.techs.length) refresh(world, owner, fx);
  return fx;
}

function refresh(world: World, owner: number, fx: NationFx): void {
  const ps = world.playerStates[owner]!;
  const nation = world.players[owner]?.nation;
  for (const k in FLAG_OF) fx[FLAG_OF[k]!] = false;
  for (let i = 0; i < ps.techs.length; i++) {
    const id = ps.techs[i]!;
    const flag = FLAG_OF[id];
    if (flag === undefined) continue;
    if (getTech(id)?.nation === nation) fx[flag] = true;
  }
  fx.seen = ps.techs.length;
}
