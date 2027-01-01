// Wall men and ladders need their anchor buildings to exist before their poses can be installed.
import { dropMantlets, mantletFacing, setMantlets, setReplicaSuppression, towerSuppression } from '../sim/combat/siegeCover';
import { peekSiege, siegeOf, siegeStateOf } from '../sim/combat/siegeState';
import { buildingFire, extinguishedSinceHit, setReplicaFires } from '../sim/combat/torches';
import { onWall, setReplicaWallPose, wallLift, wallPieceOf, wallWalkHeight } from '../sim/combat/wallMen';
import { setReplicaSmoke, smokeClouds } from '../sim/nations/smoke';
import { repairedSinceHit } from '../sim/structures';
import type { Building, Squad } from '../sim/types';
import type { World } from '../sim/World';

export function siegeRows(world: World, viewer: number, squads: Squad[], buildings: Building[]) {
  const facing = { x: 0, z: 0 };
  // Enemy rows in `buildings` are last-seen copies. Send only currently visible fires.
  // A zero suppresses the brief damage flare on doused or repaired timber.
  const fires: [number, number][] = [];
  for (const b of world.buildings) {
    if (b.state === 'razed') continue;
    const fire = buildingFire(world, b);
    if (!fire && (b.integrity >= b.maxIntegrity || !(extinguishedSinceHit(b) || repairedSinceHit(world, b)))) continue;
    if (world.vision.buildingInSight(viewer, b)) fires.push([b.id, fire]);
  }
  return {
    wallPosts: squads.flatMap(sq => {
      const lift = wallLift(sq);
      if (!lift) return [];
      return [{ id: sq.id, lift, walkY: wallWalkHeight(sq), up: onWall(sq),
        pieces: sq.soldiers.map((_, i) => wallPieceOf(sq, i)?.id ?? -1) }];
    }),
    mantlets: squads.flatMap(sq => mantletFacing(world, sq, facing) ? [{ id: sq.id, ...facing }] : []),
    ladders: squads.flatMap(sq => {
      const s = peekSiege(sq);
      if (!s || (!s.raise && !s.ladder)) return [];
      const l = s.ladder;
      return [{ id: sq.id, raise: s.raise, wall: l && l.building.id, fx: l?.fx, fz: l?.fz }];
    }),
    suppression: buildings.flatMap(b => {
      if (b.type !== 'tower' || !world.vision.buildingInSight(viewer, b)) return [];
      const value = towerSuppression(world, b);
      return value ? [[b.id, value] as [number, number]] : [];
    }),
    fires,
    smoke: smokeClouds(world).filter(c => world.vision.visible(viewer, c.x, c.z)),
  };
}

export function installSiege(world: World, rows: ReturnType<typeof siegeRows>): void {
  const posts = new Map(rows.wallPosts.map(row => [row.id, row]));
  const ladders = siegeStateOf(world).ladders;
  ladders.length = 0;
  for (const sq of world.squads) {
    const pose = posts.get(sq.id);
    setReplicaWallPose(sq, pose ? {
      ...pose, prevLift: wallLift(sq), underfoot: pose.pieces.map(id => world.getBuilding(id) ?? null),
    } : null);
    dropMantlets(world, sq);
    const s = peekSiege(sq);
    if (s) { s.ladder = null; s.raise = 0; }
  }
  for (const { id, x, z } of rows.mantlets) {
    const sq = world.getSquad(id);
    if (sq) setMantlets(world, sq, x, z);
  }
  for (const { id, raise, wall, fx, fz } of rows.ladders) {
    const squad = world.getSquad(id);
    if (!squad) continue;
    const state = siegeOf(squad);
    state.raise = raise;
    const building = wall !== null && world.getBuilding(wall);
    if (!building || fx === undefined || fz === undefined) continue;
    const owner = squad.owner;
    // Openings are visual only on a guest. The host routes soldiers over the ladder.
    const opening = { building, owner, count: 1, gateCells: new Int32Array(0), freed: new Int32Array(0) };
    state.ladder = { squad, building, owner, opening, fx, fz };
    ladders.push(state.ladder);
  }
  setReplicaSuppression(world, rows.suppression);
  setReplicaFires(world, rows.fires ?? []);
  setReplicaSmoke(world, rows.smoke);
}
