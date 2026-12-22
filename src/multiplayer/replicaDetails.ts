// The sim keeps some HUD / rendering data outside World in module-local state. Export just
// the view used by this seat, never a copy of the simulation's caches or AI internals.
import { armiesOf } from '../sim/armies/state';
import { campList, campState } from '../sim/camps/state';
import { capOf, captureOf } from '../sim/capture/state';
import { allied } from '../sim/cities/sides';
import { computeFx } from '../sim/economy/fx';
import { econOf } from '../sim/economy/state';
import { fellTree, peekTrees, plantTrees, TREE_LOG, TREE_STANDING, TREE_STUMP, treesOf } from '../sim/economy/trees';
import { moatLevel, setReplicaMoats } from '../sim/forts/ditch';
import { greatWallOf, setReplicaWall } from '../sim/forts/greatWall';
import { upgradeList, upgradesOf } from '../sim/forts/upgradeState';
import { generalTimers } from '../sim/generals';
import { kennels, setReplicaKennels } from '../sim/guards';
import { heroTimers } from '../sim/heroes';
import { SHALLOW_MAX } from '../sim/map/constants';
import { TerrainKind } from '../sim/map/types';
import { objOf } from '../sim/objectives/state';
import { stateOf as signatures } from '../sim/signature/state';
import type { City } from '../sim/types';
import type { World } from '../sim/World';

type TreeUpdate = [index: number, stage: number, at: number, due: number];
export interface DiscoveredTree { index: number; pending?: TreeUpdate }

export function detailRows(world: World, viewer: number, cities: City[], planted: Map<number, DiscoveredTree>) {
  const friendly = (owner: number) => allied(world, viewer, owner);
  const ownSquad = ([id]: [number, unknown]) => world.getSquad(id)?.owner === viewer;
  const econ = econOf(world);
  const { bonus, rare } = econ.players[viewer];
  const heroes = heroTimers(world);
  const wall = greatWallOf(world, viewer);
  const hall = captureOf(world).cities;
  const trees = peekTrees(world);
  const visible = (p: { x: number; z: number }) => world.vision.visible(viewer, p.x, p.z);
  // Map trees have shared indices. Give plantings dense indices in discovery order:
  // a scout can see grove B before A, and hidden groves must leave no holes on the wire.
  const updates: TreeUpdate[] = [];
  if (trees) {
    const first = trees.plantedFrom ?? trees.n;
    for (const i of trees.pending) {
      if (i < first && visible(world.map.trees[i])) updates.push([i, trees.stage[i], trees.at[i], trees.due[i]]);
    }
    for (let i = first; i < trees.n; i++) {
      const t = world.map.trees[i];
      if (!visible(t) && !(t.planter !== undefined && friendly(t.planter))) continue;
      const index = planted.get(i)?.index ?? first + planted.size;
      planted.set(i, { index, pending: trees.stage[i] === TREE_STANDING ? undefined : [index, trees.stage[i], trees.at[i], trees.due[i]] });
    }
    // Preserve the last observed stage behind fog, including stumps and their open cells.
    for (const { pending } of planted.values()) if (pending) updates.push(pending);
  }
  return {
    bonuses: [{ bonus, rare, signature: signatures(world).players[viewer] }],
    groups: armiesOf(world).groups.filter(a => a.owner === viewer),
    roads: econ.roads.filter(r => friendly(r.owner)),
    heroes: Array.from(heroes.ready).filter(ownSquad),
    fallen: Array.from(heroes.fell).filter(([key]) => key.startsWith(viewer + ':')),
    generals: Array.from(generalTimers(world)).filter(ownSquad).map(([id, times]) => [id, Array.from(times)] as const),
    kennels: kennels(world).filter(k => friendly(k.owner) || visible(k)),
    camps: campList(world).filter(c => friendly(c.owner) || visible(c)).map(({ b, ...c }) => ({ ...c, building: b.id })),
    upgrades: upgradeList(world).filter(u => friendly(u.owner) || visible(u.b)).map(({ b, ...u }) => ({ ...u, building: b.id })),
    moats: cities.filter(c => friendly(c.owner) || visible(c))
      .map(c => [c.id, moatLevel(world, c.id)] as [number, number]).filter(([, level]) => level > 0),
    halls: cities.flatMap(c => {
      if (!friendly(c.owner) && !visible(c)) return [];
      const h = hall.get(c.id);
      if (!h || !Number.isFinite(h.hallAt)) return [];
      const { id, hallAt, hallOwner, hallHitBy, hallBy, hallLeft, hallAway, hallPaused, hallTotal, bellUntil, bellClock } = h;
      return [{ id, hallAt, hallOwner, hallHitBy, hallBy, hallLeft, hallAway, hallPaused, hallTotal, bellUntil, bellClock }];
    }),
    walls: wall ? [{
      ...wall, pieces: wall.pieces.map(b => b.id), current: wall.current.map(b => b.id),
      sections: wall.sections.map(s => ({ cost: s.cost, pieces: s.pieces.map(({ seal, ...p }) => p) })),
    }] : [],
    plantings: Array.from(planted.keys(), i => world.map.trees[i]),
    trees: updates,
    bare: trees ? [...trees.bare].filter(id => world.getBuilding(id)?.owner === viewer) : [],
  };
}

export function installDetails(world: World, viewer: number, rows: ReturnType<typeof detailRows>): void {
  const econ = econOf(world);
  const { bonus, rare, signature } = rows.bonuses[0];
  Object.assign(econ.players[viewer], { fx: computeFx(world.player(viewer)), bonus, rare });
  econ.steps = world.tick;
  // The rare-site view rebuilds its holder table from the visible merchants' jobs.
  econ.rareHolder = new Int32Array(0);
  econ.roads = rows.roads;
  signatures(world).players[viewer] = { ...signature, until: signature.until ?? -Infinity, castAt: signature.castAt ?? -Infinity };
  armiesOf(world).groups = rows.groups;
  const heroes = heroTimers(world);
  heroes.ready = new Map(rows.heroes);
  heroes.fell = new Map(rows.fallen);
  const generals = generalTimers(world);
  generals.clear();
  for (const [id, times] of rows.generals) generals.set(id, Float64Array.from(times, t => t ?? -Infinity));
  setReplicaKennels(world, rows.kennels);
  const camps = campState(world);
  const byBuilding = new Map(camps.list.map(c => [c.b.id, c]));
  camps.list = rows.camps.flatMap(({ building, ...rec }) => {
    const b = world.getBuilding(building);
    return b ? [Object.assign(byBuilding.get(building) ?? {}, rec, { b, razedAt: rec.razedAt ?? NaN })] : [];
  });
  const upgrades = upgradesOf(world);
  upgrades.list.length = 0;
  upgrades.byId.clear();
  for (const { building, ...rec } of rows.upgrades) {
    const b = world.getBuilding(building);
    if (!b) continue;
    const u = { ...rec, b };
    upgrades.list.push(u);
    upgrades.byId.set(b.id, u);
  }
  setReplicaMoats(world, rows.moats);
  const capture = captureOf(world);
  capture.cities.clear();
  for (const rec of rows.halls) {
    const c = world.getCity(rec.id);
    if (c) Object.assign(capOf(world, capture, c), rec, { hallLeft: rec.hallLeft ?? NaN });
  }
  const wall = rows.walls[0];
  const building = (id: number) => world.getBuilding(id) ?? [];
  setReplicaWall(world, viewer, wall ? {
    ...wall, pieces: wall.pieces.flatMap(building), current: wall.current.flatMap(building),
    sections: wall.sections.map(s => ({ cost: s.cost, pieces: s.pieces.map(p => ({ ...p, seal: new Int32Array(0) })) })),
  } : null);
  // Deltas are relative to a full frame, so the same suffix can arrive repeatedly.
  // Install new trunks in one batch before applying their current growth stages.
  const first = peekTrees(world)?.plantedFrom ?? world.map.trees.length;
  const known = world.map.trees.length - first;
  if (rows.plantings.length > known) plantTrees(world, rows.plantings.slice(known), 0);
  installTrees(world, rows.trees);
  if (rows.bare.length || peekTrees(world)?.bare.size) treesOf(world).bare = new Set(rows.bare);
  const { flood, waterLevel, heights, kinds } = world.map;
  if (flood && !objOf(world).flooded && world.objectives.some(o => o.kind === 'dam' && o.used)) {
    objOf(world).flooded = true;
    for (const i of flood.vertices) {
      heights[i] = Math.min(heights[i], waterLevel - flood.depth);
      kinds[i] = flood.depth > SHALLOW_MAX ? TerrainKind.Deep : TerrainKind.Shallow;
    }
  }
}

function installTrees(world: World, rows: ReturnType<typeof detailRows>['trees']): void {
  if (!rows.length && !peekTrees(world)?.pending.length) return;
  const ts = treesOf(world);
  const current = new Set(rows.map(([i]) => i));
  function change(i: number, stage: number): void {
    if (ts.stage[i] === stage) return;
    if (stage === TREE_STUMP) {
      ts.stage[i] = TREE_STANDING;
      fellTree(world, ts, i);
      return;
    }
    if (ts.opened[i]) {
      const tree = world.map.trees[i], nav = world.map.nav;
      nav.setTerrainSpeed(nav.index(nav.cellX(tree.x), nav.cellZ(tree.z)), 0);
      ts.opened[i] = 0;
    }
    ts.stage[i] = stage;
    ts.log[ts.version++ % TREE_LOG] = i;
  }
  for (const i of ts.pending) if (!current.has(i)) change(i, TREE_STANDING);
  for (const [i, stage, at, due] of rows) {
    change(i, stage);
    ts.at[i] = at;
    ts.due[i] = due;
  }
  ts.pending = [...current];
}
