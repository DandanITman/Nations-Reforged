// Test scenario: one map, your army of all 4 nations, and a rival army in the field to fight.
// Milestone 2 adds cavalry, gunpowder infantry and cannons on both sides.

import { angleTo, lerp2, localToWorld, type Vec2 } from '../core/math';
import { PLAYER_COLORS, type PlayerInfo } from '../data/players';
import type { World } from '../sim/World';

export const SANDBOX_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'You', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: true },
  { id: 1, name: 'Rival', nation: 'england', color: PLAYER_COLORS[1]!, isHuman: false },
];

/** Your army: one column per nation (front to back), placed side by side. */
const NATION_BLOCKS: string[][] = [
  ['jp_yari_ashigaru', 'jp_sohei', 'jp_bushi_archer', 'jp_teppo_ashigaru', 'jp_mounted_samurai', 'jp_kunikuzushi'],
  ['eg_fatimid_spear', 'eg_fatimid_guard', 'eg_fatimid_archer', 'eg_tufekci', 'eg_mamluk_horse_archer', 'eg_culverin'],
  ['en_billman', 'en_man_at_arms', 'en_longbowman', 'en_musketeer', 'en_knight', 'en_saker'],
  ['ro_skoutatos', 'ro_palatinus', 'ro_toxotes', 'ro_handgunner', 'ro_eques', 'ro_culverin'],
];

/** The rival army: a front line and a second line, facing your start. */
const RIVAL_FRONT = ['en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'eg_fatimid_spear'];
const RIVAL_BACK = ['en_longbowman', 'en_musketeer', 'en_saker', 'en_longbowman', 'en_knight'];

/** Place a squad near `p`, moved to the nearest spot walkable for `owner`. */
function spawnNear(world: World, owner: number, typeId: string, p: Vec2, facing: number): void {
  const nav = world.map.nav;
  nav.mover = owner;
  const spot = nav.nearestWalkable(p, 60) ?? p;
  nav.mover = -1;
  world.spawnSquad(owner, typeId, spot, facing);
}

export function setupSandbox(world: World): void {
  const map = world.map;
  const centre = { x: map.width / 2, z: map.depth / 2 };

  const home = map.starts[0]!;
  const homeFacing = angleTo(home, centre);
  NATION_BLOCKS.forEach((block, b) => {
    block.forEach((typeId, row) => {
      const p = localToWorld(home, homeFacing, (b - (NATION_BLOCKS.length - 1) / 2) * 22, 18 - row * 11);
      spawnNear(world, 0, typeId, p, homeFacing);
    });
  });

  // The rival army stands in the field between your start and the map centre.
  const field = lerp2(home, centre, 0.62);
  const rivalFacing = angleTo(field, home);
  RIVAL_FRONT.forEach((typeId, i) => {
    spawnNear(world, 1, typeId, localToWorld(field, rivalFacing, (i - 2) * 16, 0), rivalFacing);
  });
  RIVAL_BACK.forEach((typeId, i) => {
    spawnNear(world, 1, typeId, localToWorld(field, rivalFacing, (i - 2) * 16, -14), rivalFacing);
  });
}
