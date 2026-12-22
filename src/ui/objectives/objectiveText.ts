// Text and rule helpers for the objectives UI (docs/TECH.md section 26.6): holder names, the hold bar, what
// an objective gives its holder, quest, offer and explore lines, the age tables of the signal tower and the
// landmark, relic states, and the countdown and event banner texts. Plain functions, no DOM.

import { ageDef, LAST_AGE } from '../../data/ages';
import { RAIDERS } from '../../data/events';
import {
  THIEF_CAMPS,
  type ThiefKind,
  BRIBE_COST,
  DAM,
  GOLD,
  LANDMARK,
  MERCENARY,
  OBJECTIVES,
  QUEST,
  SIGNAL_SIGHT,
  type LandmarkBonus,
} from '../../data/objectives';
import { RELICS, type RelicDef } from '../../data/relics';
import { RESOURCES, type Cost, type Resource } from '../../data/resources';
import { UNIT_TYPES } from '../../data/units';
import { getWonder } from '../../data/wonders';
import { regionAt } from '../../sim/cities';
import { allied } from '../../sim/cities/sides';
import { atPeace } from '../../sim/peace';
import type { MapEvent, Objective, Relic, Squad, VictoryCountdown } from '../../sim/types';
import type { World } from '../../sim/World';
import { shortfallText } from '../econText';

/** A ground relic this close to a relic site (m) is that site's relic. */
export const RELIC_SITE_PAD = 8;

const relicById = new Map<string, RelicDef>(RELICS.map((r) => [r.id, r]));
const unitNameById = new Map<string, string>(UNIT_TYPES.map((u) => [u.id, u.name]));

/** RelicDef by id, or undefined. */
export const relicDef = (id: string): RelicDef | undefined => relicById.get(id);

/** A unit type's name, or the id itself when unknown ('' stays ''). */
export const unitName = (id: string): string => unitNameById.get(id) ?? id;

/** Seconds as a clock: "9:32", "0:05" ("0:00" for a time that is not finite). */
export function clockText(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds - 1e-6)) : 0;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/** Age clamped to the ages this game has (1 to LAST_AGE). */
export const clampAge = (age: number): number => Math.max(1, Math.min(LAST_AGE, Math.floor(age) || 1));

/** A player's age (1 for an unknown id). */
export function ageOf(world: World, player: number): number {
  const ps = player >= 0 ? world.playerStates[player] : undefined;
  return clampAge(ps ? ps.age : 1);
}

/** True when `player` is the neutral side (city-states, neutral forts, raiders). */
export function isNeutralSide(world: World, player: number): boolean {
  if (player < 0) return false;
  const p = world.players[player];
  if (p !== undefined && p.id === player) return p.neutral === true;
  for (const q of world.players) if (q.id === player) return q.neutral === true;
  return false;
}

/** A real player holds it (not nobody, not the neutral side). */
export const heldByPlayer = (world: World, owner: number): boolean => owner >= 0 && !isNeutralSide(world, owner);

function nameOf(world: World, player: number): string {
  const p = world.players[player];
  if (p !== undefined && p.id === player) return p.name;
  for (const q of world.players) if (q.id === player) return q.name;
  return 'Unknown';
}

/** "Nobody", "Neutral", "You", "Red (ally)" or "Red". */
export function holderName(world: World, owner: number, viewer: number): string {
  if (owner < 0) return 'Nobody';
  if (isNeutralSide(world, owner)) return 'Neutral';
  if (owner === viewer) return 'You';
  const name = nameOf(world, owner);
  return viewer >= 0 && allied(world, owner, viewer) ? `${name} (ally)` : name;
}

/** "your", "Red's": whose land or mine a banner talks about. */
function possessive(world: World, player: number, viewer: number): string {
  return player === viewer ? 'your' : `${nameOf(world, player)}'s`;
}

// ---- Hold bar ----

/**
 * The player filling the objective's hold bar, or -1 when it is not contested. City-states use their
 * city's capture bar (they are captured like cities).
 */
export function holdCapturer(world: World, o: Objective): number {
  if (o.city >= 0) {
    const c = world.getCity(o.city);
    if (c && c.capture > 0 && c.capturer >= 0) return c.capturer;
  }
  return o.capture > 0 && o.capturer >= 0 ? o.capturer : -1;
}

/** Hold bar 0 to 1 (0 when not contested). */
export function holdBar(world: World, o: Objective): number {
  if (o.city >= 0) {
    const c = world.getCity(o.city);
    if (c && c.capture > 0 && c.capturer >= 0) return Math.min(1, c.capture);
  }
  return o.capture > 0 && o.capturer >= 0 ? Math.min(1, o.capture) : 0;
}

/** "45%, You" while contested, else ''. */
export function holdLine(world: World, o: Objective, viewer: number): string {
  const who = holdCapturer(world, o);
  if (who < 0) return '';
  return `${Math.floor(holdBar(world, o) * 100)}%, ${holderName(world, who, viewer)}`;
}

/**
 * True when `viewer` may see who fills the hold bar (fog of war, TECH 24.5): its side holds the objective
 * or fills the bar, or the spot is in its sight now. A negative viewer sees everything.
 */
export function contestSeen(world: World, o: Objective, who: number, viewer: number): boolean {
  if (viewer < 0 || who < 0) return true;
  if (allied(world, who, viewer) || (o.owner >= 0 && allied(world, o.owner, viewer))) return true;
  return world.vision.visible(viewer, o.x, o.z);
}

/** How it is taken: "Hold its square alone for 20 s", or '' for objectives that are not held. */
export function holdRule(o: Objective): string {
  const def = OBJECTIVES[o.kind];
  if (o.kind === 'cityState') return 'Siege it and hold its square, bribe it, or win its quest';
  if (o.kind === 'goldMine') return 'Build a mine on it to hold it';
  if (def.holdRadius <= 0) return '';
  return `Hold its square alone for ${def.holdTime} s`;
}

// ---- What it gives ----

/** One line per landmark bonus (GDD 12.2). */
export function landmarkBonusText(bonus: LandmarkBonus, sight: number): string {
  switch (bonus) {
    case 'vision':
      return sight > 0 ? `Big vision, ${Math.round(sight)} m` : 'Big vision';
    case 'restAura':
      return `Rest aura within ${OBJECTIVES.landmark.effectRadius} m`;
    case 'defenders':
      return '2 free defender squads, once per age';
    case 'battery':
      return 'A free cannon battery, once per age';
    case 'research':
      return 'Faster research';
  }
}

/** The landmark's form and bonus at an age: "Castle: 2 free defender squads, once per age". */
export function landmarkLine(age: number, sight = 0): string {
  const l = LANDMARK[clampAge(age)]!;
  return `${l.name}: ${landmarkBonusText(l.bonus, sight)}`;
}

/** Signal tower vision at an age (m). */
export const signalSight = (age: number): number => SIGNAL_SIGHT[clampAge(age)] ?? 0;

/** The age the objective's bonus follows: its holder's, or the viewer's while nobody holds it. */
export function bonusAge(world: World, o: Objective, viewer: number): number {
  return ageOf(world, heldByPlayer(world, o.owner) ? o.owner : viewer);
}

/** The ground relic at a relic site, or null when it was taken. */
export function relicAtSite(world: World, o: Objective): Relic | null {
  let best: Relic | null = null;
  let bestD = RELIC_SITE_PAD * RELIC_SITE_PAD;
  for (const r of world.relics) {
    if (r.carrier >= 0 || r.temple >= 0) continue;
    const dx = r.x - o.x;
    const dz = r.z - o.z;
    const d = dx * dx + dz * dz;
    if (d <= bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** True when the dam (or its building) is gone. */
export function damBroken(world: World, o: Objective): boolean {
  if (o.used) return true;
  const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
  return b !== undefined && b.state === 'razed';
}

/** What the objective gives its holder now, one short line each (empty when nothing). */
export function givesLines(world: World, o: Objective, viewer: number): string[] {
  const def = OBJECTIVES[o.kind];
  const age = bonusAge(world, o, viewer);
  switch (o.kind) {
    case 'cityState':
      return ['Gain land, population and output.'];
    case 'neutralFort':
      return ['It shoots at enemies near it', `Vision and supply within ${def.effectRadius} m`];
    case 'signalTower': {
      const sight = heldByPlayer(world, o.owner) && o.sight > 0 ? o.sight : signalSight(age);
      return [`Vision ${Math.round(sight)} m around it`];
    }
    case 'landmark':
      return [landmarkLine(age, heldByPlayer(world, o.owner) ? o.sight : 0)];
    case 'ruins':
      return o.used
        ? ['Explored: nothing is left']
        : ['A one-time reward: resources, a free squad, a map reveal or a free tech'];
    case 'goldMine':
      return [
        `A mine on it gathers wealth at ${GOLD.wealthMul}x`,
        `Gold rush now and then: ${GOLD.rushPayout} wealth over ${GOLD.rushDuration} s`,
      ];
    case 'dam':
      return damBroken(world, o)
        ? ['Destroyed: the valley below is flooded']
        : ['Destroy it to flood the valley', 'Paths change and farms there are lost'];
    case 'mercenaryCamp':
      return [`A squad of your age's best shock or cavalry unit`, `Once every ${Math.round(MERCENARY.cooldown / 60)} min per camp`];
    case 'thievesCamp':
      return heldByPlayer(world, o.owner)
        ? ['The thieves are beaten', 'The winner picks one prize']
        : [`${THIEF_CAMPS[o.unit as ThiefKind].men} thieves guard a stolen cart`, 'Send a spear squad with some archers', 'The winner picks one prize'];
    case 'supplyDepot':
      return [`Squads within ${def.effectRadius} m are supplied and heal`];
    case 'sacredGrove':
      return [`Its holder's squads within ${def.effectRadius} m rest fast`];
    case 'relicSite': {
      const r = relicAtSite(world, o);
      const d = r ? relicDef(r.type) : undefined;
      return d ? [`${d.name}: ${d.help}`] : ['Its relic was taken'];
    }
  }
}

/** One row of an age table: the age's short name ("Medieval") and what the objective gives in it. */
export interface AgeRow {
  age: number;
  name: string;
  value: string;
}

/** Signal tower sight or landmark form and bonus per age, from the Ancient to the match's last age. */
export function ageRows(kind: 'signalTower' | 'landmark', lastAge: number): AgeRow[] {
  const rows: AgeRow[] = [];
  const last = clampAge(lastAge);
  for (let a = 1; a <= last; a++) {
    const value = kind === 'signalTower' ? `${signalSight(a)} m` : landmarkLine(a);
    rows.push({ age: a, name: ageDef(a).name.replace(/ Age$/, ''), value });
  }
  return rows;
}

// ---- City-state quests, offers and ruins ----

/** A quest raid hits a city-state this close to it (m): the raid's place is the city-state. */
export const QUEST_RAID_REACH = 60;

/** The raid of a city-state's quest (announced or under way), or null. */
export function questRaid(world: World, o: Objective): MapEvent | null {
  const events = world.mapEvents;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.kind !== 'raiders' || e.state === 'over' || !isNeutralSide(world, e.target)) continue;
    if (e.raid) {
      if (e.raid.city === o.city) return e;
      continue;
    }
    const dx = e.x - o.x;
    const dz = e.z - o.z;
    if (dx * dx + dz * dz <= QUEST_RAID_REACH * QUEST_RAID_REACH) return e;
  }
  return null;
}

/** A neutral city-state's quest state. */
export function questText(world: World, o: Objective, viewer: number): string {
  if (world.rules.raiders === false) return 'Neutral raiders are disabled';
  if (atPeace(world)) return 'Raid quests begin after peace ends';
  if (o.questBy >= 0) {
    const who = o.questBy === viewer ? 'You hold' : `${holderName(world, o.questBy, viewer)} holds`;
    return `${who} its square: ${clockText(o.questLeft)} left`;
  }
  const raid = questRaid(world, o);
  if (raid !== null) {
    const who = raidWarning(world, raid, viewer)?.title ?? 'Raiders';
    return raid.state === 'announced'
      ? `${who} march on it in ${clockText(raid.startAt - world.time)}`
      : `${who} attack it now. Hold its square`;
  }
  if (o.timer > 0) return `No raid now. Next quest in ${clockText(o.timer)}`;
  return 'Raiders may march on it at any time';
}

/** How the quest is won. */
export const QUEST_RULE = `Hold its square until the raid ends (${Math.round(QUEST.defendTime / 60)} min) to win it over`;

/** The objective card's one button. */
export type ActionKind = 'bribe' | 'hire' | 'explore' | 'none';

/** The button an objective offers: Bribe for a city-state no player holds, Hire at a camp, Explore unexplored ruins. */
export function actionKindOf(world: World, o: Objective): ActionKind {
  if (o.kind === 'cityState') return heldByPlayer(world, o.owner) ? 'none' : 'bribe';
  if (o.kind === 'mercenaryCamp') return 'hire';
  if (o.kind === 'ruins') return o.used ? 'none' : 'explore';
  return 'none';
}

/**
 * Why an offer button (bribe, hire) is greyed ('' when usable). `missing`: the reason when there is no
 * offer. `stock`: the player's resources, so a price it cannot pay greys the button too.
 */
export function offerReason(
  offer: { cost: Cost; problem: string | null } | null,
  missing: string,
  stock?: Readonly<Record<Resource, number>>,
): string {
  if (offer === null) return missing;
  if (offer.problem !== null && offer.problem !== '') return offer.problem;
  return stock ? shortfallText(offer.cost, stock) : '';
}

/** A short key of a price, to see when a shown price changed. */
export function costKey(cost: Cost): string {
  let k = '';
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    if (n > 0) k += `${r}${Math.round(n)};`;
  }
  return k;
}

/** The price an offer button shows: the sim's, or `fallback` when there is no offer. */
export function offerCost(offer: { cost: Cost; problem: string | null } | null, fallback: Cost): Cost {
  return offer ? offer.cost : fallback;
}

/** The bribe price list by age (for a button without a sim offer). */
export const bribeCostFor = (age: number): Cost => BRIBE_COST[clampAge(age)] ?? {};

/** "Ready" or "Ready in 1:20" for a mercenary camp. */
export function cooldownText(o: Objective): string {
  return o.timer > 0 ? `Ready in ${clockText(o.timer)}` : 'Ready';
}

/** A living own scout squad. */
function isScout(sq: Squad, player: number): boolean {
  if (sq.owner !== player || sq.destroyed || sq.type.role !== 'scout') return false;
  for (const s of sq.soldiers) if (s.alive) return true;
  return false;
}

/** True when the squad has nothing to do (not moving, holding, no job). */
const isIdle = (sq: Squad): boolean => !sq.autoScout && !sq.moving && sq.order.kind === 'hold' && sq.job === null;

/**
 * The scouts an Explore button sends: the selected own scouts, else the nearest idle own scout to (x, z),
 * else the nearest own scout. Empty when the player has none.
 */
export function scoutsFor(world: World, player: number, selected: Iterable<number>, x: number, z: number): number[] {
  const out: number[] = [];
  for (const id of selected) {
    const sq = world.getSquad(id);
    if (sq && isScout(sq, player)) out.push(id);
  }
  if (out.length > 0) return out;
  let best: Squad | null = null;
  let bestD = Infinity;
  let bestIdle = false;
  for (const sq of world.squads) {
    if (!isScout(sq, player)) continue;
    const idle = isIdle(sq);
    const d = (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2;
    if ((idle && !bestIdle) || (idle === bestIdle && d < bestD)) {
      best = sq;
      bestD = d;
      bestIdle = idle;
    }
  }
  if (best) out.push(best.id);
  return out;
}

/** True when the player has a living scout. */
export function hasScout(world: World, player: number): boolean {
  for (const sq of world.squads) if (isScout(sq, player)) return true;
  return false;
}

/** Why the Explore button is greyed ('' when usable). */
export function exploreReason(world: World, o: Objective, player: number): string {
  if (o.used) return 'Already explored';
  if (!hasScout(world, player)) return 'You have no scout. Train one at a Town Hall';
  return '';
}

// ---- Relics ----

export type RelicState = 'ground' | 'carried' | 'housed';

export function relicState(r: Relic): RelicState {
  if (r.temple >= 0) return 'housed';
  if (r.carrier >= 0) return 'carried';
  return 'ground';
}

/** "Sun Disk: in Red's temple", "Sun Disk: carried by your priest", "Sun Disk: on the ground". */
export function relicStatusText(world: World, r: Relic, viewer: number): string {
  const name = relicDef(r.type)?.name ?? 'Relic';
  const state = relicState(r);
  if (state === 'ground' || r.owner < 0) return `${name}: on the ground`;
  const who = possessive(world, r.owner, viewer);
  return state === 'housed' ? `${name}: in ${who} temple` : `${name}: carried by ${who} priest`;
}

/** Strip tooltip: status and the bonus it gives while housed. */
export function relicTip(world: World, r: Relic, viewer: number): string {
  const d = relicDef(r.type);
  return d ? `${relicStatusText(world, r, viewer)}\n${d.help}` : relicStatusText(world, r, viewer);
}

// ---- Banners ----

export type BannerTone = 'good' | 'bad' | 'warn' | 'calm';

/** A top-centre banner: title, the changing line, a short hint, and where a click jumps (NaN for nowhere). */
export interface BannerView {
  tone: BannerTone;
  title: string;
  text: string;
  hint: string;
  x: number;
  z: number;
}

/** The region name at a point, or '' on maps without regions. */
export function placeName(world: World, x: number, z: number): string {
  const id = regionAt(world.map, x, z);
  if (id < 0) return '';
  for (const r of world.map.regions) if (r.id === id) return r.name;
  return '';
}

/** The relic or wonder victory countdown as everyone sees it (GDD 13.2). */
export function countdownBanner(world: World, c: VictoryCountdown, viewer: number): BannerView {
  const left = clockText(c.endsAt - world.time);
  const mine = c.player === viewer;
  const friend = mine || (viewer >= 0 && allied(world, c.player, viewer));
  const name = nameOf(world, c.player);
  const wins = mine ? 'you win' : friend ? 'your team wins' : 'they win';
  if (c.kind === 'relic') {
    return {
      tone: friend ? 'good' : 'bad',
      title: 'Relic victory',
      text: `${mine ? 'You hold' : `${name} holds`} every relic: ${wins} in ${left}`,
      hint: friend ? 'Keep every relic in its temple until then.' : "Take back one relic to stop it: steal it with a priest or capture its temple's city.",
      x: NaN,
      z: NaN,
    };
  }
  const b = c.building >= 0 ? world.getBuilding(c.building) : undefined;
  const wonder = (b && b.variant !== null ? getWonder(b.variant)?.name : undefined) ?? 'Great Wonder';
  return {
    tone: friend ? 'good' : 'bad',
    title: 'Wonder victory',
    text: `${mine ? 'Your' : `${name}'s`} ${wonder} stands: ${wins} in ${left}`,
    hint: friend ? 'Keep it standing and its city in your hands.' : 'Capture its city or raze the wonder to stop it.',
    x: b ? b.x : NaN,
    z: b ? b.z : NaN,
  };
}

const BEARINGS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** Fixed, public warning for the defender or a discovered city-state. Never consult unseen squad positions. */
export function raidWarning(world: World, e: MapEvent, viewer: number) {
  if (e.kind !== 'raiders' || e.state === 'over' || !e.raid) return null;
  const quest = isNeutralSide(world, e.target);
  if (!quest && e.target !== viewer) return null;
  const city = world.getCity(e.raid.city);
  if (!city || city.ruined || city.owner !== e.target) return null;
  if (quest && viewer >= 0 && !world.vision.explored(viewer, city.x, city.z)) return null;
  const { fromX, fromZ } = e.raid;
  // North is up on the minimap. Measure from the defending city towards the entry point.
  const octant = Math.round(Math.atan2(fromX - city.x, city.z - fromZ) * 4 / Math.PI);
  const title = fromX === city.x && fromZ === city.z ? 'Raiders nearby' : `Raiders from the ${BEARINGS[(octant + 8) % 8]}`;
  return { city, fromX, fromZ, quest, title };
}

/** An announced or running map event (GDD 12.3), or null once it is over. */
export function eventBanner(world: World, e: MapEvent, viewer: number): BannerView | null {
  if (e.state === 'over') return null;
  const place = placeName(world, e.x, e.z);
  const near = place !== '' ? ` near ${place}` : '';
  const announced = e.state === 'announced';
  const startIn = clockText(e.startAt - world.time);
  if (e.kind === 'raiders') {
    const warning = raidWarning(world, e, viewer);
    if (warning) {
      const { city, quest, title } = warning;
      const left = clockText(e.startAt + RAIDERS.stay - world.time);
      const timing = announced ? `Raid in ${startIn}` : quest ? 'Under attack' : `${left} left`;
      return {
        tone: quest ? 'warn' : 'bad',
        title,
        text: `Defend ${city.name} · ${timing}`,
        hint: quest ? 'Hold the city-state square to win it over.' : 'The target glows yellow on the minimap. Ring the town bell to shelter citizens.',
        x: city.x,
        z: city.z,
      };
    }
    if (e.target < 0 || isNeutralSide(world, e.target)) {
      return {
        tone: 'warn',
        title: 'Raiders',
        text: announced ? `Raiders march on the city-state${near} in ${startIn}` : `Raiders attack the city-state${near}`,
        hint: 'Hold its square until they leave to win it over.',
        x: e.x,
        z: e.z,
      };
    }
    const mine = e.target === viewer;
    const land = `${possessive(world, e.target, viewer)} land${near}`;
    const leave = clockText(e.startAt + RAIDERS.stay - world.time);
    return {
      tone: mine ? 'bad' : 'warn',
      title: 'Raiders',
      text: announced ? `Raiders strike ${land} in ${startIn}` : `Raiders are in ${land}: they leave in ${leave}`,
      hint: mine ? 'Send soldiers there, and ring the town bell to shelter citizens.' : '',
      x: e.x,
      z: e.z,
    };
  }
  const pay = `${GOLD.rushPayout} wealth over ${GOLD.rushDuration} s`;
  const ends = clockText(e.startAt + GOLD.rushDuration - world.time);
  if (!heldByPlayer(world, e.target)) {
    return {
      tone: 'calm',
      title: 'Gold rush',
      text: announced ? `Gold rush at the main gold mine in ${startIn}` : `Gold rush at the main gold mine: ${ends} left`,
      hint: `A mine on it gets ${pay}.`,
      x: e.x,
      z: e.z,
    };
  }
  const mine = e.target === viewer;
  const who = mine ? 'your mine' : `${nameOf(world, e.target)}'s mine`;
  return {
    tone: mine ? 'good' : 'warn',
    title: 'Gold rush',
    text: announced ? `Gold rush in ${startIn}: ${who} gets ${pay}` : `Gold rush: ${who} gets ${pay}, ${ends} left`,
    hint: mine ? 'Keep the mine standing.' : 'Take the main gold mine to get the payout.',
    x: e.x,
    z: e.z,
  };
}

/** Dam integrity as "2400 / 4000" (the data value when it has no building). */
export function damIntegrityText(world: World, o: Objective): string {
  const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
  if (!b) return damBroken(world, o) ? 'Destroyed' : `${DAM.integrity} / ${DAM.integrity}`;
  if (b.state === 'razed') return 'Destroyed';
  const max = Math.max(1, b.maxIntegrity);
  return `${Math.round(Math.min(max, Math.max(0, b.integrity)))} / ${Math.round(max)}`;
}
