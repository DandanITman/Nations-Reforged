import { applyTradition, stepTraditions } from './nations/traditions';
import { applyProject, stepProjects } from './nations/projects';
import { applyLevy } from './nations/levy';
import { atPeace, PEACE_REASON } from './peace';
// The sim world (docs/TECH.md section 3). Owns all gameplay state. No three.js, no DOM.
// The public API below is the contract.

import { copy, type Vec2 } from '../core/math';
import { Rng } from '../core/rng';
import type { PlayerInfo } from '../data/players';
import { getUnitType, type UnitTypeDef } from '../data/units';
import { DEFAULT_RULES, type GameRules } from '../data/maps';
import { applyAbilityCommand, stepAbilities } from './abilities';
import { stepAi } from './ai';
import { stepAlerts } from './alerts';
import { applyArmyCommand, chooseStance, leaveAreaGroups, stepArmies, stepRetreats } from './armies';
import { endArmyOrders } from './armies/manual';
import { applyCaptureCommand, stepCapture } from './capture';
import { applyDeleteCommand, stepDemolish } from './demolish';
import { orderAttackNow, orderAttackBuilding, orderAttackMove, releaseCombat, stepCombat } from './combat';
import { guardNote } from './combat/screen';
import { orderAttackFieldwork } from './combat/siegeWorks';
import { orderManWall, wallRefusal } from './combat/wallMen';
import { Territory } from './cities';
import { applyEconomyCommand, createPlayerState, stepEconomy } from './economy';
import { EventLog } from './events';
import { applyFieldworkCommand, stepFieldworks } from './fieldworks';
import { applyFortCommand, stepForts } from './forts';
import { applyGeneralCommand, stepGenerals, takeGenerals } from './generals';
import { applyGuardCommand, stepGuards, takeGuards } from './guards';
import { applyHeroCommand, stepHeroes } from './heroes';
import { stepHistory, type HistorySample } from './history';
import { applyObjectiveCommand, stepObjectives } from './objectives';
import { applyScoutCommand, clearAutoScout, clearsAutoScout, stepScouts } from './scouts';
import { applySignatureCommand, stepSignatures } from './signature';
import { stepNations } from './nations';
import { orderMigration, steerCamp } from './nations/migration';
import { Vision } from './vision';
import { heightAt, surfaceAt } from './map/heightfield';
import type { MapData } from './map/types';
import { aliveCount, squadLayout } from './units/formation';
import { stepMovement } from './units/movement';
import { orderFormation, orderMove, orderStop } from './units/orders';
import { queueAttack, queueAttackBuilding, queueMove, stepOrderQueues } from './units/queue';
import type {
  Army,
  AttackSpot,
  Building,
  City,
  Command,
  Fieldwork,
  MapEvent,
  Objective,
  PlayerState,
  Projectile,
  Relic,
  Soldier,
  Squad,
  TradeRoute,
  Trap,
  VictoryCountdown,
} from './types';

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** "1st", "2nd", "3rd", "4th" ... */
const ordinal = (n: number): string => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  const o = n % 10;
  return `${n}${o === 1 ? 'st' : o === 2 ? 'nd' : o === 3 ? 'rd' : 'th'}`;
};

/** Sim tick length in seconds (20 Hz). */
export const SIM_DT = 0.05;

/** A command as it was applied, for saves (TECH 17): the tick it took effect at. */
export interface CommandRecord {
  tick: number;
  cmd: Command;
}

export interface WorldOptions {
  players: PlayerInfo[];
  seed: number;
  /** Match rules from the lobby (milestone 9); DEFAULT_RULES when omitted. */
  rules?: GameRules;
}

export class World {
  readonly map: MapData;
  readonly players: PlayerInfo[];
  readonly rng: Rng;
  readonly squads: Squad[] = [];
  /** Economy state per player, indexed by player id (milestone 3). */
  readonly playerStates: PlayerState[];
  readonly cities: City[] = [];
  readonly buildings: Building[] = [];
  readonly routes: TradeRoute[] = [];
  /** Who owns each patch of ground (milestone 3). */
  readonly territory: Territory;
  /** Projectiles in flight (arrows, bullets, round shot). */
  readonly projectiles: Projectile[] = [];
  /** What happened recently, for render, audio and UI (docs/TECH.md section 15). */
  readonly events = new EventLog();

  /** Ticks stepped so far. */
  tick = 0;
  /** Sim seconds elapsed. */
  time = 0;
  /** Wall-clock milliseconds the last tick spent in movement, combat and the economy (debug stats only). */
  readonly timings = { movement: 0, combat: 0, economy: 0, capture: 0, forts: 0, armies: 0, vision: 0, objectives: 0 };
  /** Match rules (start age, last age, resources, optional victories). */
  readonly rules: GameRules;

  // ---- Milestone 5 ----
  readonly armies: Army[] = [];
  readonly fieldworks: Fieldwork[] = [];
  /** Where each player is under attack now (alerts and the red glow). */
  readonly attackSpots: AttackSpot[] = [];
  readonly vision: Vision;

  // ---- Milestone 7 ----
  readonly objectives: Objective[] = [];
  readonly relics: Relic[] = [];
  readonly mapEvents: MapEvent[] = [];
  readonly countdowns: VictoryCountdown[] = [];

  // ---- Milestone 9 ----
  readonly history: HistorySample[] = [];
  /**
   * Saves (TECH 17): when set, every applied command is appended with its tick. The save module starts
   * recording at the match start.
   */
  recorder: CommandRecord[] | null = null;
  /**
   * True while a save is being replayed: the AI does not think (its commands come from the record), so
   * the replayed world matches the saved one tick for tick.
   */
  replaying = false;
  /** Traps and active defenses (milestone 4). */
  readonly traps: Trap[] = [];
  /** Set when the match is decided: the winning player and the sim time (milestone 4). */
  outcome: { winner: number; time: number } | null = null;

  private readonly squadById = new Map<number, Squad>();
  /** Every soldier ever spawned and its squad, indexed by soldier id (dead ones stay). */
  private readonly soldierTable: (Soldier | undefined)[] = [undefined];
  private readonly soldierSquad: (Squad | undefined)[] = [undefined];
  private readonly pending: Command[] = [];
  private readonly nameCount = new Map<string, number>();
  private nextSquadId = 1;
  private nextSoldierId = 1;
  private nextProjectileId = 1;
  private nextBuildingId = 1;
  private nextCityId = 1;
  private nextRouteId = 1;
  private readonly buildingById = new Map<number, Building>();
  private readonly cityById = new Map<number, City>();
  private readonly trapById = new Map<number, Trap>();
  private nextTrapId = 1;
  private readonly armyById = new Map<number, Army>();
  private readonly fieldworkById = new Map<number, Fieldwork>();
  private readonly objectiveById = new Map<number, Objective>();
  private readonly relicById = new Map<number, Relic>();
  private nextArmyId = 1;
  private nextFieldworkId = 1;
  private nextObjectiveId = 1;
  private nextRelicId = 1;
  private nextEventId = 1;

  constructor(map: MapData, options: WorldOptions) {
    this.map = map;
    this.players = options.players;
    this.rng = new Rng(options.seed);
    this.playerStates = options.players.map((p) => createPlayerState(p));
    this.territory = new Territory(map);
    this.rules = { ...DEFAULT_RULES, ...options.rules };
    this.vision = new Vision(map, options.players.length);
  }

  // ---- Milestone 5 and 7 lookups ----

  getArmy(id: number): Army | undefined {
    return this.armyById.get(id);
  }

  addArmy(a: Army): void {
    this.armies.push(a);
    this.armyById.set(a.id, a);
  }

  removeArmy(id: number): void {
    const a = this.armyById.get(id);
    if (a === undefined) return;
    this.armyById.delete(id);
    const i = this.armies.indexOf(a);
    if (i >= 0) this.armies.splice(i, 1);
  }

  newArmyId(): number {
    return this.nextArmyId++;
  }

  getFieldwork(id: number): Fieldwork | undefined {
    return this.fieldworkById.get(id);
  }

  addFieldwork(f: Fieldwork): void {
    this.fieldworks.push(f);
    this.fieldworkById.set(f.id, f);
  }

  removeFieldwork(id: number): void {
    const f = this.fieldworkById.get(id);
    if (f === undefined) return;
    this.fieldworkById.delete(id);
    const i = this.fieldworks.indexOf(f);
    if (i >= 0) this.fieldworks.splice(i, 1);
  }

  newFieldworkId(): number {
    return this.nextFieldworkId++;
  }

  getObjective(id: number): Objective | undefined {
    return this.objectiveById.get(id);
  }

  addObjective(o: Objective): void {
    this.objectives.push(o);
    this.objectiveById.set(o.id, o);
  }

  newObjectiveId(): number {
    return this.nextObjectiveId++;
  }

  getRelic(id: number): Relic | undefined {
    return this.relicById.get(id);
  }

  addRelic(r: Relic): void {
    this.relics.push(r);
    this.relicById.set(r.id, r);
  }

  newRelicId(): number {
    return this.nextRelicId++;
  }

  newEventId(): number {
    return this.nextEventId++;
  }

  getSquad(id: number): Squad | undefined {
    return this.squadById.get(id);
  }

  /** Soldier by id (also dead ones and those of destroyed squads), or undefined. */
  soldier(id: number): Soldier | undefined {
    return id > 0 ? this.soldierTable[id] : undefined;
  }

  /** The squad a soldier belongs to (it may already have left world.squads), or undefined. */
  squadOfSoldier(id: number): Squad | undefined {
    return id > 0 ? this.soldierSquad[id] : undefined;
  }

  /** Every soldier id is below this. */
  get soldierIdLimit(): number {
    return this.nextSoldierId;
  }

  /**
   * Guest worlds never step. A visible entity may arrive with any host id, disappear into fog,
   * then come back. Rebuild lookups from the received view without spawning simulation objects.
   */
  indexReplica(): void {
    this.pending.length = 0;
    this.recorder = null;
    this.soldierTable.length = this.soldierSquad.length = 1;
    this.squadById.clear();
    for (const sq of this.squads) {
      this.squadById.set(sq.id, sq);
      for (const soldier of sq.soldiers) {
        this.soldierTable[soldier.id] = soldier;
        this.soldierSquad[soldier.id] = sq;
      }
    }
    this.nextSoldierId = this.soldierTable.length;
    const rebuild = <T extends { id: number }>(list: T[], index: Map<number, T>): void => {
      index.clear();
      for (const item of list) index.set(item.id, item);
    };
    rebuild(this.buildings, this.buildingById);
    rebuild(this.cities, this.cityById);
    rebuild(this.traps, this.trapById);
    rebuild(this.armies, this.armyById);
    rebuild(this.fieldworks, this.fieldworkById);
    rebuild(this.objectives, this.objectiveById);
    rebuild(this.relics, this.relicById);
  }

  /** Ground height helper for callers that only hold the world. */
  groundY(x: number, z: number): number {
    return heightAt(this.map, x, z);
  }

  /** Walking surface height (bridge decks included). Use this to stand soldiers and markers. */
  surfaceY(x: number, z: number): number {
    return surfaceAt(this.map, x, z);
  }

  /** Economy state of a player. */
  player(id: number): PlayerState {
    return this.playerStates[id]!;
  }

  getBuilding(id: number): Building | undefined {
    return this.buildingById.get(id);
  }

  getCity(id: number): City | undefined {
    return this.cityById.get(id);
  }

  /** Register a new building (ids from newBuildingId). The economy module calls this. */
  addBuilding(b: Building): void {
    if (b.type === 'castra' && this.players[b.owner]?.nation === 'haudenosaunee') b.council ??= { wardens: [] };
    this.buildings.push(b);
    this.buildingById.set(b.id, b);
  }

  /** Remove a building from the world (razed and cleared). */
  removeBuilding(id: number): void {
    const i = this.buildings.findIndex((b) => b.id === id);
    if (i >= 0) this.buildings.splice(i, 1);
    this.buildingById.delete(id);
  }

  addCity(c: City): void {
    this.cities.push(c);
    this.cityById.set(c.id, c);
  }

  removeCity(id: number): void {
    const i = this.cities.findIndex((c) => c.id === id);
    if (i >= 0) this.cities.splice(i, 1);
    this.cityById.delete(id);
  }

  getTrap(id: number): Trap | undefined {
    return this.trapById.get(id);
  }

  addTrap(t: Trap): void {
    this.traps.push(t);
    this.trapById.set(t.id, t);
  }

  removeTrap(id: number): void {
    const t = this.trapById.get(id);
    if (t === undefined) return;
    this.trapById.delete(id);
    const i = this.traps.indexOf(t);
    if (i >= 0) this.traps.splice(i, 1);
  }

  newTrapId(): number {
    return this.nextTrapId++;
  }

  newBuildingId(): number {
    return this.nextBuildingId++;
  }

  newCityId(): number {
    return this.nextCityId++;
  }

  newRouteId(): number {
    return this.nextRouteId++;
  }

  /** A fresh projectile id. */
  newProjectileId(): number {
    return this.nextProjectileId++;
  }

  /** A new display name for one of `owner`'s squads of `type`: "1st Yari Ashigaru", "2nd ...". */
  squadName(owner: number, type: UnitTypeDef): string {
    const nameKey = `${owner}:${type.id}`;
    const nth = (this.nameCount.get(nameKey) ?? 0) + 1;
    this.nameCount.set(nameKey, nth);
    // A hero is one famous person: his own name, no number.
    if (type.special === 'hero') return type.name;
    return `${ordinal(nth)} ${type.name}`;
  }

  /** Create a squad in formation with its anchor at `pos`, facing `facing`; `count` soldiers (the type's squad size by default). */
  spawnSquad(owner: number, typeId: string, pos: Vec2, facing: number, count?: number): Squad {
    const type = getUnitType(typeId);
    const files = type.files;
    const layout = squadLayout(type, count ?? type.squadSize, files, 'tight');
    const s = Math.sin(facing);
    const c = Math.cos(facing);
    const soldiers: Soldier[] = layout.map((o, slot) => {
      const p = { x: pos.x + o.x * c + o.z * s, z: pos.z - o.x * s + o.z * c };
      return {
        id: this.nextSoldierId++,
        slot,
        alive: true,
        pos: p,
        prevPos: copy(p),
        facing,
        prevFacing: facing,
        speed: 0,
        gait: 'idle',
        stride: 0,
        wounds: 0,
        action: 'none',
        actionStart: 0,
        actionDur: 0,
        foe: -1,
        reload: 0,
        fatigue: 0,
        diedAt: -1,
      };
    });
    const squad: Squad = {
      id: this.nextSquadId++,
      owner,
      type,
      name: this.squadName(owner, type),
      soldiers,
      formation: 'tight',
      files,
      anchor: copy(pos),
      prevAnchor: copy(pos),
      facing,
      order: { kind: 'hold' },
      path: [],
      moving: false,
      // Civil units defend themselves but never go looking for a fight.
      stance: type.role === 'military' ? 'aggressive' : 'holdFire',
      stanceWish: null,
      retreating: false,
      suppression: 0,
      target: -1,
      engaged: false,
      charging: false,
      testudo: false,
      unsupplied: 0,
      supplyCut: 0,
      hurt: 0,
      kills: 0,
      rank: 0,
      gun:
        type.gun === null
          ? null
          : { pos: copy(pos), prevPos: copy(pos), facing, prevFacing: facing, deployed: true, setupLeft: 0, firedAt: -1 },
      destroyed: false,
      job: null,
      manualAt: -Infinity,
      queue: [],
      jobQueue: [],
      targetBuilding: -1,
      army: -1,
      garrison: -1,
      speedMult: 1,
      autoScout: false,
    };
    this.squads.push(squad);
    this.squadById.set(squad.id, squad);
    for (const so of soldiers) {
      this.soldierTable[so.id] = so;
      this.soldierSquad[so.id] = squad;
    }
    return squad;
  }

  /** Add one fresh soldier to a living squad at (x, z), facing `facing` (city refills). He walks to a slot. */
  addSoldier(sq: Squad, x: number, z: number, facing: number): Soldier {
    const p = { x, z };
    const so: Soldier = {
      id: this.nextSoldierId++,
      slot: aliveCount(sq),
      alive: true,
      pos: p,
      prevPos: copy(p),
      facing,
      prevFacing: facing,
      speed: 0,
      gait: 'idle',
      stride: 0,
      wounds: 0,
      action: 'none',
      actionStart: this.time,
      actionDur: 0,
      foe: -1,
      reload: 0,
      fatigue: 0,
      diedAt: -1,
    };
    sq.soldiers.push(so);
    this.soldierTable[so.id] = so;
    this.soldierSquad[so.id] = sq;
    return so;
  }

  /** Queue a command. It applies at the start of the next tick. */
  issue(cmd: Command): void {
    this.pending.push(cmd);
  }

  /** Advance the sim by one fixed tick. */
  step(dt: number = SIM_DT): void {
    this.events.trim(this.tick);
    const squads = this.squads;
    for (let q = 0; q < squads.length; q++) {
      const sq = squads[q]!;
      sq.prevAnchor.x = sq.anchor.x;
      sq.prevAnchor.z = sq.anchor.z;
      const soldiers = sq.soldiers;
      for (let i = 0; i < soldiers.length; i++) {
        const so = soldiers[i]!;
        so.prevPos.x = so.pos.x;
        so.prevPos.z = so.pos.z;
        so.prevFacing = so.facing;
      }
      const g = sq.gun;
      if (g !== null) {
        g.prevPos.x = g.pos.x;
        g.prevPos.z = g.pos.z;
        g.prevFacing = g.facing;
      }
    }
    const projectiles = this.projectiles;
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i]!;
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
    }
    if (this.pending.length > 0) {
      const cmds = this.pending.splice(0);
      for (const cmd of cmds) this.applyCommand(cmd);
    }
    const t0 = now();
    stepMovement(this, dt);
    // Shift queues (units/queue.ts): squads whose order just ended start the next one.
    stepOrderQueues(this);
    const t1 = now();
    // Squad abilities (sim/abilities, round 10b): timers, auto-cast and effect steps, before combat reads them.
    stepAbilities(this, dt);
    stepCombat(this, dt);
    const t2 = now();
    stepEconomy(this, dt);
    const t3 = now();
    stepCapture(this, dt);
    const t4 = now();
    stepForts(this, dt);
    const t5 = now();
    stepRetreats(this);
    stepArmies(this, dt);
    stepGenerals(this, dt);
    stepHeroes(this, dt);
    stepSignatures(this, dt);
    stepProjects(this, dt);
    stepTraditions(this, dt);
    stepNations(this, dt);
    stepGuards(this, dt);
    stepFieldworks(this, dt);
    stepScouts(this, dt);
    const t6 = now();
    this.vision.update(this, dt);
    stepAlerts(this, dt);
    const t7 = now();
    stepObjectives(this, dt);
    // Play-test round 11: dismissed soldiers fall, deleted buildings finish coming down (sim/demolish).
    stepDemolish(this);
    if (!this.replaying) stepAi(this, dt);
    stepHistory(this);
    this.timings.movement = t1 - t0;
    this.timings.combat = t2 - t1;
    this.timings.economy = t3 - t2;
    this.timings.capture = t4 - t3;
    this.timings.forts = t5 - t4;
    this.timings.armies = t6 - t5;
    this.timings.vision = t7 - t6;
    this.timings.objectives = now() - t7;
    this.removeDestroyed();
    this.tick++;
    this.time += dt;
  }

  /** Drop squads whose soldiers are all dead (their corpses stay in render). */
  private removeDestroyed(): void {
    let w = 0;
    const list = this.squads;
    for (let i = 0; i < list.length; i++) {
      const sq = list[i]!;
      if (sq.destroyed) {
        this.squadById.delete(sq.id);
        continue;
      }
      list[w++] = sq;
    }
    list.length = w;
  }

  private applyCommand(cmd: Command): void {
    // A record from before 2026-10-24 may hold the removed walk/run toggle: drop it, unrecorded.
    if ((cmd as { kind: string }).kind === 'setMoveMode') return;
    if (this.recorder !== null) {
      // Older saves must replay their instant Byzantine upgrades before accepting new timed ones.
      if (cmd.kind === 'improveDistrict' && !cmd.charter && !cmd.sich) cmd = { ...cmd, timed: true };
      this.recorder.push({ tick: this.tick, cmd });
    }
    // Refuse before touching a scout's path, a citizen's job or a Shift queue.
    if (atPeace(this) && (cmd.kind === 'attack' || cmd.kind === 'attackMove' ||
        cmd.kind === 'attackBuilding' || cmd.kind === 'attackFieldwork' || cmd.kind === 'disarmTrap')) {
      const owner = this.getSquad(cmd.squadIds[0]!)?.owner;
      if (owner !== undefined) this.events.push({ kind: 'refused', owner, reason: PEACE_REASON }, this.tick);
      return;
    }
    if (clearsAutoScout(cmd)) clearAutoScout(this, cmd.squadIds);
    switch (cmd.kind) {
      case 'setAutoScout':
        applyScoutCommand(this, cmd);
        return;
      case 'improveDistrict':
        applyEconomyCommand(this, cmd);
        return;
      case 'fortify':
      case 'upgradeWalls':
      case 'borderWall':
      case 'greatWall':
      case 'greatWallPolicy':
      case 'placeTrap':
      case 'rearmTrap':
      case 'setDrawbridge':
      case 'digDitch':
      case 'floodMoat':
      case 'upgradePiece':
        applyFortCommand(this, cmd);
        return;
      case 'rebuild':
      case 'lastBell':
        applyCaptureCommand(this, cmd);
        return;
      case 'createArmy':
      case 'disbandArmy':
      case 'armyAdd':
      case 'armyRemove':
      case 'armyOrder':
      case 'attackArea':
      case 'sendAllArmies':
      case 'armySettings':
      case 'retreat':
        applyArmyCommand(this, cmd);
        return;
      case 'generalSkill':
        applyGeneralCommand(this, cmd);
        return;
      case 'ability':
        applyAbilityCommand(this, cmd);
        return;
      case 'heroAbility':
        applyHeroCommand(this, cmd);
        return;
      case 'tradition':
        applyTradition(this, cmd);
        return;
      case 'districtProject':
        applyProject(this, cmd);
        return;
      case 'mexicaLevy':
        applyLevy(this, cmd);
        return;
      case 'signaturePower':
        applySignatureCommand(this, cmd);
        return;
      case 'buyGuards':
        applyGuardCommand(this, cmd);
        return;
      case 'deleteBuilding':
      case 'deleteSquads':
        applyDeleteCommand(this, cmd);
        return;
      case 'digIn':
      case 'disarmTrap':
      case 'ringBell':
        // Squads told to dig in leave an Attack Area of theirs (armies/groups.ts).
        if (cmd.kind === 'digIn') leaveAreaGroups(this, this.resolve(cmd.squadIds));
        applyFieldworkCommand(this, cmd);
        return;
      case 'moveCamp':
        orderMigration(this, cmd);
        return;
      case 'freeCity':
      case 'bribe':
      case 'exploreRuin':
      case 'pickRelic':
      case 'houseRelic':
      case 'hireMercenaries':
      case 'thieves':
        applyObjectiveCommand(this, cmd);
        return;
    }
    if (!('squadIds' in cmd) || cmd.kind === 'build' || cmd.kind === 'work' || cmd.kind === 'workRare') {
      applyEconomyCommand(this, cmd);
      return;
    }
    // The Great Tent's wagon of the match start goes where it is told (nations/migration.ts).
    if (cmd.kind === 'move') steerCamp(this, cmd.squadIds, cmd.target);
    else if (cmd.kind === 'stop') steerCamp(this, cmd.squadIds);
    // A retreating squad ignores every squad order, stance included (GDD 10.3).
    const squads = this.resolve(cmd.squadIds);
    // Guard animals (sim/guards) stay on their city's leash: their orders are clamped there or dropped.
    takeGuards(this, squads, cmd);
    if (squads.length === 0) return;
    // A direct order ends the army's standing order for the squads it names (armies/manual.ts).
    endArmyOrders(this, squads, cmd);
    // A general never charges: in a hand-ordered attack he follows his group from behind (generals/follow.ts).
    if (cmd.kind === 'attack' || cmd.kind === 'attackMove' || cmd.kind === 'attackBuilding' || cmd.kind === 'attackFieldwork') {
      takeGenerals(this, squads, cmd);
      if (squads.length === 0) return;
    }
    // Shift held (units/queue.ts): add to each squad's order queue; an idle squad starts it now.
    if ('queue' in cmd && cmd.queue === true) {
      if (cmd.kind === 'move' || cmd.kind === 'attackMove') {
        queueMove(this, squads, cmd, cmd.kind === 'attackMove');
        return;
      }
      if (cmd.kind === 'attack') {
        queueAttack(this, squads, cmd.target);
        return;
      }
      if (cmd.kind === 'attackBuilding') {
        queueAttackBuilding(this, squads, cmd.target);
        return;
      }
    }
    // Any other squad order replaces both queues (stance and formation keep them).
    if (cmd.kind !== 'setFormation' && cmd.kind !== 'setStance') {
      for (const sq of squads) {
        // An attack move leaves civil units alone.
        if (cmd.kind === 'attackMove' && sq.type.role !== 'military') continue;
        sq.queue.length = 0;
        sq.jobQueue.length = 0;
      }
    }
    switch (cmd.kind) {
      case 'move':
        // A direct move takes civil units off their job; the Economy Governor (and an army, milestone 5)
        // leaves the squad alone for a while.
        for (const sq of squads) {
          sq.job = null;
          sq.manualAt = this.time;
        }
        releaseCombat(this, squads, true);
        orderMove(this.map.nav, squads, cmd);
        break;
      case 'stop':
        for (const sq of squads) sq.manualAt = this.time;
        releaseCombat(this, squads, true);
        for (const sq of squads) orderStop(sq);
        break;
      case 'attackMove': {
        // Attack move (sim/combat/sweep.ts): military squads only; like a move it holds off an army.
        const mil = squads.filter((sq) => sq.type.role === 'military');
        for (const sq of mil) sq.manualAt = this.time;
        releaseCombat(this, mil);
        orderAttackMove(this, mil, cmd);
        break;
      }
      case 'setFormation':
        for (const sq of squads) orderFormation(sq, cmd.formation);
        break;
      case 'attack':
        // Like a move, a direct attack order takes civil units off their job (and holds off an army).
        for (const sq of squads) {
          sq.manualAt = this.time;
          if (sq.type.role !== 'military') sq.job = null;
        }
        // Round 10b: a general his guard screens cannot be attacked; the order goes at the guard.
        guardNote(this, squads, cmd.target);
        orderAttackNow(this, squads, cmd.target);
        break;
      case 'attackBuilding':
        for (const sq of squads) {
          sq.manualAt = this.time;
          if (sq.type.role !== 'military') sq.job = null;
        }
        orderAttackBuilding(this, squads, cmd.target);
        break;
      case 'attackFieldwork':
        for (const sq of squads) sq.manualAt = this.time;
        orderAttackFieldwork(this, squads, cmd.fieldwork);
        break;
      case 'manWall': {
        // Ranged foot can post on all friendly walls. The Great Wall also carries melee infantry.
        const men = squads.filter((sq) => wallRefusal(this, sq, cmd.building) === null);
        for (const sq of men) sq.manualAt = this.time;
        releaseCombat(this, men);
        orderManWall(this, men, cmd.building);
        break;
      }
      case 'setStance':
        chooseStance(this, squads, cmd.stance);
        break;
    }
  }

  /** Existing squads for a list of ids, without duplicates. Unknown ids, retreating squads and visiting merchants are ignored. */
  private resolve(ids: readonly number[]): Squad[] {
    const out: Squad[] = [];
    for (const id of ids) {
      const sq = this.squadById.get(id);
      if (sq === undefined || sq.destroyed || out.includes(sq)) continue;
      if (sq.retreating || sq.migrationCity !== undefined || sq.guest === true) continue;
      out.push(sq);
    }
    return out;
  }
}
