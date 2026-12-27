// Sim entity and command contracts (docs/TECH.md sections 3, 9 and 15). Plain data, no three.js.

import type { Vec2 } from '../core/math';
import type { AbilityId, AbilityMode } from '../data/abilities';
import type { BuildingTypeId } from '../data/buildings';
import type { AlertKind } from '../data/alerts';
import type { ArmyOrderKind, AutoSkill, Doctrine, GeneralSkill } from '../data/armies';
import type { FieldworkKind } from '../data/fieldworks';
import type { FortLayout, TowerWeapon, WallMaterial } from '../data/forts';
import type { ExpansionId, NationId } from '../data/nations';
import type { PieceUpgradeId } from '../data/castle';
import type { TradeGood } from '../data/market';
import type { ObjectiveKind, RuinReward, ThiefPrize } from '../data/objectives';
import type { Cost, Resource } from '../data/resources';
import type { SignaturePowerId } from '../data/signatures';
import type { UnitLine, UnitTypeDef } from '../data/units';
import type { ProjectileKind } from '../data/weapons';

export type FormationKind = 'tight' | 'loose';
export type Gait = 'idle' | 'walk' | 'run';

/**
 * What a soldier is doing this moment, for animation. Render reads `action` and `actionStart`
 * (sim time in seconds) to play the matching clip from its start.
 */
export type SoldierAction =
  | 'none'
  /** Melee: a swing at `foe`. `actionDur` is the swing time. */
  | 'swing'
  /** Melee: parrying or taking a blow on the shield. */
  | 'block'
  /** Ranged: drawing and aiming before a shot. */
  | 'aim'
  /** Ranged: the instant of the shot (bow release, gun fire, cannon fire). */
  | 'fire'
  /** Ranged: reloading (`actionDur` is the reload time). Crews ram and load the gun. */
  | 'reload'
  /** Spear or pike set against a charge. */
  | 'brace'
  /** Knocked flat by a charge; gets up when `actionDur` runs out. */
  | 'knockdown'
  /** Flinch from a wound. */
  | 'hit'
  /** Digging or building a field work (milestone 5 polish): render plays a work clip. */
  | 'work'
  /** Throwing a torch at an enemy building (play-test round 2): the torch leaves TORCH.release in. */
  | 'torch'
  /** Cheering the general's rally (TECH 33.x): weapons, shields or fists raised for `actionDur`. */
  | 'cheer'
  /** A general's rally point: sword raised and pointed at the enemy for `actionDur`. */
  | 'point';

export type Stance =
  /** Engage any enemy in sight, chase a little. Default. */
  | 'aggressive'
  /** Fight back when attacked or when enemies come close; return to position. */
  | 'defensive'
  /** The squad never moves on its own; fight what reaches them (men step out to a lone enemy, combat/melee.ts swarm). */
  | 'standGround'
  /** Do not shoot; melee only when attacked. */
  | 'holdFire'
  /** Ranged units keep their distance from melee enemies. */
  | 'skirmish';

export interface Soldier {
  /** Unique across the world. */
  id: number;
  /** Index of the formation slot this soldier fills. */
  slot: number;
  alive: boolean;
  /** Position this tick and last tick (render interpolates between them). */
  pos: Vec2;
  prevPos: Vec2;
  facing: number;
  prevFacing: number;
  /** Current ground speed in m/s. */
  speed: number;
  gait: Gait;
  /** Total meters walked. Render drives leg cycles from this so feet never slide. */
  stride: number;

  // ---- Combat (milestone 2) ----
  /**
   * Unused since play-test round 13, always 0: wounds are the squad's HP pool (Squad.hurt, combat/health.ts)
   * and nothing reads this. Kept because save/hash.ts hashes it and spawns and tests set it.
   */
  wounds: number;
  action: SoldierAction;
  /** Sim time (s) the current action started, and its length (0 for instant actions). */
  actionStart: number;
  actionDur: number;
  /** Duel partner (enemy soldier id) in melee, or -1. */
  foe: number;
  /** Seconds until the ranged weapon is ready again. */
  reload: number;
  /** 0 fresh to 1 exhausted (GDD 9.6): slows movement and swings. */
  fatigue: number;
  /** Sim time of death, or -1. */
  diedAt: number;
}

/**
 * Attack-move goal carried by a squad's order (play-test round 1): march to (x, z) and fight what is
 * met on the way. `skip` is a target the sweep ignores until `skipUntil` (sim time): one it cannot
 * reach or chased too far. (fromX, fromZ): where the squad stood when its current fight began.
 */
export interface Sweep {
  x: number;
  z: number;
  facing: number;
  frontage: number | null;
  skip: number;
  skipUntil: number;
  fromX: number;
  fromZ: number;
}

export type SquadOrder =
  | { kind: 'move'; target: Vec2; facing: number; frontage: number | null; sweep?: Sweep }
  | { kind: 'hold'; sweep?: Sweep }
  /** Close with and fight a squad; ranged squads move into range and shoot. */
  | { kind: 'attack'; target: number; sweep?: Sweep }
  /** Attack a structure (wall piece, gate, tower, fort or Town Hall): siege, rams and infantry (TECH 23.2). */
  | { kind: 'attackBuilding'; target: number; sweep?: Sweep };

/**
 * An order waiting in a squad's Shift queue (play-test round 1, units/queue.ts). A move holds the
 * squad's own slot (planned when the order came in), `sweep` makes it an attack move.
 */
export type QueuedOrder =
  | { kind: 'move'; x: number; z: number; facing: number; files: number; frontage: number | null; sweep?: true }
  | { kind: 'attack'; target: number }
  | { kind: 'attackBuilding'; target: number };

/** Artillery piece state (squads with a `type.gun`). */
export interface Gun {
  pos: Vec2;
  prevPos: Vec2;
  facing: number;
  prevFacing: number;
  /** Unlimbered and able to fire. Moving limbers it; `setup` seconds after stopping it unlimbers. */
  deployed: boolean;
  /** Seconds left before the gun is set up (counts down while stopped). */
  setupLeft: number;
  /** Sim time of the last shot (render plays the recoil from it), or -1. */
  firedAt: number;
}

export interface Squad {
  id: number;
  owner: number;
  type: UnitTypeDef;
  /** Display name, for example "3rd Yari Ashigaru". */
  name: string;
  soldiers: Soldier[];
  formation: FormationKind;
  /** Number of files (columns) in the current layout. */
  files: number;

  /** Formation anchor: the centre of the front rank's block. Moves along the path. */
  anchor: Vec2;
  prevAnchor: Vec2;
  /** Anchor facing. Soldiers' slots rotate with it. */
  facing: number;

  order: SquadOrder;
  /** Remaining path waypoints (world space), next one first. Empty when not moving. */
  path: Vec2[];
  /** True while the anchor is travelling or soldiers are still settling. */
  moving: boolean;

  // ---- Combat (milestone 2) ----
  stance: Stance;
  /** Explicit player choice, inherited from the army or set for this squad. */
  stanceWish: Stance | null;
  /** True while the squad retreats to an own city (GDD 10.3, armies/retreat.ts): it takes no orders, does not fight back and takes RETREAT.damage of the damage. */
  retreating: boolean;
  /** 0 to 1 from incoming fire (GDD 9.10): poor aim. Decays when not under fire. */
  suppression: number;
  /** Enemy squad this squad is fighting or shooting at, or -1. */
  target: number;
  /** True while any soldier is in a melee duel. */
  engaged: boolean;
  /** True from the charge order to the impact (soldiers run at chargeSpeed in the last meters). */
  charging: boolean;
  /**
   * Rome (play-test round 8, sim/combat/testudo.ts): true while the squad stands in a testudo, a locked
   * shield block. Its men close up (data/rome.ts TESTUDO file and rank gaps), it moves at the formed
   * pace, and its shields stop far more missiles. Set every combat tick; the renderer reads it.
   */
  testudo: boolean;
  /**
   * Round 10b (economy/attrition.ts): seconds this military squad has stood in enemy or unowned land out
   * of supply (0 while supplied), and the out of supply penalty share it fights with once that passes
   * SUPPLY_GRACE (0 none, 1 full, LOGISTICS_PENALTY with Military 3; combat/supply.ts applies it).
   */
  unsupplied: number;
  supplyCut: number;
  /**
   * Play-test round 13 (combat/health.ts): the squad's HP pool is alive x hpPerMan - hurt. `hurt` is the
   * damage on its one hurt man (0 up to hpPerMan): a hit that takes the pool past a chunk boundary
   * kills a man. Men added (refills) come at full HP; healing lowers `hurt` to 0.
   */
  hurt: number;
  /** Kills scored, for veterancy (GDD 18). */
  kills: number;
  /** 0 Regular, 1 Seasoned, 2 Veteran, 3 Elite. */
  rank: number;
  /** Artillery only. */
  gun: Gun | null;
  /** Structure (building id) this squad is attacking, or -1 (milestone 4). */
  targetBuilding: number;

  // ---- Milestone 5 ----
  /** Army this squad belongs to, or -1. */
  army: number;
  /** Town Hall it sheltered in when the town bell rang, or -1 (its soldiers are hidden and safe). */
  garrison: number;
  /** Movement speed multiplier (Forced March); 1 normally. */
  speedMult: number;
  /** Scouts only: Auto Scout is on (sim/scouts drives it). Any direct order turns it off. */
  autoScout: boolean;
  /** True once every soldier is dead. The squad leaves world.squads at the end of that tick. */
  destroyed: boolean;

  // ---- Economy (milestone 3) ----
  /** What a civil unit is working at, or null (idle, or a military squad). */
  job: Job | null;
  /** A Mexica levy keeps its two farmers' population slots, including after research. */
  levyPop?: number;
  /** Sim time of the player's last direct move order; the Economy Governor leaves the unit alone for a while after. */
  manualAt: number;
  /** An elephant let loose by the Khmer Last Bell (sim/capture/lastBell.ts): nobody sits on it. */
  riderless?: true;
  /** A packed settlement travels under its own orders until it lands. */
  delivery?: boolean;
  /** A merchant from elsewhere under this player's protection: his own way, no sight for the player, and out of his sight not shown. */
  guest?: boolean;
  migrationCity?: number;
  /** A Khmer work elephant (nations/workElephant.ts), what it does now and the city it belongs to. */
  hauls?: boolean;
  haul?: Haul;
  home?: number;
  /** Shift-queued orders, next first (units/queue.ts). Any order that is not queued clears it. */
  queue: QueuedOrder[];
  /** Civil units: Shift-queued job buildings (ids), next first (economy/work.ts nextQueuedJob). */
  jobQueue: number[];
}

/** The work elephant's errand (nations/workElephant.ts); render poses its trunk and the log from it. */
export interface Haul {
  /** told: under its owner's order; fled: it waits at the hall for enemies to go. */
  phase: 'seek' | 'toTree' | 'lift' | 'toDrop' | 'lay' | 'rest' | 'told' | 'fled';
  /** Sim time the phase began. */
  at: number;
  /** Timber in the log it carries, 0 without one. */
  load: number;
  /** Tree it goes to (map tree index), the one it could not reach, and failed walks in a row. */
  tree: number;
  skip: number;
  fails: number;
  /** Building it brings the log to. */
  drop: number;
  /** Where its owner sent it to work: a woodcutter's lodge or a farm (building ids, -1 none) or a wood. */
  post: number;
  farm: number;
  /** The load it carries or goes for is grain from a farm, not a log. */
  grain: boolean;
  wood: Vec2 | null;
  /** Newest owner's order seen (Squad.manualAt). */
  stamp: number;
  /** Logs laid down so far, by building. (x, z) is the middle of the pile, `rot` the way from it to the elephant. */
  piles: { drop: number; x: number; z: number; rot: number; logs: number; grain?: boolean }[];
}

/** A civil unit's work (GDD 6.2). */
export type Job =
  /** Gather at a farm, woodcutter camp, mine, or study at the university (scholars). */
  | { kind: 'gather'; building: number }
  /** Build a construction site, or repair a damaged building. */
  | { kind: 'build'; building: number }
  /** Caravans: run a trade route. */
  | { kind: 'trade'; route: number }
  /** Merchants: work a rare resource (map.rares index), shared with other merchants (GDD 6.3). */
  | { kind: 'rare'; site: number };

export type GovernorFocus = 'boom' | 'military' | 'balanced' | 'custom' | 'off';

/** Per-player economy state (GDD 6). */
export interface PlayerState {
  /** Explicit Auto preferences, including off. Absent in older replays. */
  autoAbilities?: Partial<Record<AbilityId, boolean>>;
  autoSkills?: Partial<Record<AutoSkill, boolean>>;
  legacy?: Record<string, number>;
  prestige?: number;
  /** The Mexica final levy is spent for the whole empire, even if its hall falls. */
  levyUsed?: boolean;
  /** The Last Bell (sim/capture/lastBell.ts) was rung: once a match. */
  bellUsed?: boolean;
  id: number;
  resources: Record<Resource, number>;
  /** Gathered per minute over the last minute (UI). */
  rates: Record<Resource, number>;
  /** Gather cap per minute (GDD 6.5). */
  caps: Record<Resource, number>;
  /** True when the cap cut gathering in the last few seconds. */
  capped: Record<Resource, boolean>;
  /** 1 Ancient to 8 Information. */
  age: number;
  /** Researched tech ids (data/techs.ts). */
  techs: string[];
  /** Commerce II. A null visit also clears a completed visit on guest clients. */
  nextMerchant?: number;
  merchantVisit?: import('./economy/visitors').MerchantVisit | null;
  /** Wall and tower upkeep in wealth per minute (milestone 4, GDD 8.1); paid by sim/forts. */
  upkeep: number;
  pop: number;
  popCap: number;
  cityLimit: number;
  governor: GovernorFocus;
  /** Custom governor weights 0 to 1 per resource. */
  weights: Record<Resource, number>;
  /** Current unit type of each military line after line upgrades (GDD 4). */
  lineUnit: Partial<Record<UnitLine, string>>;
  /** City id of the capital, or -1. */
  capital: number;
  /**
   * Town Halls the player finished outside every city, after the capital. Captured cities do not
   * count. While it is 0 the next Town Hall costs no wealth (BUILDINGS FIRST_HALL_FREE).
   */
  citiesFounded: number;
  /** Market price level of each trade good (1 = base price; data/market.ts). */
  market: Record<TradeGood, number>;
  defeated: boolean;
  /** Totals for the post-match screen. */
  stats: { gathered: Record<Resource, number>; trained: number; lost: number; kills: number; buildings: number };
}

/** A farm site laid out by Auto Farms (GDD 6.2). */
export interface FarmSlot {
  x: number;
  z: number;
  rot: number;
  /** Farm building on it, or -1. */
  building: number;
}

export interface City {
  /** The player this city has already given its work elephant (Khmer, nations/workElephant.ts). */
  elephantFor?: number;
  /** Chinese examinations appoint a local official. The appointment ends on capture. */
  prefect?: { office: import('./economy/examinations').Office; hall: number; changeAt: number };
  /** Mongol sites packed on a travelling caravan. Their IDs and queues are preserved. */
  migration?: {
    cart: number;
    arrival: { x: number; z: number };
    lots: { building: Building; x: number; z: number; workers: number[] }[];
    people: number[];
    deadline: number;
    unpack: number;
    retryAt: number;
    /** Match start: the tent has not stood yet. It began here, and `waits` until its owner picks a place. */
    start?: { x: number; z: number; waits: boolean };
  };
  campReadyAt?: number;
  seasonalCamp?: { x: number; z: number };
  /** A commissioned imperial district keeps its civil charter until it changes hands. */
  charter?: keyof typeof import('./cities/urban').CHARTERS;
  /** Finished urban construction requests one survey. Old sections wait for a complete replacement. */
  survey?: boolean;
  noCurtain?: boolean;
  curtain?: { sections: number[]; retire: number[] };
  /** The map's merchant republics remain identifiable even after capture. */
  freeCity?: {
    specialty: Resource;
    level: number;
    protector: number;
    embassies: number[];
    deliveries: number;
    nextTax: number;
  };
  id: number;
  owner: number;
  name: string;
  x: number;
  z: number;
  /** 1 to 5. Raises territory, population, farm slots and gather caps. */
  level: number;
  capital: boolean;
  /** Territory radius in meters. */
  radius: number;
  /** Town Hall building id. */
  townHall: number;
  /** Region id the city stands in. */
  region: number;
  farmSlots: FarmSlot[];
  founded: number;

  // ---- Sieges, forts and capture (milestone 4, TECH 23) ----
  /** Capture bar 0 to 1 while enemy infantry hold the city square; 0 when nobody contests it. */
  capture: number;
  /** Player filling the capture bar, or -1. */
  capturer: number;
  /** Sim time until which the city is in unrest (half output) and shielded from capture. */
  unrestUntil: number;
  shieldUntil: number;
  /** The previous owner's age when patriots last spawned for losing this city (once per city per age), or 0. */
  patriotAge: number;
  /** Layout of the city's newest wall ring, or null when it has no walls. */
  fortLayout: FortLayout | null;
  /** Raised by workers on the first artificial ridge or hill, retained after the walls fall. */
  earthwork?: import('./forts/earthwork').Foundation & { ring: number; stage: number };
  /** Art era of the newest ring's style (upgrades raise it), 0 when no walls. */
  fortEra: number;
  /** England's extra Medieval wall steps taken (GDD 8.6), 0 to 2. */
  fortStep: number;
  /** The city's water point (GDD 8.9), or null when no water is near. */
  water: Vec2 | null;
  /** True while enemies hold the water point: defending squads grow thirsty and tired. */
  waterCut: boolean;
  /** A destroyed capital: its buildings are razed and it gives no territory, population or caps. Never set now (play-test round 12 captures capitals, and saves replay with the current sim); kept for the readers. */
  ruined: boolean;
  /** The town bell is ringing: citizens shelter in the Town Hall (milestone 5, GDD 7.5). */
  bell: boolean;
}

/** A wall piece's part of a Fortify ring (Building.fort, TECH 23.3). */
export interface FortInfo {
  /** Ordered chain index for a section of the Chinese Great Wall. */
  greatWall?: number;
  /** Ring id, unique per world (the inner ring keeps its id when Tight grows into Roomy). */
  ring: number;
  layout: FortLayout;
  /** Art era of the style it was built or upgraded in (1 to 4). */
  era: number;
  material: WallMaterial;
  /** Worker-seconds to build this piece. */
  buildTime: number;
  /** What was paid for it: the cancel refund and the base of the rebuild price. */
  paid: Cost;
  /** Purchased tower armament. Null for unarmed towers, walls and gates. */
  weapon: TowerWeapon | null;
  /** Wall or tower height (m), for render and the wall top. */
  height: number;
}

/** An army's standing order (GDD 10.3, TECH 24.2). Targets are region, city and squad ids or map points. */
export type ArmyOrder =
  | { kind: 'none' }
  | { kind: 'attackRegion'; x: number; z: number; r: number }
  | { kind: 'defendRegion'; region: number }
  | { kind: 'conquer'; city: number }
  | { kind: 'chainConquest'; cities: number[] }
  | { kind: 'captureObjective'; x: number; z: number }
  | { kind: 'siege'; city: number }
  | { kind: 'holdArea'; x: number; z: number; r: number }
  | { kind: 'defendCity'; city: number }
  | { kind: 'digIn'; x: number; z: number; facing: number }
  | { kind: 'frontLine'; points: Vec2[]; push: boolean }
  | { kind: 'patrol'; points: Vec2[] }
  | { kind: 'raid'; region: number }
  | { kind: 'escort'; squad: number }
  | { kind: 'retreat' }
  | { kind: 'autoScout' };

/** An army (GDD 10.1, TECH 24.2). The army brain drives its squads; the player may override any of them. */
export interface Army {
  id: number;
  owner: number;
  name: string;
  squads: number[];
  /** Squad id of its general, or -1. */
  general: number;
  doctrine: Doctrine;
  /** Last whole-army stance. Until one is picked, the army uses role defaults. */
  stance?: Stance;
  order: ArmyOrder;
  /** Short state text for the UI ("Breaking wall", "Waiting for 6 more units", "Capturing 70%"). */
  label: string;
  /** Planned route for the dotted line (world points), empty when none. */
  path: Vec2[];
  /** New military squads of the owner join this army. */
  reinforce: boolean;
  /** Auto-cast toggle per general skill (Siege Camp has none). */
  autoSkills: Record<AutoSkill, boolean>;
  /** Soldiers alive when the current order was given (the AI General's fall-back check). */
  strength0: number;
}

/** A field defense built by Dig In (GDD 10.4, TECH 24.4). */
export interface Fieldwork {
  id: number;
  kind: FieldworkKind;
  owner: number;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  state: 'site' | 'done' | 'razed';
  /** Worker-seconds done of the kind's buildTime. */
  progress: number;
  integrity: number;
  maxIntegrity: number;
}

/** An area where the player is under attack (GDD 11, TECH 24.6): glows red on the ground and the minimap. */
export interface AttackSpot {
  owner: number;
  region: number;
  x: number;
  z: number;
  /** Sim times of the first and the latest hit. */
  first: number;
  last: number;
}

/** A map objective (GDD 12.2, TECH 26.2), made from a MapSite at the start. */
export interface Objective {
  id: number;
  kind: ObjectiveKind;
  x: number;
  z: number;
  region: number;
  /** Holder (a player, or the neutral player), or -1 when nobody holds it. */
  owner: number;
  /** Its building (city-state Town Hall, neutral fort, signal tower, landmark, dam), or -1. */
  building: number;
  /** Its city (city-states), or -1. */
  city: number;
  /** Hold bar 0 to 1 and the player filling it, or -1. */
  capture: number;
  capturer: number;
  /** Sight (m) it gives its holder (signal towers, the landmark's vision age), 0 for none. */
  sight: number;
  /** Ruins explored, a thieves' camp whose prize is taken or that left, or a used one-time site. */
  used: boolean;
  /** Seconds left of a cooldown (mercenary camps, city-state quests), 0 when ready. Thieves' camps: until they leave, then until the winner must choose. */
  timer: number;
  /** City-states: their unique unit type id; thieves' camps: their unit type id (ThiefKind); ruins: the reward they hold. */
  unit: string;
  reward: RuinReward | null;
  /** City-states: the player on a quest for it, or -1, and the seconds the quest has left. */
  questBy: number;
  questLeft: number;
}

/** An artifact (GDD 12.2, TECH 26.2). */
export interface Relic {
  id: number;
  /** RelicDef id (data/relics.ts). */
  type: string;
  x: number;
  z: number;
  /** Priest squad carrying it, or -1. */
  carrier: number;
  /** Temple housing it, or -1. On the ground when both are -1. */
  temple: number;
  /** Player holding it (carrier's or temple's owner), or -1. */
  owner: number;
}

/** A map event (GDD 12.3, TECH 26.3), announced before it starts. */
export interface MapEvent {
  id: number;
  kind: 'raiders' | 'goldRush';
  /** Player it hits (raiders) or pays (gold rush). */
  target: number;
  /** Fixed approach announced to the defender. The actual march target (x, z) can be outside the city, in its fields. */
  raid?: { fromX: number; fromZ: number; city: number };
  x: number;
  z: number;
  announceAt: number;
  startAt: number;
  state: 'announced' | 'active' | 'over';
}

/** An optional-victory countdown everyone sees (GDD 13.2). */
export interface VictoryCountdown {
  kind: 'relic' | 'wonder';
  player: number;
  /** Sim time it ends (that player wins). */
  endsAt: number;
  /** The wonder building (wonder countdowns), or -1. */
  building: number;
}

/** A trap or active defense (GDD 8.8, TECH 23.3). Hidden from enemies until it fires or a scout finds it. */
export interface Trap {
  id: number;
  /** TrapDef id (data/traps.ts). */
  type: string;
  owner: number;
  x: number;
  z: number;
  /** Gate or tower it belongs to (gate and tower traps), or -1. */
  host: number;
  /** 'arming' counts down `timer`; 'armed' can fire; 'spent' has no charges left (re-arm it). */
  state: 'arming' | 'armed' | 'spent';
  charges: number;
  /** Seconds left of arming, or of the cooldown between firings. */
  timer: number;
  /** Bit (1 << player) for each player who has seen it. The owner always has. */
  seenBy: number;
}

export interface TrainItem {
  typeId: string;
  /** Requested Free City. Route IDs may change while a caravan is training. */
  tradeTo?: number;
  /** Seconds done of `time`. */
  progress: number;
  time: number;
  /** What was paid (refunded on cancel). */
  paid: Cost;
}

export interface ResearchItem {
  /** A tech id from data/techs.ts, 'age' for the next age, or 'line:<line>' for a line upgrade (round 12). */
  id: string;
  progress: number;
  time: number;
  paid: Cost;
  /** A line upgrade: the unit the line becomes when it finishes. */
  typeId?: string;
}

export type BuildingState = 'site' | 'done' | 'razed';

export interface Building {
  service?: string;
  additions?: string[];
  legacy?: Record<string, number>;
  annexOf?: number;
  gardenSections?: number;
  /** A paid local expansion. Existing workers and bonuses stay in service until it finishes. */
  project?: { id: string; progress: number; time: number };
  plantReadyAt?: number;
  practice?: string;
  practiceUntil?: number;
  reserve?: number;
  palace?: boolean;
  floor?: 1 | 2;
  /** Elapsed seconds on a paid Byzantine upgrade. The current floor stays in service. */
  floorProgress?: number;
  /** Haudenosaunee Grand Council. Living free squads and when the next one is due. */
  council?: { wardens: number[]; due?: number };
  /** Kievan Rus stable upgraded independently at the frontier. */
  sich?: boolean;
  /** A municipally staffed project. Only Cityfort sites exclude citizens. Cleared on completion. */
  municipal?: 'cityfort' | 'curtain' | 'annex';
  /** English square gate crossing. Lift runs from 0 (down) to 1 (up). */
  drawbridge?: { gate: number; lift: number; raised: boolean };
  id: number;
  type: BuildingTypeId;
  owner: number;
  /** City it belongs to (a Town Hall belongs to its own city). */
  city: number;
  x: number;
  z: number;
  /** Facing in radians (the front door looks along forward(rot)). */
  rot: number;
  state: BuildingState;
  /** Worker-seconds of construction done (complete at the type's buildTime). */
  progress: number;
  integrity: number;
  maxIntegrity: number;
  /** What it gathers (a mine: stone or metal from its deposit), or null. */
  resource: Resource | null;
  /** Squad ids working here. */
  workers: number[];
  queue: TrainItem[];
  /** Unit type id to keep training (right click repeat, GDD 6.6), or null. */
  repeat: string | null;
  /** Where new units walk to, or null for just in front of the door. */
  rally: Vec2 | null;
  /** Research in progress (Library, Temple), or null. */
  research: ResearchItem | null;
  /** Paid research waiting behind `research`, in order (empty while `research` is null). */
  researchQueue: ResearchItem[];
  /** Art era it was last built or upgraded in (1 to 4). Render morphs it when the owner ages up. */
  era: number;

  // ---- Milestone 4 ----
  /**
   * Footprint size of this building (m, before rotation). Normal buildings and forts copy their type's
   * size; wall pieces get theirs from the Fortify plan. Always read the size from here, not BUILDINGS.
   */
  w: number;
  d: number;
  /** Wall pieces (wall, gate, tower) only: the ring they belong to and their style. */
  fort: FortInfo | null;
  /** A Japanese siege fort hidden in a forest while it is built (GDD 8.9); render hides it from enemies. */
  concealed: boolean;
  /** Sim time this structure last took damage, or -Infinity (alerts, UI). */
  hitAt: number;

  // ---- Milestone 7 ----
  /** A wonder's WonderDef id (data/wonders.ts); null for every other building. */
  variant: string | null;
}

/** A caravan line between two of a player's cities (GDD 6.4). */
export interface TradeRoute {
  id: number;
  owner: number;
  /** City with the market. */
  from: number;
  to: number;
  /** Caravan squad id running it, or -1 (missing: the UI says so). */
  caravan: number;
  /** Path length in meters (income scales with it). */
  length: number;
}

/** A projectile in flight, for render (interpolate prev to current). The sim owns its motion. */
export interface Projectile {
  id: number;
  kind: ProjectileKind;
  owner: number;
  /** Shooter soldier id, or -1 when a structure shot it. */
  shooter: number;
  /** Shooting structure (tower, Town Hall, fort) building id, or -1 (milestone 4). */
  building: number;
  /** A flaming arrow (a Watch Fort's fire arrows, play-test round 10): a hit may set the man on fire. */
  fire?: boolean;
  /** A Chinese rocket arrow (round 17): a fire arrow with a bigger flame. */
  rocket?: boolean;
  /** A thrown javelin (Velites, Rome's pila, round 10b): render draws a javelin, not an arrow. */
  javelin?: boolean;
  /** A boulder (Inca Rolling Stones, round 17): what rolling costs it (m/s per second); the slope adds or takes. It knocks men down, and render draws it big. */
  roll?: number;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
}

export type MeleeResult = 'miss' | 'parry' | 'shield' | 'armor' | 'wound' | 'kill';
export type RangedResult = 'miss' | 'shield' | 'armor' | 'wound' | 'kill';
export type DeathCause =
  | 'melee'
  | 'arrow'
  | 'bullet'
  | 'roundshot'
  | 'canister'
  | 'charge'
  | 'attrition'
  // Milestone 4.
  | 'sling'
  | 'bolt'
  | 'stone'
  | 'fire'
  | 'trap';

/**
 * What damaged a structure. 'torch': a thrown torch landing (play-test round 2). 'fire': the burning
 * it lit, ticked by combat/torches.ts (no blow, no projectile).
 */
export type StructureHitCause = 'melee' | 'ram' | 'arrow' | 'bullet' | 'roundshot' | 'sling' | 'firepot' | 'bolt' | 'stone' | 'torch' | 'fire';

interface EventBase {
  /** Increasing sequence number. Consumers remember the last seq they handled. */
  seq: number;
  tick: number;
}

/** Things that happened this tick, for render, audio and UI. */
export type SimEvent = EventBase &
  (
    | { kind: 'swing'; attacker: number; target: number; result: MeleeResult }
    | { kind: 'shot'; shooter: number; squad: number; projectile: number; weapon: string; x: number; y: number; z: number }
    /** Canister: a cone blast from (x, z) along `dir` (facing angle). */
    | { kind: 'canister'; shooter: number; squad: number; x: number; z: number; dir: number }
    /** A projectile ended: it hit `target` (soldier id) or the ground (-1). */
    | { kind: 'impact'; projectile: number; projectileKind: ProjectileKind; target: number; result: RangedResult; x: number; y: number; z: number }
    /** Round shot touched the ground and skipped on. */
    | { kind: 'bounce'; projectile: number; x: number; y: number; z: number }
    | { kind: 'wound'; soldier: number; squad: number; cause: DeathCause }
    /** A wounded soldier recovered while his squad rested in an own city. */
    | { kind: 'healed'; soldier: number; squad: number; owner: number }
    /** Play-test round 10: pursuers `by` caught retreating squad `squad` at (x, z): it fights back a moment (combat/pin.ts). */
    | { kind: 'retreatCaught'; squad: number; by: number; owner: number; x: number; z: number }
    /** A new soldier joined a squad resting in an own city, at (x, z) behind it. */
    | { kind: 'reinforced'; soldier: number; squad: number; owner: number; x: number; z: number }
    /** A soldier died. (dirX, dirZ) is the push direction, `force` 0 to 1 how hard (ragdoll impulse). */
    | { kind: 'death'; soldier: number; squad: number; cause: DeathCause; dirX: number; dirZ: number; force: number; kirikomi?: true; maul?: true }
    | { kind: 'knockdown'; soldier: number; squad: number; dirX: number; dirZ: number; force: number }
    /** A charge hit home. `braced` when it ran into set spears. */
    | { kind: 'chargeImpact'; squad: number; target: number; x: number; z: number; force: number; braced: boolean }
    | { kind: 'rankUp'; squad: number; rank: number }
    | { kind: 'squadDestroyed'; squad: number; owner: number; x: number; z: number }
    // ---- Economy (milestone 3) ----
    | { kind: 'buildingPlaced'; building: number; owner: number }
    | { kind: 'buildingDone'; building: number; owner: number }
    | { kind: 'unitTrained'; squad: number; building: number; owner: number }
    | { kind: 'researchDone'; owner: number; tech: string }
    | { kind: 'ageUp'; owner: number; age: number; x: number; z: number }
    | { kind: 'lineUpgraded'; owner: number; line: UnitLine; typeId: string }
    | { kind: 'cityFounded'; city: number; owner: number }
    | { kind: 'cityLevel'; city: number; owner: number; level: number }
    /** A trade route has no caravan (repeated every 30 s while missing). */
    | { kind: 'routeMissing'; owner: number; route: number; region: number; x: number; z: number }
    | { kind: 'tradeArrived'; owner: number; route: number; amount: number; x: number; z: number; visitor?: boolean }
    /** Goods somebody carried in and handed over at (x, z): the owner sees "+amount" rise there (ui/GainPops.ts). */
    | { kind: 'delivered'; owner: number; res: Resource; amount: number; x: number; z: number }
    /** An order could not be paid or placed; `reason` is short UI text. */
    | { kind: 'refused'; owner: number; reason: string }
    /** A Market bought or sold `lots` lots of a good; `wealth` is what was paid (buy) or earned (sell). */
    | { kind: 'marketTraded'; owner: number; building: number; resource: TradeGood; sell: boolean; lots: number; wealth: number }
    // ---- Sieges, forts and capture (milestone 4) ----
    /** A structure took damage at (x, y, z). */
    | { kind: 'structureHit'; building: number; owner: number; cause: StructureHitCause; damage: number; x: number; y: number; z: number }
    /** A structure fell to 0 integrity (or was razed by a capture): it stays as a foundation. */
  | { kind: 'buildingRazed'; building: number; owner: number; x: number; z: number; cause?: StructureHitCause }
    /** A tower, Town Hall or fort shot a projectile from (x, y, z). A tower's canister blast has projectile -1 and comes with a 'canister' event (shooter and squad -1). */
    | { kind: 'structureShot'; building: number; projectile: number; weapon: string; x: number; y: number; z: number }
    /**
     * A soldier threw a torch at a building (play-test round 2): it flies a ballistic arc (gravity
     * GRAVITY) from (x, y, z) and lands at (tx, ty, tz) `t` seconds later. Render draws it from this alone.
     */
    | { kind: 'torchThrown'; soldier: number; squad: number; building: number; x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number }
    /** A Fortify order placed a ring of sites. */
    | { kind: 'fortifyPlaced'; city: number; owner: number; layout: FortLayout; pieces: number }
    /** Dig ditch placed a city's ditch as sites (play-test round 3). */
    | { kind: 'ditchPlaced'; city: number; owner: number; pieces: number }
    /** Flood moat: the water started to come in (`done` false) or a city's ditch is now a moat (`done` true). */
    | { kind: 'moatFlooded'; city: number; owner: number; done: boolean; x: number; z: number }
    | { kind: 'wallsUpgraded'; city: number; owner: number; era: number }
    /** Play-test round 5: a castle upgrade on one piece or fort started (`done` false) or finished. */
    | { kind: 'pieceUpgraded'; building: number; owner: number; upgrade: PieceUpgradeId; done: boolean }
    | { kind: 'trapFired'; trap: number; owner: number; trapType: string; x: number; z: number }
    /** A hidden trap was seen by `by` (it fired, or a scout found it). */
    | { kind: 'trapRevealed'; trap: number; owner: number; by: number }
    /** Enemy infantry started filling a city's capture bar. */
    | { kind: 'captureStart'; city: number; owner: number; by: number; x: number; z: number }
    /** A city's Town Hall fell to CAPTURE.hallBreakShare of its integrity (play-test round 2): it holds there and cannot be repaired for a while. `by` is the hit's owner, or -1. */
    | { kind: 'hallBroken'; city: number; owner: number; by: number; x: number; z: number }
    /** The broken Town Hall countdown for `by` started (`on`, it ends at `endsAt` unless paused) or was cancelled. */
    | { kind: 'hallCountdown'; city: number; owner: number; by: number; on: boolean; endsAt: number; x: number; z: number }
    /** `owner` rang the Last Bell of a falling capital (data/lastBell.ts); `by` was taking it. What it does lasts until `until`. */
    | { kind: 'lastBell'; nation: NationId; city: number; owner: number; by: number; x: number; z: number; until: number }
    /** A city changed hands. `capital`: it was `from`'s capital, so `from` is out (play-test round 12: capitals are captured, not destroyed). */
    | { kind: 'cityCaptured'; city: number; from: number; to: number; x: number; z: number; capital?: boolean }
    /** A capital was destroyed: its buildings are razed and its owner is out. Never pushed now (play-test round 12 captures capitals, and saves replay with the current sim); kept so its readers still compile. */
    | { kind: 'cityDestroyed'; city: number; owner: number; by: number; x: number; z: number }
    | { kind: 'patriots'; city: number; owner: number; x: number; z: number }
    | { kind: 'playerDefeated'; player: number; by: number }
    | { kind: 'victory'; player: number }
    /** Enemies cut (or the owner retook) a city's water point. */
    | { kind: 'waterCut'; city: number; owner: number; cut: boolean; x: number; z: number }
    /** A watch fort or tower spotted enemies; every linked fort of the chain lights up. */
    | { kind: 'signal'; owner: number; chain: number; x: number; z: number; beacon?: number }
    /** A hidden Japanese siege fort was finished in its forest: the nearby enemy city's squads are worn out. */
    | { kind: 'castleRevealed'; building: number; owner: number; city: number }
    // ---- Armies, generals, vision and alerts (milestone 5) ----
    | { kind: 'armyCreated'; army: number; owner: number }
    | { kind: 'armyDisbanded'; army: number; owner: number }
    /** `command` is an accepted command snapshot; automatic state transitions omit it. */
    | { kind: 'armyOrdered'; army: number; owner: number; order: ArmyOrderKind; command?: ArmyOrder }
    /** Play-test round 16b: an army under a hands-off order broke off a fight it was losing and falls back to a rally point (armies/caution.ts). */
    | { kind: 'armyFellBack'; army: number; owner: number; why: 'strong' | 'general'; x: number; z: number }
    /** Play-test round 16b (weigh): an attack move by hand stopped out of reach of enemy towers over its goal (combat/towerShy.ts); x, z: the new goal. */
    | { kind: 'attackMoveShort'; owner: number; x: number; z: number }
    | { kind: 'generalDied'; army: number; owner: number; squad: number; x: number; z: number }
    | { kind: 'skillUsed'; squad: number; owner: number; skill: GeneralSkill; x: number; z: number }
    /**
     * Play-test round 5: a general's siege camp (building `building`) left the world: struck by order,
     * packed up when the general went too far or fell, or burned (sim/camps).
     */
    | { kind: 'campStruck'; building: number; owner: number; squad: number; reason: 'order' | 'moved' | 'died' | 'burned'; x: number; z: number }
    /** Play-test round 4: a hero's war cry (sim/heroes), and a hero who fell (his nation retrains him after a wait). */
    /** Round 17, the expansion heroes' own cries: `nation`, and `at`, the squads or buildings the cry reached. */
    | { kind: 'heroAbility'; squad: number; owner: number; x: number; z: number; nation?: ExpansionId; at?: Vec2[] }
    /** Round 17: an enemy squad fell near Itzcoatl during his cry (sim/heroes/cries.ts): one prestige for `owner`. `squad` is the hero. */
    | { kind: 'cryPaid'; squad: number; owner: number; x: number; z: number }
    /** Round 18: a squad's ability used by hand (not auto-cast), for the ones without a warMove: the answer to the click. */
    | { kind: 'abilityUsed'; ability: AbilityId; squad: number; owner: number; x: number; z: number }
    /** Play-test round 17: a squad used its nation's signature war move (data/horizonWar.ts WAR_MOVES), going along `dir` (facing angle). */
    | { kind: 'warMove'; nation: ExpansionId; squad: number; owner: number; x: number; z: number; dir: number }
    | { kind: 'heroFell'; squad: number; owner: number; typeId: string; x: number; z: number }
    | { kind: 'fieldworkDone'; fieldwork: number; owner: number }
    | { kind: 'fieldworkRazed'; fieldwork: number; owner: number; x: number; z: number }
    | { kind: 'bell'; city: number; owner: number; on: boolean }
    | { kind: 'trapDisarmed'; trap: number; owner: number; by: number; x: number; z: number }
    /** An alert for `owner` (GDD 11): already rate-limited per kind and region. */
    | { kind: 'alert'; alert: AlertKind; owner: number; region: number; x: number; z: number; count: number }
    // ---- Map objectives, events and optional victories (milestone 7) ----
    | { kind: 'objectiveCaptured'; objective: number; owner: number; from: number; x: number; z: number }
    | { kind: 'objectiveLost'; objective: number; owner: number; by: number; x: number; z: number }
    | { kind: 'ruinExplored'; objective: number; owner: number; reward: RuinReward; x: number; z: number }
    | { kind: 'bribed'; objective: number; owner: number }
    | { kind: 'questStarted'; objective: number; owner: number }
    | { kind: 'questDone'; objective: number; owner: number; won: boolean }
    | { kind: 'mercenariesHired'; objective: number; owner: number; squad: number }
    /** Thieves' camps (play-test round 17): `owner` first saw one, beat it (or `paid` them), took its prize, or saw it leave. */
    | { kind: 'thievesFound'; objective: number; owner: number; x: number; z: number }
    | { kind: 'thievesBeaten'; objective: number; owner: number; paid: boolean; x: number; z: number }
    | { kind: 'thievesPrize'; objective: number; owner: number; prize: ThiefPrize; x: number; z: number }
    | { kind: 'thievesLeft'; objective: number; owner: number; x: number; z: number }
    /** Thieves working for a player robbed a caravan: `amount` of wealth to `owner`, less than 0 for its victim. */
    | { kind: 'thievesRobbed'; owner: number; other: number; amount: number }
    | { kind: 'relicTaken'; relic: number; owner: number; from: number; x: number; z: number }
    | { kind: 'relicHoused'; relic: number; owner: number; building: number }
    | { kind: 'relicDropped'; relic: number; owner: number; x: number; z: number }
    | { kind: 'eventAnnounced'; event: number; eventKind: 'raiders' | 'goldRush'; target: number; startAt: number; x: number; z: number }
    | { kind: 'eventStarted'; event: number; eventKind: 'raiders' | 'goldRush'; target: number; x: number; z: number }
    | { kind: 'eventEnded'; event: number; eventKind: 'raiders' | 'goldRush'; target: number }
    | { kind: 'goldRush'; owner: number; amount: number; x: number; z: number }
    | { kind: 'damBroken'; objective: number; by: number; x: number; z: number }
    | { kind: 'wonderDone'; building: number; owner: number; wonder: string }
    /** An optional-victory countdown started (on) or stopped. */
    | { kind: 'countdown'; countdown: 'relic' | 'wonder'; player: number; endsAt: number; on: boolean }
    // ---- Last round ----
    /** A field work took damage at (x, y, z). */
    | { kind: 'fieldworkHit'; fieldwork: number; owner: number; cause: StructureHitCause; damage: number; x: number; y: number; z: number }
    /** A short AI taunt or warning (GDD 14), shown as a notification in the AI's colour. */
    | { kind: 'aiMessage'; owner: number; text: string }
    /** Play-test round 10b: `owner` cast the power of its signature building `building` at (x, z); its effect runs until `until` (sim/signature). */
    | { kind: 'signaturePower'; owner: number; building: number; power: SignaturePowerId; x: number; z: number; until: number }
    /** Play-test round 11: `owner` deleted its building; it comes down over sim/demolish COLLAPSE_TIME, then leaves the world. */
    | { kind: 'buildingDeleted'; building: number; owner: number; x: number; z: number }
  );

export type Command =
  | {
      kind: 'move';
      squadIds: number[];
      target: Vec2;
      /** Ordered facing at the target. Null = face along the direction of travel. */
      facing: number | null;
      /** Total frontage in meters from a right-drag. Null = default widths. */
      frontage: number | null;
      /** Shift held: add to the squads' order queue (units/queue.ts). Absent = replace the order. */
      queue?: true;
    }
  | { kind: 'stop'; squadIds: number[] }
  /** Attack move (play-test round 1): military squads march to `target` and fight every enemy met on the way. */
  | { kind: 'attackMove'; squadIds: number[]; target: Vec2; facing: number | null; frontage: number | null; queue?: true }
  | { kind: 'setFormation'; squadIds: number[]; formation: FormationKind }
  /** Attack an enemy squad: melee squads close in and charge, ranged squads move into range and shoot. */
  | { kind: 'attack'; squadIds: number[]; target: number; queue?: true }
  | { kind: 'setStance'; squadIds: number[]; stance: Stance }
  // ---- Economy (milestone 3). `player` is who gives the order; the sim checks ownership. ----
  /** Place a construction site and send the listed citizens to build it. `variant`: the wonder id for a 'wonder'. */
  /** `queue`: Shift held, citizens busy building finish first and then go (economy/commands.ts). */
  | { kind: 'build'; player: number; squadIds: number[]; building: BuildingTypeId; x: number; z: number; rot: number; variant?: string; autoCity?: number; queue?: true }
  /** Send civil units to work at a building (gather, build or repair). `queue`: as for 'build'. */
  | { kind: 'work'; player: number; squadIds: number[]; building: number; queue?: true }
  | { kind: 'train'; player: number; building: number; typeId: string; count: number; tradeTo?: number }
  | { kind: 'cancelTrain'; player: number; building: number; index: number }
  | { kind: 'setRepeat'; player: number; building: number; typeId: string | null }
  /** Research a tech id, or 'age' for the next age, at a library. */
  | { kind: 'research'; player: number; building: number; tech: string }
  /** `index` 0 (or none) is the research in progress, 1 and up the queue behind it. */
  | { kind: 'cancelResearch'; player: number; building: number; index?: number }
  | { kind: 'autoFarms'; player: number; city: number }
  | { kind: 'setRally'; player: number; building: number; x: number; z: number }
  /** Research a line upgrade at `building` (it trains the line), or at the least busy one when left out. */
  | { kind: 'upgradeLine'; player: number; line: UnitLine; building?: number }
  | { kind: 'setGovernor'; player: number; focus: GovernorFocus; weights: Record<Resource, number> | null }
  /** Cancel a construction site (full refund before any work, half after). */
  | { kind: 'cancelSite'; player: number; building: number }
  /** Buy (or sell) `lots` lots of a good at an own finished Market (data/market.ts). */
  | { kind: 'marketTrade'; player: number; building: number; resource: TradeGood; sell: boolean; lots: number }
  // ---- Sieges, forts and capture (milestone 4) ----
  /** Attack a structure: siege engines shoot or batter it, infantry hack at wooden pieces and gates. */
  | { kind: 'attackBuilding'; squadIds: number[]; target: number; queue?: true }
  /** Plan and place a wall ring around a city (GDD 8.2); citizens build it. */
  | { kind: 'fortify'; player: number; city: number; layout: FortLayout }
  /** Convert a city's walls to the current era's style for half price (GDD 8.1), or England's extra step. */
  | { kind: 'upgradeWalls'; player: number; city: number }
  | { kind: 'improveDistrict'; player: number; building: number; charter?: keyof typeof import('./cities/urban').CHARTERS; sich?: true; timed?: true }
  /** A border wall between 2 of the player's standalone forts (GDD 8.7). */
  | { kind: 'borderWall'; player: number; from: number; to: number }
  | { kind: 'greatWall'; player: number; route: Vec2[]; auto?: boolean; turns?: number }
  | { kind: 'examination'; player: number; building: number; office: import('./economy/examinations').Office }
  | { kind: 'greatWallPolicy'; player: number; policy: 'fund' | 'hold' | 'local' | 'all' | 'rebuild' | 'left' | 'right' }
  /** Place a trap: step traps on the ground in own territory, gate and tower traps on their host. */
  | { kind: 'placeTrap'; player: number; trap: string; x: number; z: number; host: number }
  | { kind: 'rearmTrap'; player: number; trap: number }
  /** Turn every razed foundation of an own city back into a site at half price (GDD 7.2). */
  | { kind: 'rebuild'; player: number; city: number }
  /** Dig a ditch round a city's outermost wall ring, with causeways at its gates (play-test round 3). */
  | { kind: 'setDrawbridge'; player: number; building: number; raised: boolean }
  | { kind: 'digDitch'; player: number; city: number }
  /** Flood a city's finished ditch near water into a moat (Medieval age and up). */
  | { kind: 'floodMoat'; player: number; city: number }
  /** Play-test round 5: a castle upgrade on one built piece or fort (data/castle.ts): wall to gate, a mounted engine, hoardings. */
  | { kind: 'upgradePiece'; player: number; building: number; upgrade: PieceUpgradeId }
  // ---- Armies, generals, vision and alerts (milestone 5) ----
  /** Make a new army from own military squads (they leave any other army). */
  | { kind: 'createArmy'; player: number; squadIds: number[] }
  | { kind: 'disbandArmy'; player: number; army: number }
  | { kind: 'armyAdd'; player: number; army: number; squadIds: number[] }
  | { kind: 'armyRemove'; player: number; squadIds: number[] }
  /** Selected squads run to the nearest own city (GDD 10.3). A whole army in the list retreats as an army. */
  | { kind: 'retreat'; player: number; squadIds: number[] }
  | { kind: 'armyOrder'; player: number; army: number; order: ArmyOrder }
  /** Play-test round 11: Attack Area for own military squads outside armies (sim/armies/groups.ts). */
  | { kind: 'attackArea'; player: number; squadIds: number[]; x: number; z: number; r: number }
  /** The same order to every army of the player (GDD 10.1). */
  | { kind: 'sendAllArmies'; player: number; order: ArmyOrder }
  | { kind: 'armySettings'; playerWide?: true; player: number; army: number; doctrine: Doctrine | null; reinforce: boolean | null; autoSkills: Partial<Record<GeneralSkill, boolean>> | null }
  /** Cast a general skill by hand. */
  | { kind: 'generalSkill'; player: number; squad: number; skill: GeneralSkill }
  /** Play-test round 4: a hero's war cry (sim/heroes, data/heroes.ts). */
  | { kind: 'heroAbility'; player: number; squad: number }
  /** Play-test round 5: buy a walled city's guard animals (sim/guards, data/guards.ts): a kennel and a free pack. */
  | { kind: 'buyGuards'; player: number; city: number }
  /** Squads build their age's field defenses facing `facing` where they stand (GDD 10.4). */
  | { kind: 'digIn'; squadIds: number[]; facing: number | null }
  /** Engineers or scouts disarm a seen enemy trap. */
  | { kind: 'disarmTrap'; squadIds: number[]; trap: number }
  | { kind: 'ringBell'; player: number; city: number; on: boolean }
  // ---- Map objectives (milestone 7) ----
  /** Pay a city-state to join (GDD 12.2). */
  | { kind: 'bribe'; player: number; objective: number }
  | { kind: 'moveCamp'; player: number; city: number; seasonal: boolean }
  | { kind: 'freeCity'; player: number; objective: number; policy: 'embassy' | 'develop' | 'protect' | 'liberate' }
  /** Scouts explore ruins. */
  | { kind: 'exploreRuin'; squadIds: number[]; objective: number }
  /** A priest picks up a relic (on the ground, or stolen from an enemy temple it stands at). */
  | { kind: 'pickRelic'; squadIds: number[]; relic: number }
  /** A carrying priest houses its relic in an own temple (not in the capital), or drops it where it stands (building -1). */
  | { kind: 'houseRelic'; squadIds: number[]; building: number }
  /** Hire a mercenary squad at a camp the player's squads stand near. */
  | { kind: 'hireMercenaries'; player: number; objective: number }
  /** A thieves' camp (play-test round 17): the winner takes a prize, or a trader nation pays them to go. */
  | { kind: 'thieves'; player: number; objective: number; choice: ThiefPrize | 'pay' }
  // ---- Last round ----
  /** Siege engines and field guns fire on an enemy field work. */
  | { kind: 'attackFieldwork'; squadIds: number[]; fieldwork: number }
  /** Send merchants to work a rare resource (map.rares index), on any land while it has room (GDD 6.3). */
  | { kind: 'workRare'; player: number; squadIds: number[]; site: number }
  // ---- Play-test round 1: scouts ----
  /** Scouts: switch Auto Scout on or off. Non-scouts in the list are ignored. */
  | { kind: 'setAutoScout'; squadIds: number[]; on: boolean }
  // ---- Play-test round 3: man the walls ----
  /** Post ranged foot on a friendly wall, or any regular foot unit on the Great Wall. */
  | { kind: 'manWall'; squadIds: number[]; building: number }
  // ---- Play-test round 10b: signature buildings ----
  /** Cast the power of an own signature building (sim/signature, data/signatures.ts). */
  | { kind: 'tradition'; player: number; building: number; choice: string }
  | { kind: 'districtProject'; player: number; building: number; project: string; target?: Vec2 }
  | { kind: 'mexicaLevy'; player: number; building: number; eligible: number }
  /** Ring the Last Bell of the own capital while its capture countdown runs (sim/capture/lastBell.ts). */
  | { kind: 'lastBell'; player: number; city: number }
  | { kind: 'signaturePower'; player: number; building: number }
  // ---- Play-test round 10b: squad abilities ----
  /** Use a squad ability (data/abilities.ts, sim/abilities): cast it, switch a toggle on or off, or set its auto-cast. */
  | { kind: 'ability'; playerWide?: true; player: number; squadIds: number[]; ability: AbilityId; mode: AbilityMode }
  // ---- Play-test round 11: delete ----
  /** Pull down an own building: razed at once, gone after a collapse, no ruin (sim/demolish). */
  | { kind: 'deleteBuilding'; player: number; building: number }
  /** Dismiss own squads: their soldiers die over a short spread, no kill credit (sim/demolish). */
  | { kind: 'deleteSquads'; player: number; squadIds: number[] };
