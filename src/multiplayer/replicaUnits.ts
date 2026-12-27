// A host sends visible squads, never other players' waypoints, job or shift queues.
// Split the rarely changing data from motion so it need not travel on every update.
import { getUnitType } from '../data/units';
import { abilitiesOfSquad } from '../sim/abilities/state';
import { shieldStripUntil, stripShield } from '../sim/abilities/hooks';
import { allied } from '../sim/cities/sides';
import { civOf, econOf } from '../sim/economy/state';
import { heroBuffOf, standsHigh } from '../sim/heroes/buffs';
import type { Soldier, Squad } from '../sim/types';
import type { World } from '../sim/World';

// Centimetres and milliradians are enough for rendering. Gameplay uses the host's exact values.
function packMan(s: Soldier) {
  return [
    s.id, s.slot, s.alive, Math.round(s.pos.x * 100), Math.round(s.pos.z * 100), Math.round(s.facing * 1000),
    Math.round(s.speed * 100), s.gait, Math.round(s.stride * 100), s.action, s.actionStart, s.actionDur,
    s.foe, Math.round(s.reload * 100), Math.round(s.fatigue * 1000), s.diedAt,
  ] as const;
}

function unpackMan(world: World, row: ReturnType<typeof packMan>): Soldier {
  const [id, slot, alive, x, z, angle, speed, gait, stride, action, actionStart, actionDur, foe, reload, fatigue, diedAt] = row;
  const prev = world.soldier(id);
  const pos = { x: x / 100, z: z / 100 };
  const facing = angle / 1000;
  const soldier: Soldier = {
    id, slot, alive, pos, facing, prevPos: prev?.pos ?? pos, prevFacing: prev?.facing ?? facing,
    speed: speed / 100, gait, stride: stride / 100, wounds: 0, action, actionStart, actionDur, foe,
    reload: reload / 100, fatigue: fatigue / 1000, diedAt,
  };
  return prev ? Object.assign(prev, soldier) : soldier;
}

export function packSquad(world: World, viewer: number, sq: Squad) {
  const { soldiers, anchor, prevAnchor, facing, gun, type, ...data } = sq;
  const friendly = allied(world, viewer, sq.owner);
  const econ = econOf(world);
  const civ = friendly && sq.job ? econ.civ.get(sq) : undefined;
  if (!friendly) {
    delete data.levyPop;
    data.order = { kind: 'hold' };
    data.path = [];
    data.queue = [];
    data.job = null;
    data.jobQueue = [];
    data.manualAt = -Infinity;
    if (data.haul) data.haul = { ...data.haul, tree: -1, skip: -1, post: -1, farm: -1, wood: null, piles: [] };
    data.autoScout = false;
  }
  const { walkSpeed, runSpeed, chargeSpeed, skill, squadSize } = type;
  return {
    data, type: type.id,
    boosts: type === getUnitType(type.id) ? undefined : { walkSpeed, runSpeed, chargeSpeed, skill, squadSize },
    stripped: type.shield === 'none' ? undefined : soldiers.map(s => shieldStripUntil(sq, s)),
    work: civ && { phase: civ.phase, building: civ.building, rare: civ.rare, tree: civ.tree, deposit: civ.deposit },
    healing: friendly ? econ.cityHeal.get(sq) : undefined,
    // Pachacuti's cry: the guest's Rolling Stones button asks for no slope.
    high: friendly && standsHigh(sq, world.time) ? heroBuffOf(sq).highUntil : undefined,
    slots: friendly ? abilitiesOfSquad(world, sq).slots.map(({ on, live, since, until, readyAt, auto }) =>
      ({ on, live, since, until, readyAt, auto })) : undefined,
  };
}

export function packMotion({ id, anchor, facing, gun, soldiers }: Squad) {
  return { id, anchor, facing, gun, men: soldiers.map(packMan) };
}

export function applySquad(world: World, row: ReturnType<typeof packSquad>, motion: ReturnType<typeof packMotion>): Squad {
  const { data, type, boosts, work, healing, high, slots } = row;
  const { id, anchor, facing, gun, men } = motion;
  if (data.id !== id) throw new Error('Mismatched squad rows');
  const old = world.getSquad(id);
  const def = getUnitType(type);
  const squad: Squad = {
    ...data, type: boosts ? { ...def, ...boosts } : def, manualAt: data.manualAt ?? -Infinity,
    anchor, prevAnchor: old?.anchor ?? anchor, facing, soldiers: men.map(s => unpackMan(world, s)),
    gun: gun === null ? null : { ...gun, prevPos: old?.gun?.pos ?? gun.pos, prevFacing: old?.gun?.facing ?? gun.facing },
  };
  // The ability panel and renderer retain squad references across frames.
  const sq = old ? Object.assign(old, squad) : squad;
  row.stripped?.forEach((until, i) => {
    if (until > world.time && sq.soldiers[i]) stripShield(sq, sq.soldiers[i], until);
  });
  if (data.migrationCity === undefined) delete sq.migrationCity;
  const econ = econOf(world);
  if (work) Object.assign(civOf(econ, sq), work);
  else econ.civ.delete(sq);
  if (healing) econ.cityHeal.set(sq, healing);
  else econ.cityHeal.delete(sq);
  if (high) heroBuffOf(sq).highUntil = high;
  if (slots?.length) {
    const targets = abilitiesOfSquad(world, sq).slots;
    slots.forEach((s, i) => {
      if (targets[i]) Object.assign(targets[i], s, {
        since: s.since ?? -Infinity, until: s.until ?? (s.on ? Infinity : -Infinity), readyAt: s.readyAt ?? -Infinity,
      });
    });
  }
  return sq;
}
