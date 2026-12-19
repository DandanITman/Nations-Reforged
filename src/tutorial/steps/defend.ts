// Tutorial 4, Defend (docs/TECH.md section 29): Fortify the city, wait for a gate, put a trap on it, then a
// scripted neutral raid marches in: ring the town bell, give Defend City and hold. The raid acts only by
// orders issued like a player's (so a save replays it): it storms the trapped gate with its ram, then
// hunts the defenders, and when it is beaten its survivors go home.

import type { Army, Building, Squad } from '../../sim/types';
import { frontOf, type Spot } from '../places';
import { aliveIn, allBeaten, bestOwn, capitalOf, centreOf, hallOf, ownArmy, percent, selectedArmy, selectedOwn, siteShare } from '../query';
import { pointMap, pointUi, type Highlight, type StepCtx, type StepDef } from '../step';
import { hallFlow, RING_HALL, RING_SPOT, RING_SQUADS, troopsRing, type TutorialScript } from './common';

/** The raid has arrived once a raider is this close to the Town Hall (m). */
export const RAID_NEAR = 110;
/** The raid is beaten when this share of its men is left (or every squad is dead or running). */
export const RAID_BEATEN = 0.3;
/** The raid's orders go out at most this often (sim seconds); one squad is ordered again after RAID_REORDER. */
const RAID_GAP = 1;
const RAID_REORDER = 8;
/** Raiders this close to the Town Hall's door go for the nearest defender (m). */
const AT_DOOR = 25;

const NONE: readonly number[] = [];
const at: Spot = { x: 0, z: 0 };
const door: Spot = { x: 0, z: 0 };

/** Sim time each raider was last ordered, per world (scripted orders only). */
const ordered = new WeakMap<object, Map<number, number>>();

const raiders = (c: StepCtx): readonly number[] => c.setup?.enemies ?? NONE;

/** A raider that can still take orders: alive, not running. */
function active(c: StepCtx, id: number): Squad | undefined {
  const sq = c.world.getSquad(id);
  return sq !== undefined && !sq.destroyed && !sq.retreating ? sq : undefined;
}

/** True once the raid has been sent (its squads left their stand-ground muster). */
function raidSent(c: StepCtx): boolean {
  for (const id of raiders(c)) {
    const sq = c.world.getSquad(id);
    if (sq !== undefined && !sq.destroyed && sq.stance !== 'standGround') return true;
  }
  return false;
}

/** The gate the raid storms: the trapped one, else the city's finished gate nearest the muster point. */
function raidGate(c: StepCtx): Building | undefined {
  const city = capitalOf(c);
  if (city === undefined) return undefined;
  for (const t of c.world.traps) {
    if (t.owner !== c.player || t.host < 0) continue;
    const b = c.world.getBuilding(t.host);
    if (b !== undefined && b.type === 'gate' && b.state === 'done' && b.city === city.id) return b;
  }
  const s = c.setup;
  let best: Building | undefined;
  let bestD = Infinity;
  for (const b of c.world.buildings) {
    if (b.type !== 'gate' || b.state !== 'done' || b.city !== city.id || b.owner !== c.player) continue;
    const d = s !== null && Number.isFinite(s.enemyX) ? (b.x - s.enemyX) ** 2 + (b.z - s.enemyZ) ** 2 : 0;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** The human's fighting squad nearest (x, z) that is out in the field, or undefined. */
function nearestDefender(c: StepCtx, x: number, z: number): Squad | undefined {
  let best: Squad | undefined;
  let bestD = Infinity;
  for (const sq of c.world.squads) {
    if (sq.owner !== c.player || sq.destroyed || sq.garrison >= 0 || sq.type.role !== 'military') continue;
    const d = (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = sq;
    }
  }
  return best;
}

/** Order the idle raiders: at the gate while it stands, else into the city, then at the defenders. */
function driveRaid(c: StepCtx): void {
  const w = c.world;
  if (w.time - c.mem.acted < RAID_GAP) return;
  c.mem.acted = w.time;
  if (!raidSent(c)) {
    const ids: number[] = [];
    for (const id of raiders(c)) if (active(c, id) !== undefined) ids.push(id);
    if (ids.length === 0) return;
    c.issue({ kind: 'setStance', squadIds: ids, stance: 'aggressive' });
  }
  const hall = hallOf(c);
  if (hall === undefined) return;
  frontOf(hall, 8, door);
  let last = ordered.get(w);
  if (last === undefined) {
    last = new Map();
    ordered.set(w, last);
  }
  const toGate: number[] = [];
  const toCity: number[] = [];
  const gate = raidGate(c);
  for (const id of raiders(c)) {
    const sq = active(c, id);
    if (sq === undefined || sq.engaged || sq.target >= 0 || sq.targetBuilding >= 0 || sq.order.kind !== 'hold') continue;
    if (w.time - (last.get(id) ?? -Infinity) < RAID_REORDER) continue;
    const nearDoor = (sq.anchor.x - door.x) ** 2 + (sq.anchor.z - door.z) ** 2 <= AT_DOOR * AT_DOOR;
    if (nearDoor) {
      const foe = nearestDefender(c, sq.anchor.x, sq.anchor.z);
      if (foe === undefined) continue;
      last.set(id, w.time);
      c.issue({ kind: 'attack', squadIds: [id], target: foe.id });
      continue;
    }
    last.set(id, w.time);
    if (gate !== undefined) toGate.push(id);
    else toCity.push(id);
  }
  if (gate !== undefined && toGate.length > 0) c.issue({ kind: 'attackBuilding', squadIds: toGate, target: gate.id });
  if (toCity.length > 0) {
    c.issue({ kind: 'move', squadIds: toCity, target: { x: door.x, z: door.z }, facing: null, frontage: null });
  }
}

/** True when a raider stands near the city or fights, or the raid is already over. */
function raidArrived(c: StepCtx): boolean {
  const hall = hallOf(c);
  if (hall === undefined || allBeaten(c, raiders(c))) return true;
  const r2 = RAID_NEAR * RAID_NEAR;
  for (const id of raiders(c)) {
    const sq = active(c, id);
    if (sq === undefined) continue;
    if (sq.engaged || (sq.anchor.x - hall.x) ** 2 + (sq.anchor.z - hall.z) ** 2 <= r2) return true;
  }
  return false;
}

/** True when the raid is down to RAID_BEATEN of its men, or every squad is dead or running. */
function raidBeaten(c: StepCtx): boolean {
  const s = c.setup;
  if (s === null || s.enemySoldiers <= 0) return true;
  return allBeaten(c, s.enemies) || aliveIn(c, s.enemies) <= s.enemySoldiers * RAID_BEATEN;
}

/** The beaten raid's survivors go back to their muster point and fight only what follows them. */
function sendHome(c: StepCtx): void {
  const s = c.setup;
  if (s === null || !Number.isFinite(s.enemyX)) return;
  const ids: number[] = [];
  let home = true;
  for (const id of s.enemies) {
    const sq = c.world.getSquad(id);
    if (sq === undefined || sq.destroyed) continue;
    ids.push(id);
    if (sq.stance !== 'defensive') home = false;
  }
  if (ids.length === 0 || home) return;
  c.issue({ kind: 'setStance', squadIds: ids, stance: 'defensive' });
  c.issue({ kind: 'move', squadIds: ids.slice(), target: { x: s.enemyX, z: s.enemyZ }, facing: null, frontage: null });
}

function raidRing(c: StepCtx, out: Highlight): void {
  if (centreOf(c, raiders(c), at)) pointMap(out, at.x, at.z, RING_SQUADS);
}

/** True when the human has a trap on one of their gates. */
function gateTrapped(c: StepCtx): boolean {
  for (const t of c.world.traps) {
    if (t.owner !== c.player || t.host < 0) continue;
    if (c.world.getBuilding(t.host)?.type === 'gate') return true;
  }
  return false;
}

/** The capital's gate furthest along, or undefined. */
function cityGate(c: StepCtx): Building | undefined {
  const city = capitalOf(c);
  return city !== undefined ? bestOwn(c, 'gate', city.id) : undefined;
}

/** True when the army guards the human's capital. */
function guardsCapital(a: Army, c: StepCtx): boolean {
  if (a.order.kind !== 'defendCity') return false;
  const city = capitalOf(c);
  return city !== undefined && a.order.city === city.id;
}

const defending = (c: StepCtx): boolean => ownArmy(c, guardsCapital) !== undefined;

const STEPS: readonly StepDef[] = [
  {
    title: 'Raiders are coming',
    text: 'Scouts say raiders will march on your city soon. You have time to get ready: walls, a trap and your soldiers. Press Next to start.',
    next: true,
  },
  {
    title: 'Fortify',
    text: 'Click your Town Hall. Click Fortify (the wall icon) and choose a wall ring. Hover a ring to see it on the map. Your citizens build it.',
    event: (c, e) => e.kind === 'fortifyPlaced' && e.owner === c.player,
    done: (c) => (capitalOf(c)?.fortLayout ?? null) !== null,
    highlight: (c, out) => {
      if (c.selection.ui.defenseMenu === 'fortify') pointUi(out, '.rw-fortbtn[data-layout]');
      else hallFlow(c, out, '.rw-defbtn', 'Fortify');
    },
  },
  {
    title: 'A gate',
    text: 'Wait for a gate to be finished. Towers start unarmed. To give them bows, select the Town Hall, open Fortify and choose Upgrade walls.',
    done: (c) => cityGate(c)?.state === 'done',
    note: (c) => {
      const g = cityGate(c);
      return g !== undefined && g.state === 'site' ? `Gate: ${percent(siteShare(g))} built` : null;
    },
    highlight: (c, out) => {
      const g = cityGate(c);
      if (g !== undefined) pointMap(out, g.x, g.z, RING_SPOT);
    },
  },
  {
    title: 'A gate trap',
    text: 'Click your Town Hall and click Traps (the spikes). Pick Hot Oil or Murder Holes, then click your gate. A trap is hidden from enemies until it fires.',
    done: gateTrapped,
    highlight: (c, out) => {
      const ui = c.selection.ui;
      const g = cityGate(c);
      if (ui.placingTrap !== null) {
        if (g !== undefined) pointMap(out, g.x, g.z, RING_SPOT);
      } else if (ui.defenseMenu === 'traps') pointUi(out, '.rw-trapbtn', 'Hot Oil');
      else hallFlow(c, out, '.rw-defbtn', 'Traps');
    },
  },
  {
    title: 'Here they come',
    text: 'Raiders march on your city from the ring. They bring a ram for your gate. Get your soldiers ready behind the walls.',
    enter: driveRaid,
    tick: driveRaid,
    done: raidArrived,
    highlight: raidRing,
  },
  {
    title: 'Ring the town bell',
    text: 'Click your Town Hall and click Ring Bell. Your citizens run inside, where they are safe, and the Town Hall shoots more arrows.',
    tick: driveRaid,
    done: (c) => capitalOf(c)?.bell === true,
    highlight: (c, out) => hallFlow(c, out, '.rw-bellbtn'),
  },
  {
    title: 'Defend City',
    text: 'Select your soldiers and click Make Army. Open Armies at the bottom left if needed. Click Defend City (the shield on a wall), then click your city. The army guards the gates and the square.',
    tick: driveRaid,
    done: defending,
    highlight: (c, out) => {
      const tool = c.selection.ui.tool;
      const hall = hallOf(c);
      if (tool !== null && tool.kind === 'army' && tool.order === 'defendCity') {
        if (hall !== undefined) pointMap(out, hall.x, hall.z, RING_HALL);
      } else if (selectedArmy(c) !== undefined) {
        if (c.selection.ui.armyRoster) pointUi(out, '.rw-obtn', 'Defend City');
        else pointUi(out, '.rw-roster-btn');
      } else if (selectedOwn(c, 'military')) pointUi(out, '.rw-armies-btn', 'Make Army');
      else troopsRing(c, out);
    },
  },
  {
    title: 'Hold the city',
    text: 'Hold until the raiders are beaten. The Town Hall and any armed towers shoot at them. If they reach the gate, the trap fires.',
    tick: driveRaid,
    done: raidBeaten,
    exit: sendHome,
    note: (c) => {
      const s = c.setup;
      if (s === null || s.enemySoldiers <= 0) return null;
      return `Raiders left: ${aliveIn(c, s.enemies)} of ${s.enemySoldiers}`;
    },
    highlight: raidRing,
  },
];

export const DEFEND: TutorialScript = {
  steps: STEPS,
  finish: 'Your city held. Click Ring Bell again to send your citizens back to work. That was the last lesson. Good luck in your first skirmish!',
};
