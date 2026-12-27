// Mouse and keyboard: selection, orders, hotkeys (docs/TECH.md sections 13, 22.5, 23.4, 24.7 and 26.6).
// Camera pan, rotate and zoom live in RTSCamera; this handles the left and right buttons, the order keys,
// building and trap picking, work orders, rally points, attacks on enemy structures, building and trap
// placement, the Fortify ghost and the idle citizen keys. Milestone 5: the target tools (army orders, Dig
// In, Disarm), fog-aware picking (enemies in fog and sheltered citizens cannot be picked), and the GDD 17
// hotkeys (Ctrl + A military, comma idle military, Backspace last alert, Home cycles cities, armies as
// control groups). Milestone 7: objectives are selectable, and right clicks send scouts into ruins and
// priests to relics and temples. Last round (TECH 30): a right click on an enemy field work sends the
// selected siege engines and field guns at it once the sim takes that order (fieldworkPick.ts). Fix round
// (TECH 31): rare sites are selectable, and a right click on one sends the selected merchants to work it
// (the trade cursor shows over it); the rest of the selection moves as usual (rarePick.ts).
// Play-test round: a box drag prefers army kinds over civil units (squadQueries.armyFirst). Play-test round 1
// (TECH 32): the Attack Move tool (R or the squad button; a left click on the ground, right click cancels),
// and a forgiving right-click attack pick (ATTACK_PICK_PX around a soldier; an exact hit beats a building,
// a near miss loses to a building that takes the click).

import * as THREE from 'three';
import type { Vec2 } from '../core/math';
import { RETREATING } from '../data/armies';
import { BUILDINGS } from '../data/buildings';
import { isTypingTarget, type RTSCamera } from '../render/camera/RTSCamera';
import type { BuildingRenderer } from '../render/buildings/BuildingRenderer';
import type { Markers } from '../render/Markers';
import { screenToGround } from '../render/pick';
import { hostile } from '../sim/cities';
import { hitChanceLabel } from '../sim/combat';
import { ladderExit } from '../sim/combat/ladders';
import { siegeOf } from '../sim/combat/siegeState';
import { isHeavy } from '../sim/nav/heavy';
import { greatWallOf } from '../sim/forts/greatWall';
import type { FortPlan } from '../sim/forts';
import { GREAT_WALL } from '../data/wonders';
import { testudoNeedsGeneral } from '../sim/combat/testudo';
import { objectiveAt } from '../sim/objectives';
import { isTarget } from '../sim/structures';
import { planGroupMove, type GroupSlot } from '../sim/units/formation';
import { planQueuedMove } from '../sim/units/queue';
import type { World } from '../sim/World';
import type { Building, Command, SimEvent, Squad, Stance } from '../sim/types';
import { HitChanceTip } from '../ui/HitChanceTip';
import { CursorNote } from '../ui/CursorNote';
import type { PausedProduction } from '../ui/pausedProduction';
import { CommandFeedback } from '../ui/CommandFeedback';
import { depositTipText } from '../ui/depositText';
import { depositIndexAt, seenMineOwner } from '../sim/cities/deposits';
import {
  carriesRelic,
  idleMilitaryIds,
  militaryIds,
  nextCity,
  relicAt,
  relicInTemple,
} from './armyTargets';
import { visibleBuilding } from './visibleBuilding';
import { approachPoint, pickBuildingOnRay } from './buildingPick';
import { acceptsWorker, idleIds, nextInCycle } from './civilQueries';
import { CITYFORT_CONSTRUCTION, cityfortSite } from '../sim/cities/urban';
import { ATTACK_MOVE_REFUSAL, attackMoveCommand, attackMoves, firstRanged, holdFireToggle, manWallOrder, nextStance, shownStance, toggleAttackMove } from './combatOrders';
import { anyShootsWorks, attackFieldworkCommand, enemyFieldworkAt, FIELDWORK_ORDERS, shootsWorks } from './fieldworkPick';
import { routeKey } from './hotkeys';
import { PlacementMode } from './PlacementMode';
import { anyMerchant, isMerchant, onlyMerchants, rareAt, rareSite, TRADE_CURSOR, workRareCommand } from './rarePick';
import { ScreenProjector } from './ScreenProjector';
import type { Selection } from './Selection';
import { SelectionBox } from './SelectionBox';
import { ToolMode } from './ToolMode';
import { TrapPlacement } from './TrapPlacement';
import { trapAt } from './trapPick';
import {
  armyFirst,
  groupCentre,
  hasAlive,
  pickEnemySquad,
  pickSquad,
  squadsInRect,
  squadsOfTypeOnScreen,
  type SquadFilter,
} from './squadQueries';

export interface InputDeps {
  production: PausedProduction;
  /** The canvas that receives mouse input. */
  dom: HTMLElement;
  /** Overlay element for DOM visuals such as the selection box. */
  overlay: HTMLElement;
  world: World;
  camera: RTSCamera;
  selection: Selection;
  markers: Markers;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  /** Building placement ghost and selection outline (milestone 3). */
  buildings: BuildingRenderer;
}

/** Left button travel (px) before a press becomes a box drag. */
const BOX_DRAG_PX = 8;
/** Right button travel (px) before a press becomes a facing drag. */
const ORDER_DRAG_PX = 8;
/** Keep a direct hit on a building easy, with extra tolerance for a unit on open ground. */
const DIRECT_PX = 14;
const PICK_PX = 23;
/** Pick radius around a squad centre when strategic icons show (px). */
const ICON_PICK_PX = 26;
/** Right-click attack pick radius around a projected enemy soldier (px): wider than selection, so a near miss attacks. */
const ATTACK_PICK_PX = 28;
/** Right-click attack pick radius around an enemy squad badge when strategic icons show (px). */
const ATTACK_ICON_PX = 30;
/** Two clicks within this time and distance make a double click. */
const DOUBLE_CLICK_MS = 320;
const DOUBLE_CLICK_PX = 6;
/** Two taps of the same group key within this time jump the camera to the group. */
const GROUP_DOUBLE_TAP_MS = 350;
/** A drag line shorter than this (m) counts as a plain click move. */
const MIN_DRAG_FRONTAGE = 0.5;
/** Preview refresh threshold for the drag end point (m). */
const PREVIEW_EPS = 0.05;
/** Hover re-pick interval while the cursor rests (s). A moving cursor re-picks every frame. */
const HOVER_INTERVAL = 1 / 30;
/** Canvas cursor over an enemy (squad or structure) the selection can attack. */
const ATTACK_CURSOR = 'crosshair';
/** A right click on an enemy building moves the selection this far outside its footprint (m). */
const APPROACH_MARGIN = 4;
/** Canvas cursor over an own building the selected civil units can work at. */
const WORK_CURSOR = 'pointer';
/** Canvas cursor while placing a building (the ghost is the feedback). */
const PLACE_CURSOR = 'default';
/** Canvas cursor while a target tool waits for its pick. */
const TOOL_CURSOR = 'crosshair';
/** Objectives pick within their site grown by this (m). */
const OBJECTIVE_PICK_PAD = 2;

const BTN_LEFT = 1;
const BTN_RIGHT = 2;

/** True when a building type trains anything (and so has a rally point). */
function trains(b: Building): boolean {
  const def = BUILDINGS[b.type];
  return !!b.service?.startsWith('mo_') || def.trainsLines.length > 0 || def.trainsRoles.length > 0;
}

export class InputController {
  private readonly deps: InputDeps;
  private readonly proj = new ScreenProjector();
  private readonly box: SelectionBox;
  private alpha = 1;

  /** Left and right button bits currently held, as seen by this controller. */
  private buttons = 0;
  /** Pointer in canvas pixels, and the canvas size. */
  private px = 0;
  private py = 0;
  private viewW = 1;
  private viewH = 1;

  private leftDown = false;
  private pressedUnit = -1;
  private leftIgnored = false;
  private leftDrag = false;
  private leftX0 = 0;
  private leftY0 = 0;
  /** A left press that places a building instead of selecting. */
  private leftPlacing = false;

  private rightDown = false;
  private rightIgnored = false;
  private rightDrag = false;
  private rightX0 = 0;
  private rightY0 = 0;
  private readonly rightA = new THREE.Vector3();
  private rightAValid = false;
  private readonly rightB = new THREE.Vector3();
  private rightBValid = false;
  private previewDirty = false;
  /** Shift is held (TECH 32: right-click orders and placements go into the queue). */
  private shiftHeld = false;
  private previewRefreshTick = -1;
  private readonly hit = new THREE.Vector3();

  private lastClickTime = -Infinity;
  private lastClickX = 0;
  private lastClickY = 0;
  private lastClickSquad = -1;
  private lastGroupKey = 0;
  private lastGroupTime = -Infinity;

  private readonly centre: Vec2 = { x: 0, z: 0 };
  /** Buttons pressed off the canvas (HUD, minimap). Ignored until released. */
  private foreign = 0;

  /** Enemy squad under the cursor when the right button went down (a click on it attacks), or -1. */
  private rightEnemy = -1;
  /** Building under the cursor when the right button went down (and no enemy squad), or -1. */
  private rightBuilding = -1;
  /** Ground point under the press, for moves toward an enemy building. */
  private readonly approach: Vec2 = { x: 0, z: 0 };

  /** Hover: pointer over the canvas, its viewport position, and the attackable enemy under it (-1 none). */
  private hoverInside = false;
  private clientX = 0;
  private clientY = 0;
  private hoverMoved = false;
  private hoverAge = 0;
  private hoverTarget = -1;
  private cursor = '';
  private readonly tip: HitChanceTip;
  /** Hover note over an explored deposit (TECH 32), and the deposit and seen mine owner its text is for. */
  private readonly depositNote: CursorNote;
  private noteDeposit = -1;
  private noteOwner = -2;

  private readonly placement: PlacementMode;
  private readonly trapPlacement: TrapPlacement;
  private readonly tool: ToolMode;
  private readonly commandFeedback: CommandFeedback;
  /** A left press that a target tool takes. */
  private leftTool = false;
  /** Fortify ghost version last sent to the building renderer. */
  private fortGhostVersion = 0;
  private pendingWall?: { worker: number; until: number };
  private wallPreview?: FortPlan;
  private wallPreviewKey = '';
  /**
   * Buildings the human player may pick: own and allied ones, and enemy ones seen (enemy buildings stay as
   * last seen, TECH 24.5); enemy forts hidden in a forest (GDD 8.9) are not there for the cursor.
   */
  private readonly pickable = (b: Building): boolean => {
    const { world, humanPlayer } = this.deps;
    if (b.owner === humanPlayer || !hostile(world, humanPlayer, b.owner)) return true;
    return !b.concealed && world.vision.buildingSeen(humanPlayer, b);
  };
  /** Squads a click may select: own and allied ones not sheltered in a Town Hall, enemies the human sees. */
  private readonly selectable: SquadFilter = (sq) => {
    if (sq.garrison >= 0) return false;
    const { world, humanPlayer } = this.deps;
    return (sq.guest !== true && !hostile(world, humanPlayer, sq.owner)) || world.vision.squadVisible(humanPlayer, sq);
  };
  /** Squads the selection may attack: hostile, seen and not sheltered. */
  private readonly attackable: SquadFilter = (sq) => {
    if (sq.garrison >= 0) return false;
    const { world, humanPlayer } = this.deps;
    return hostile(world, humanPlayer, sq.owner) && world.vision.squadVisible(humanPlayer, sq);
  };
  /** Own squads not sheltered (box select, double click). */
  private readonly ownPickable: SquadFilter = (sq) => sq.garrison < 0 && sq.guest !== true;
  /** Cursor ray (camera to the pixel), filled by rayAt(). */
  private readonly rayO = new THREE.Vector3();
  private readonly rayD = new THREE.Vector3();
  /** Last idle citizen the period key jumped to, and the last idle military squad the comma key did. */
  private lastIdle = -1;
  private lastIdleMilitary = -1;
  /** Last city Home jumped to. */
  private lastCity = -1;
  private readonly idleScratch: number[] = [];
  /** Ground point under the cursor this frame, for the target tool (null off the map). */
  private readonly toolGround: Vec2 = { x: 0, z: 0 };
  /** Selected building outline sent to the renderer: one id, or none. */
  private readonly outlineIds: number[] = [];
  private outlineShown = -1;

  /** A selected foreign squad the human may no longer see, found by visitForeign (-1 none). */
  private hiddenForeign = -1;
  private readonly visitForeign = (id: number): void => {
    const sq = this.deps.world.getSquad(id);
    if (sq && sq.owner !== this.deps.humanPlayer && !this.selectable(sq)) this.hiddenForeign = id;
  };

  /** Own selected squads, refilled in place (no per-frame array). */
  private readonly ownScratch: Squad[] = [];
  private readonly visitOwn = (id: number): void => {
    const sq = this.deps.world.getSquad(id);
    if (sq && sq.owner === this.deps.humanPlayer && !sq.retreating) this.ownScratch.push(sq);
  };
  /** performance.now() of the last "retreating, no orders" toast. */
  private retreatToastAt = -Infinity;

  /** Last sim event handled, and whether a selected squad was destroyed since. */
  private eventSeq: number;
  private lostSelected = false;
  private readonly onEvent = (e: SimEvent): void => {
    this.commandFeedback.handle(e);
    if (e.kind === 'squadDestroyed' && this.deps.selection.has(e.squad)) this.lostSelected = true;
  };
  private readonly squadExists = (id: number): boolean => this.deps.world.getSquad(id) !== undefined;
  /** A razed building stays selected while its foundation stands (its card says how to rebuild). */
  private readonly buildingExists = (id: number): boolean => this.deps.world.getBuilding(id) !== undefined;
  private readonly trapExists = (id: number): boolean => this.deps.world.getTrap(id) !== undefined;
  private readonly rareExists = (id: number): boolean => rareSite(this.deps.world, id) !== undefined;

  constructor(deps: InputDeps) {
    this.deps = deps;
    this.box = new SelectionBox(deps.overlay);
    this.tip = new HitChanceTip(deps.overlay);
    this.depositNote = new CursorNote(deps.overlay, 'hint');
    this.commandFeedback = new CommandFeedback(deps.overlay, deps.world, deps.camera, deps.humanPlayer, text => deps.selection.ui.toast(text, 'good'));
    const { world, selection, markers } = deps;
    this.placement = new PlacementMode({
      production: deps.production,
      world,
      player: deps.humanPlayer,
      buildings: deps.buildings,
      camera: deps.camera,
      selection,
      issue: deps.issue,
      overlay: deps.overlay,
    });
    this.trapPlacement = new TrapPlacement({
      world,
      player: deps.humanPlayer,
      buildings: deps.buildings,
      issue: deps.issue,
      overlay: deps.overlay,
    });
    this.tool = new ToolMode({
      world,
      player: deps.humanPlayer,
      camera: deps.camera,
      selection,
      issue: deps.issue,
      overlay: deps.overlay,
      squadAt: (px, py) => {
        this.beginProjection();
        const iconR = this.deps.camera.strategicT > 0.5 ? ICON_PICK_PX : 0;
        const sq = pickSquad(world, this.proj, this.alpha, px, py, PICK_PX, iconR, this.selectable);
        return sq && sq.owner === this.deps.humanPlayer ? sq : null;
      },
      buildingAt: (px, py) => this.buildingAt(px, py),
      attackMoveAt: (px, py, g) => this.attackMoveAt(px, py, g),
      showRally: (building, x, z) => markers.showRally(building, x, z),
      armyIssued: (army, order, point) => this.commandFeedback.expect(army, order, point),
    });
    selection.ui.setToolPicker((x, z, button) => this.tool.pickPoint(x, z, button));
    this.eventSeq = world.events.lastSeq;
    selection.setExistsCheck(this.squadExists);
    selection.onChange(() => {
      this.previewDirty = true;
      this.hoverMoved = true;
      this.syncOutline();
    });
    markers.setCamera(deps.camera.camera);
    markers.setHumanPlayer(deps.humanPlayer);
    this.bind();
  }

  /** Enemy squad under the cursor that the selection can attack right now, or -1. */
  get hoveredEnemy(): number {
    return this.hoverTarget;
  }

  /** True while a building or a trap is being placed. */
  get placing(): boolean {
    return this.placement.active || this.trapPlacement.active;
  }

  /** True while a target tool (army order, Dig In, Disarm) waits for its pick. */
  get picking(): boolean {
    return this.tool.active;
  }

  dispose(): void {
    this.commandFeedback.dispose();
  }

  /**
   * Per-frame work: drops destroyed squads and buildings, runs building placement, keeps the right-drag
   * preview live, tracks the hover target.
   */
  update(dt: number, alpha: number): void {
    this.alpha = alpha;
    this.readEvents();
    this.deps.selection.syncArmy(this.armySquads);
    this.commandFeedback.update(dt);
    this.dropHiddenForeign();
    this.deps.selection.pruneBuilding(this.buildingExists);
    this.deps.selection.pruneTrap(this.trapExists);
    this.deps.selection.pruneRare(this.rareExists);
    this.updatePlacement(dt);
    this.updateTrapPlacement(dt);
    this.updateWallPreview();
    this.syncFortGhost();
    this.updateTool();
    if (this.rightDown && this.rightDrag && !this.rightIgnored) {
      if (this.previewRefreshTick >= 0 && this.deps.world.tick >= this.previewRefreshTick) {
        this.previewRefreshTick = -1;
        this.previewDirty = true;
      }
      this.updateDragPreview();
    }
    this.updateHover(dt);
  }

  /** Destroyed squads leave the selection (and control groups) at once, not at the next periodic prune. */
  private readEvents(): void {
    const events = this.deps.world.events;
    if (events.lastSeq === this.eventSeq) return;
    this.eventSeq = events.forEachSince(this.eventSeq, this.onEvent);
    if (this.lostSelected) {
      this.lostSelected = false;
      this.deps.selection.prune(this.squadExists);
    }
  }

  /**
   * A selected enemy (or allied) squad that went into the fog or into shelter leaves the selection, so its
   * card and selection ring never follow what the human cannot see. Foreign squads are selected alone.
   */
  private dropHiddenForeign(): void {
    const sel = this.deps.selection;
    if (sel.size !== 1) return;
    this.hiddenForeign = -1;
    sel.selected.forEach(this.visitForeign);
    if (this.hiddenForeign >= 0) sel.remove([this.hiddenForeign]);
  }

  // ---- Target tools ----

  /** Follow UiState.tool, and keep its cursor hint and ground preview under the cursor. */
  private updateTool(): void {
    this.tool.sync();
    if (!this.tool.active) {
      this.tool.update(null, 0, 0, false);
      return;
    }
    // The ground under the cursor while it is over the map (null over the HUD or off the map).
    const g = this.hoverInside && this.pickAt(this.px, this.py, this.hit) ? this.groundOf(this.hit) : null;
    if (this.leftDown && this.leftTool) this.tool.drag(g);
    this.tool.update(g, this.clientX, this.clientY, this.hoverInside);
  }

  /** The ground point of a pick as a reused Vec2. */
  private groundOf(v: THREE.Vector3): Vec2 {
    this.toolGround.x = v.x;
    this.toolGround.z = v.z;
    return this.toolGround;
  }

  // ---- Building placement ----

  /** Follow the UI placing state, and move the ghost to the ground under the cursor. */
  private updatePlacement(dt: number): void {
    const ui = this.deps.selection.ui;
    const want = ui.placing;
    if (want !== this.placement.current || (want === 'wonder' && ui.placingVariant !== this.placement.variant)) {
      if (want === null) this.placement.end();
      else this.placement.begin(want, ui.placingVariant);
    }
    if (!this.placement.active) return;
    // Placing needs citizens: losing them all (deaths, a new selection) ends it.
    if (this.placement.citizens().length === 0) {
      ui.setPlacing(null);
      this.placement.end();
      return;
    }
    // The camera may pan under a still cursor, so the ground point is picked every frame.
    const hit = this.hoverInside && this.pickAt(this.px, this.py, this.hit) ? this.hit : null;
    this.placement.update(dt, hit, this.clientX, this.clientY);
  }

  /** Follow the UI trap placing state, and move the trap ghost with the cursor (onto a gate or tower when needed). */
  private updateTrapPlacement(dt: number): void {
    const ui = this.deps.selection.ui;
    const want = ui.placingTrap;
    if (want !== this.trapPlacement.current) {
      if (want === null) this.trapPlacement.end();
      else this.trapPlacement.begin(want);
    }
    if (!this.trapPlacement.active) return;
    const hit = this.hoverInside && this.pickAt(this.px, this.py, this.hit) ? this.hit : null;
    const under = this.hoverInside && this.trapPlacement.needsHost ? this.buildingAt(this.px, this.py) : null;
    this.trapPlacement.update(dt, hit, under, this.clientX, this.clientY);
  }

  /** Select the first commissioned tower when the host confirms the order.
   * Keep the unpaid part visible, without replacing any other placement tool. */
  private updateWallPreview(): void {
    const { world, selection, humanPlayer, camera } = this.deps;
    const p = greatWallOf(world,humanPlayer);
    if (this.pendingWall) {
      if (!selection.has(this.pendingWall.worker) || world.time > this.pendingWall.until) this.pendingWall = undefined;
      else if (p?.pieces.length) {
        if (p.heading !== undefined) selection.selectBuilding(p.pieces[0]!.id);
        this.pendingWall = undefined;
      }
    }
    const b = world.getBuilding(selection.building);
    const ui = selection.ui;
    if (!p || p.heading === undefined || p.next >= p.sections.length || b?.owner !== humanPlayer ||
        b.fort?.greatWall === undefined || this.placement.active || this.trapPlacement.active) {
      if (this.wallPreview) {
        if (ui.fortGhost === this.wallPreview) ui.setFortGhost(null,false);
        if (!this.placement.active) camera.lockKeyRotate(false);
        this.wallPreview = undefined;
        this.wallPreviewKey = '';
      }
      return;
    }
    const key = p.next+'|'+p.revision;
    if (key !== this.wallPreviewKey) {
      this.wallPreviewKey = key;
      camera.lockKeyRotate(true);
      const pieces = p.sections.slice(p.next).flatMap(s => s.pieces);
      this.wallPreview = { city:-1, owner:humanPlayer, layout:'tight', era:2, pieces, cost:{},
        wallLength:pieces.reduce((n,d) => n+d.w,0), gates:0, towers:0, buildTime:0 };
      ui.setFortGhost(this.wallPreview,true);
    }
  }

  /** Forward the Fortify ghost (a hovered Fortify button) to the building renderer when it changes. */
  private syncFortGhost(): void {
    const ui = this.deps.selection.ui;
    if (ui.fortGhostVersion === this.fortGhostVersion) return;
    this.fortGhostVersion = ui.fortGhostVersion;
    this.deps.buildings.setFortGhost(ui.fortGhost, ui.fortGhostValid);
  }

  /**
   * Left click while placing: place, and keep placing with Shift. With Shift the next site also goes
   * into the job queue of citizens busy building (TECH 32).
   */
  private placeClick(shift: boolean): void {
    if (this.trapPlacement.active) {
      if (this.trapPlacement.place() && !shift) this.deps.selection.ui.setPlacingTrap(null);
      return;
    }
    // A key turn or a quick click can arrive between animation frames.
    this.updatePlacement(0);
    if (!this.placement.place(shift)) return;
    if (this.placement.variant === GREAT_WALL.id) {
      this.pendingWall = {worker:this.deps.selection.ids()[0]!,until:this.deps.world.time+5};
    }
    if (!shift && !this.placement.keepsPlacing()) this.deps.selection.ui.setPlacing(null);
  }

  /** Tell the building renderer which building to outline. */
  private syncOutline(): void {
    const id = this.deps.selection.building;
    if (id === this.outlineShown) return;
    this.outlineShown = id;
    this.outlineIds.length = 0;
    if (id >= 0) this.outlineIds.push(id);
    this.deps.buildings.setSelected(this.outlineIds);
  }

  // ---- Event wiring ----

  private bind(): void {
    const dom = this.deps.dom;
    const onPointer = (e: PointerEvent): void => this.onPointer(e);
    dom.addEventListener('pointerdown', onPointer);
    dom.addEventListener('pointermove', onPointer);
    dom.addEventListener('pointerup', onPointer);
    dom.addEventListener('pointercancel', () => this.cancelAll());
    dom.addEventListener('lostpointercapture', () => {
      if (this.buttons !== 0) this.cancelAll();
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerleave', () => {
      this.hoverInside = false;
    });
    window.addEventListener('keydown', (e) => {
      this.setShift(e.shiftKey);
      this.onKeyDown(e);
    });
    window.addEventListener('keyup', (e) => {
      this.setShift(e.shiftKey);
      // Stop a lone Alt from focusing the browser menu bar.
      if (e.code === 'AltLeft' || e.code === 'AltRight') e.preventDefault();
    });
    window.addEventListener('blur', () => {
      this.setShift(false);
      this.hoverInside = false;
      this.cancelAll();
    });
  }

  /** Track Shift; a change redraws the right-drag preview (queued slots plan from the chain ends). */
  private setShift(on: boolean): void {
    if (on === this.shiftHeld) return;
    this.shiftHeld = on;
    this.previewDirty = true;
  }

  private onPointer(e: PointerEvent): void {
    this.setShift(e.shiftKey);
    const rect = this.deps.dom.getBoundingClientRect();
    this.px = e.clientX - rect.left;
    this.py = e.clientY - rect.top;
    this.viewW = Math.max(1, rect.width);
    this.viewH = Math.max(1, rect.height);
    this.clientX = e.clientX;
    this.clientY = e.clientY;
    // A captured drag reports moves from outside the canvas too: only count the pointer as inside when it is.
    this.hoverInside = this.px >= 0 && this.py >= 0 && this.px < this.viewW && this.py < this.viewH;
    this.hoverMoved = true;
    this.tip.move(e.clientX, e.clientY);
    this.depositNote.move(e.clientX, e.clientY);

    // Diff the button mask: chorded presses arrive as pointermove, not pointerdown.
    // A press that began off the canvas (HUD, minimap) and slid onto it is foreign: ignore it until released.
    const raw = e.buttons & (BTN_LEFT | BTN_RIGHT);
    this.foreign &= raw;
    const fresh = raw & ~this.buttons & ~this.foreign;
    if (fresh !== 0 && e.type !== 'pointerdown' && !this.deps.dom.hasPointerCapture(e.pointerId)) {
      this.foreign |= fresh;
    }
    const now = raw & ~this.foreign;
    const changed = now ^ this.buttons;
    this.buttons = now;
    if (now !== 0 && !this.deps.dom.hasPointerCapture(e.pointerId)) {
      try {
        this.deps.dom.setPointerCapture(e.pointerId);
      } catch {
        // The pointer may already be gone; the drag still works while it stays over the canvas.
      }
    }
    if (changed & BTN_LEFT) {
      if (now & BTN_LEFT) this.leftPress();
      else this.leftRelease(e.shiftKey);
    }
    if (changed & BTN_RIGHT) {
      if (now & BTN_RIGHT) this.rightPress();
      else this.rightRelease();
    }
    this.onMove();
  }

  private onMove(): void {
    if (this.leftDown && !this.leftIgnored) {
      if (!this.leftDrag && Math.hypot(this.px - this.leftX0, this.py - this.leftY0) > BOX_DRAG_PX) {
        this.leftDrag = true;
      }
      if (this.leftDrag) this.box.show(this.deps.dom, this.leftX0, this.leftY0, this.px, this.py);
    }
    if (
      this.rightDown &&
      !this.rightIgnored &&
      !this.rightDrag &&
      this.rightAValid &&
      Math.hypot(this.px - this.rightX0, this.py - this.rightY0) > ORDER_DRAG_PX &&
      this.fillOwnSelected().length > 0
    ) {
      this.rightDrag = true;
      this.rightBValid = false;
      this.previewDirty = true;
    }
  }

  // ---- Left button: selection ----

  private leftPress(): void {
    this.leftDown = true;
    this.leftDrag = false;
    this.leftX0 = this.px;
    this.leftY0 = this.py;
    // Pressing left during a right drag cancels both.
    this.leftIgnored = this.rightDown;
    if (this.rightDown) this.cancelRight();
    // A target tool takes the press (its click or drag picks the target) and never starts a box.
    this.tool.sync();
    this.leftTool = !this.leftIgnored && this.tool.active;
    // Add to army and Remove from army (play-test round 10) pick squads with a click or a selection box.
    if (this.leftTool && this.tool.boxes) return;
    if (this.leftTool) {
      this.leftIgnored = true;
      this.tool.press(this.pickAt(this.px, this.py, this.hit) ? this.groundOf(this.hit) : null);
      return;
    }
    // While placing, the left button places (on release) and never starts a box.
    this.leftPlacing = !this.leftIgnored && this.placing;
    if (this.leftPlacing) this.leftIgnored = true;
    // Resolve a moving target at press time. A subsequent box drag discards this pick.
    this.pressedUnit = this.leftIgnored ? -1 : (this.unitUnderPointer()?.id ?? -1);
  }

  private leftRelease(shift: boolean): void {
    const wasDrag = this.leftDrag;
    const ignored = this.leftIgnored;
    const placing = this.leftPlacing;
    const tool = this.leftTool;
    this.leftDown = false;
    this.leftDrag = false;
    this.leftIgnored = false;
    this.leftPlacing = false;
    this.leftTool = false;
    this.box.hide();
    if (tool && this.tool.boxes) {
      if (ignored) return;
      if (wasDrag) {
        this.beginProjection();
        this.tool.pickBox(squadsInRect(this.deps.world, this.proj, this.alpha, this.deps.humanPlayer, this.leftX0, this.leftY0, this.px, this.py, this.ownPickable), shift);
      } else {
        this.tool.pickClick(this.px, this.py, shift);
      }
      return;
    }
    if (tool) {
      const g = this.pickAt(this.px, this.py, this.hit) ? this.groundOf(this.hit) : null;
      if (g) this.tool.drag(g);
      this.tool.release(this.px, this.py, g);
      return;
    }
    if (placing) {
      if (this.placing) this.placeClick(shift);
      return;
    }
    if (ignored) return;
    if (wasDrag) this.boxSelect(shift);
    else this.clickSelect(shift);
  }

  private unitUnderPointer(): Squad | null {
    const { world, camera } = this.deps;
    this.beginProjection();
    const iconR = camera.strategicT > 0.5 ? ICON_PICK_PX : 0;
    const radius = !iconR && this.buildingAt(this.px, this.py, true) ? DIRECT_PX : PICK_PX;
    return pickSquad(world, this.proj, this.alpha, this.px, this.py, radius, iconR, this.selectable);
  }

  private clickSelect(shift: boolean): void {
    const { world, selection, humanPlayer } = this.deps;
    this.beginProjection();
    const pressed = this.pressedUnit >= 0 ? world.getSquad(this.pressedUnit) : null;
    const sq = pressed && !pressed.destroyed && pressed.soldiers.some(s => s.alive) && this.selectable(pressed)
      ? pressed : this.unitUnderPointer();
    const t = performance.now();
    if (!sq) {
      this.lastClickSquad = -1;
      // No unit under the cursor: an own trap marker, else an objective (with its own building), else a
      // building (or a foundation), else an explored rare site is selected alone.
      const onGround = this.pickAt(this.px, this.py, this.hit);
      const trap = onGround ? trapAt(world, humanPlayer, this.hit.x, this.hit.z) : null;
      if (trap) {
        selection.selectTrap(trap.id);
        return;
      }
      const b = this.buildingAt(this.px, this.py, true);
      const obj = onGround ? objectiveAt(world, this.hit.x, this.hit.z, OBJECTIVE_PICK_PAD) : null;
      if (obj && (!b || b.id === obj.building) && world.vision.explored(humanPlayer, obj.x, obj.z)) {
        selection.selectObjective(obj.id, b ? b.id : -1);
        return;
      }
      if (b) {
        selection.selectBuilding(b.id);
        return;
      }
      const rare = onGround ? rareAt(world, humanPlayer, this.hit.x, this.hit.z) : null;
      if (rare) selection.selectRare(rare.id);
      else if (!shift) selection.clear();
      return;
    }
    const isDouble =
      sq.id === this.lastClickSquad &&
      t - this.lastClickTime < DOUBLE_CLICK_MS &&
      Math.hypot(this.px - this.lastClickX, this.py - this.lastClickY) < DOUBLE_CLICK_PX;
    this.lastClickTime = isDouble ? -Infinity : t;
    this.lastClickX = this.px;
    this.lastClickY = this.py;
    this.lastClickSquad = sq.id;

    if (sq.owner !== humanPlayer) {
      // Enemies are selected alone, for info only.
      selection.select([sq.id]);
      return;
    }
    if (isDouble) {
      const ids = squadsOfTypeOnScreen(world, this.proj, this.alpha, humanPlayer, sq.type.id, this.ownPickable);
      if (ids.length === 0) ids.push(sq.id);
      this.selectOwn(ids, shift);
      return;
    }
    if (shift && !this.selectionHasForeign()) selection.toggle([sq.id]);
    else selection.select([sq.id]);
  }

  private boxSelect(shift: boolean): void {
    const { world, selection, humanPlayer } = this.deps;
    this.beginProjection();
    // Army first: a mixed box keeps troops, priests and supply wagons together.
    const ids = armyFirst(world, squadsInRect(world, this.proj, this.alpha, humanPlayer, this.leftX0, this.leftY0, this.px, this.py, this.ownPickable));
    if (!shift) {
      if (ids.length > 0) selection.select(ids);
      else selection.clear();
      return;
    }
    if (ids.length === 0) return;
    if (!this.selectionHasForeign() && ids.every((id) => selection.has(id))) selection.remove(ids);
    else this.selectOwn(ids, true);
  }

  /** Select own squads, adding when asked. A selected enemy is always replaced, never mixed in. */
  private selectOwn(ids: readonly number[], additive: boolean): void {
    this.deps.selection.select(ids, additive && !this.selectionHasForeign());
  }

  // ---- Right button: move, attack, work and rally orders ----

  private rightPress(): void {
    this.rightDown = true;
    this.rightDrag = false;
    this.rightBValid = false;
    this.rightX0 = this.px;
    this.rightY0 = this.py;
    this.rightAValid = this.pickAt(this.px, this.py, this.rightA);
    this.rightBuilding = -1;
    // Right click sends a target tool's picked list or route, or cancels the tool, and does nothing else.
    this.tool.sync();
    if (this.tool.active) {
      // A right press during a tool drag drops the tool; otherwise it sends a picked list or route, or cancels.
      if (this.leftDown && this.leftTool) {
        this.leftTool = false;
        this.leftIgnored = true;
        this.tool.cancel();
      } else {
        this.tool.right();
      }
      this.rightIgnored = true;
      this.rightEnemy = -1;
      return;
    }
    // Right click cancels placement and does nothing else.
    if (this.placing) {
      const ui = this.deps.selection.ui;
      ui.setPlacing(null);
      ui.setPlacingTrap(null);
      this.placement.end();
      this.trapPlacement.end();
      this.rightIgnored = true;
      this.rightEnemy = -1;
      return;
    }
    // Pressing right during a box drag cancels both.
    this.rightIgnored = this.leftDown;
    if (this.leftDown) this.cancelLeft();
    // The enemy under the press: a click on it attacks. A drag from it is still a formation drag. Merchants
    // alone on a rare site trade there instead (an enemy passing over the site does not turn it into an attack).
    const own = this.rightIgnored ? null : this.fillOwnSelected();
    this.rightEnemy = own === null || own.length === 0 ? -1 : this.attackTargetAt(own, this.px, this.py);
    if (this.rightEnemy >= 0 && own !== null && this.rightAValid && this.tradeSiteAt(own, this.rightA.x, this.rightA.z)) {
      this.rightEnemy = -1;
    }
    // Otherwise a building under the press: own ones take workers, enemy structures are attacked.
    if (!this.rightIgnored && this.rightEnemy < 0) {
      const b = this.buildingAt(this.px, this.py);
      if (b) this.rightBuilding = b.id;
    }
  }

  private rightRelease(): void {
    const wasDrag = this.rightDrag;
    const ignored = this.rightIgnored;
    const enemy = this.rightEnemy;
    const buildingId = this.rightBuilding;
    this.rightDown = false;
    this.rightDrag = false;
    this.rightIgnored = false;
    this.rightEnemy = -1;
    this.rightBuilding = -1;
    if (wasDrag) this.deps.markers.setDragPreview(null);
    if (ignored) return;
    // Shift (TECH 32): moves, attacks and work orders go into the queue. Rally points, map objectives,
    // rare sites and field works take no queue.
    const queue = this.shiftHeld;
    if (wasDrag) {
      if (this.pickAt(this.px, this.py, this.hit)) {
        this.rightB.copy(this.hit);
        this.rightBValid = true;
      }
      if (this.rightBValid && this.issueDragMove(queue)) return;
    } else if (enemy >= 0 && this.issueAttack(enemy, queue)) {
      return;
    } else {
      // A selected own training building takes a right click as its rally point.
      if (this.setRally()) return;
      const { world, humanPlayer } = this.deps;
      const b = buildingId >= 0 ? world.getBuilding(buildingId) : undefined;
      // Milestone 7: scouts explore ruins, priests pick up relics and house them in own temples.
      if (this.issueObjectiveOrder(b)) return;
      // Merchants go to work a rare site under the click (nothing is built on one).
      if (!b && this.issueRareOrder()) return;
      if (b && b.state !== 'razed') {
        if (hostile(world, humanPlayer, b.owner)) {
          // Every enemy building can be attacked (torches burn it, play-test round 2); civil units walk up to it.
          if (isTarget(b) && this.issueAttackBuilding(b, queue)) return;
          if (this.issueApproach(b, queue)) return;
        } else {
          // Archers, crossbows and gunners man an own or allied wall piece (play-test round 3).
          if (this.issueManWall(b)) return;
          if (b.owner === humanPlayer && this.issueWork(b, queue)) return;
        }
      }
      // Siege engines and field guns fire on an enemy field work under the click.
      if (this.issueAttackFieldwork()) return;
    }
    this.issueClickMove(queue);
  }

  /**
   * Right click on an enemy field work the human sees (TECH 30): the selected siege engines and field guns
   * fire on it; the rest of the selection moves to the point. False when no such work is under the click,
   * none of the selection can fire on it, or the sim takes no such order yet (fieldworkPick.ts).
   */
  private issueAttackFieldwork(): boolean {
    if (!FIELDWORK_ORDERS || !this.rightAValid) return false;
    const { world, humanPlayer } = this.deps;
    const work = enemyFieldworkAt(world, humanPlayer, this.rightA.x, this.rightA.z);
    if (!work) return false;
    const ids: number[] = [];
    const rest: Squad[] = [];
    for (const sq of this.ownSelected()) {
      if (shootsWorks(sq)) ids.push(sq.id);
      else rest.push(sq);
    }
    if (ids.length === 0) return false;
    const cmd = attackFieldworkCommand(ids, work.id);
    if (cmd === null) return false;
    this.deps.issue(cmd);
    if (rest.length > 0) {
      const target = { x: this.rightA.x, z: this.rightA.z };
      this.issueMove(rest, target, null, null, planGroupMove(rest, target, null, null));
    }
    return true;
  }

  /**
   * Right click for map objectives (TECH 26.2): scouts on unexplored ruins explore them; priests on a relic
   * on the ground (or on an enemy temple holding one) pick it up; carrying priests on an own temple house
   * their relic there. The rest of the selection moves to the point. False when none of these apply.
   */
  private issueObjectiveOrder(b: Building | undefined): boolean {
    const { world, humanPlayer, issue } = this.deps;
    const squads = this.ownSelected();
    if (squads.length === 0) return false;
    const g = this.rightAValid ? this.rightA : null;
    const use = (keep: (sq: Squad) => boolean): { ids: number[]; rest: Squad[] } => {
      const ids: number[] = [];
      const rest: Squad[] = [];
      for (const sq of squads) {
        if (keep(sq)) ids.push(sq.id);
        else rest.push(sq);
      }
      return { ids, rest };
    };
    const moveRest = (rest: readonly Squad[]): void => {
      if (rest.length === 0 || !g) return;
      const target = { x: g.x, z: g.z };
      this.issueMove(rest, target, null, null, planGroupMove(rest, target, null, null));
    };
    // Carrying priests on an own finished temple house their relic.
    if (b && (b.type === 'temple' || b.additions?.includes('ha_medicine')) && b.owner === humanPlayer && b.state === 'done') {
      const { ids, rest } = use((sq) => sq.type.role === 'priest' && carriesRelic(world, sq));
      if (ids.length > 0) {
        issue({ kind: 'houseRelic', squadIds: ids, building: b.id });
        moveRest(rest);
        return true;
      }
    }
    // Priests on an enemy temple holding a relic steal it.
    if (b && (b.type === 'temple' || b.additions?.includes('ha_medicine')) && hostile(world, humanPlayer, b.owner)) {
      const relic = relicInTemple(world, b.id);
      const { ids, rest } = use((sq) => sq.type.role === 'priest' && !carriesRelic(world, sq));
      if (relic && ids.length > 0) {
        issue({ kind: 'pickRelic', squadIds: ids, relic: relic.id });
        moveRest(rest);
        return true;
      }
    }
    if (!g) return false;
    // Priests on a relic lying on the ground pick it up.
    const relic = relicAt(world, humanPlayer, g.x, g.z);
    if (relic) {
      const { ids, rest } = use((sq) => sq.type.role === 'priest' && !carriesRelic(world, sq));
      if (ids.length > 0) {
        issue({ kind: 'pickRelic', squadIds: ids, relic: relic.id });
        moveRest(rest);
        return true;
      }
    }
    // Scouts on ruins not yet explored explore them (ruins the human has found: ground it has explored).
    const obj = objectiveAt(world, g.x, g.z, OBJECTIVE_PICK_PAD);
    if (obj && obj.kind === 'ruins' && !obj.used && world.vision.explored(humanPlayer, obj.x, obj.z)) {
      const { ids, rest } = use((sq) => sq.type.role === 'scout');
      if (ids.length > 0) {
        issue({ kind: 'exploreRuin', squadIds: ids, objective: obj.id });
        moveRest(rest);
        return true;
      }
    }
    return false;
  }

  /**
   * Right click on a rare site the human has explored (TECH 31): the selected merchants go to work it (the
   * sim refuses a site outside the land, or taken); the rest of the selection moves to the point. False when
   * no site is under the click or no merchant is selected.
   */
  private issueRareOrder(): boolean {
    if (!this.rightAValid) return false;
    const { world, humanPlayer, issue } = this.deps;
    const site = rareAt(world, humanPlayer, this.rightA.x, this.rightA.z);
    if (!site) return false;
    const ids: number[] = [];
    const merchants: Squad[] = [];
    const rest: Squad[] = [];
    for (const sq of this.ownSelected()) {
      if (isMerchant(sq)) {
        ids.push(sq.id);
        merchants.push(sq);
      } else {
        rest.push(sq);
      }
    }
    if (ids.length === 0) return false;
    issue(workRareCommand(humanPlayer, ids, site.id));
    if (rest.length > 0) {
      const target = { x: this.rightA.x, z: this.rightA.z };
      this.issueMove(rest, target, null, null, planGroupMove(rest, target, null, null));
    } else {
      // Where the merchants head (they stand at the site's edge).
      this.deps.markers.showMoveOrder(planGroupMove(merchants, { x: site.x, z: site.z }, null, null));
    }
    return true;
  }

  /**
   * Attack an enemy structure (wall piece, gate, tower, fort or Town Hall) with the own military squads
   * selected; any civil units in the selection walk up to it. False when no military squad is selected.
   */
  private issueAttackBuilding(b: Building, queue = false): boolean {
    const squads = this.ownSelected();
    const exit = ladderExit(this.deps.world, b, this.deps.humanPlayer);
    if (exit) {
      // A mixed selection leaves its carriage at the foot, or the ladder drops under the climbers.
      const foot = squads.filter((s) => s.type.role === 'military' && !isHeavy(s.type) && !siegeOf(s).ladder);
      if (foot.length > 0) {
        const target = { x: exit.x, z: exit.z };
        const width = Math.max(3, Math.min(7, b.w - 1));
        this.issueMove(foot, target, exit.facing, width, planGroupMove(foot, target, exit.facing, width), queue);
        return true;
      }
    }
    const ids: number[] = [];
    const rest: Squad[] = [];
    for (const sq of squads) {
      if (sq.type.role === 'military') ids.push(sq.id);
      else rest.push(sq);
    }
    if (ids.length === 0) return false;
    this.deps.issue(queue ? { kind: 'attackBuilding', squadIds: ids, target: b.id, queue: true } : { kind: 'attackBuilding', squadIds: ids, target: b.id });
    this.deps.markers.showAttackBuilding(b.id);
    if (rest.length > 0) this.moveNear(rest, b, queue);
    return true;
  }

  /** Move the selection up to an enemy building (just outside its footprint, on the near side). */
  private issueApproach(b: Building, queue = false): boolean {
    const squads = this.ownSelected();
    if (squads.length === 0) return false;
    this.moveNear(squads, b, queue);
    return true;
  }

  private moveNear(squads: readonly Squad[], b: Building, queue = false): void {
    const from = this.approach;
    if (!groupCentre(this.deps.world, squads.map((s) => s.id), this.alpha, from)) {
      from.x = this.rightAValid ? this.rightA.x : b.x;
      from.z = this.rightAValid ? this.rightA.z : b.z;
    }
    const target = approachPoint(b, from.x, from.z, APPROACH_MARGIN, { x: 0, z: 0 });
    this.issueMove(squads, target, null, null, planGroupMove(squads, target, null, null), queue);
  }

  /** Attack an enemy squad with the own selection. False when there is nothing to attack with or at. */
  private issueAttack(targetId: number, queue = false): boolean {
    const { world, humanPlayer } = this.deps;
    const target = world.getSquad(targetId);
    if (!target || !hostile(world, humanPlayer, target.owner) || !hasAlive(target)) return false;
    const squads = this.ownSelected();
    if (squads.length === 0) return false;
    const squadIds = squads.map((s) => s.id);
    this.deps.issue(queue ? { kind: 'attack', squadIds, target: targetId, queue: true } : { kind: 'attack', squadIds, target: targetId });
    this.deps.markers.showAttackOrder(targetId);
    return true;
  }

  /**
   * Right click on an own or allied wall piece. Eligible infantry man it. Citizens of the
   * selection repair it and the other squads move to the clicked point. A
   * refusal shows as a toast. False when none of the selection mans it.
   */
  private issueManWall(b: Building): boolean {
    const squads = this.ownSelected();
    if (squads.length === 0) return false;
    const { world, humanPlayer, issue, selection } = this.deps;
    const order = manWallOrder(world, squads, b);
    if (order.refusal !== null) selection.ui.toast(order.refusal);
    if (order.cmd === null) return false;
    issue(order.cmd);
    const workers: number[] = [];
    const rest: Squad[] = [];
    for (const sq of order.rest) {
      if (b.owner === humanPlayer && acceptsWorker(b, sq.type.role)) workers.push(sq.id);
      else rest.push(sq);
    }
    if (workers.length > 0) issue({ kind: 'work', player: humanPlayer, squadIds: workers, building: b.id });
    if (rest.length > 0 && this.rightAValid) {
      const target = { x: this.rightA.x, z: this.rightA.z };
      this.issueMove(rest, target, null, null, planGroupMove(rest, target, null, null));
    }
    return true;
  }

  /**
   * Right click on an own building: the selected civil units that can work there go to work; the other own
   * squads move to the clicked point. Citizens ignore automatic Cityfort projects.
   */
  private issueWork(b: Building, queue = false): boolean {
    const squads = this.ownSelected();
    if (squads.length === 0) return false;
    // A rejected work click must not turn into a move order that interrupts gathering.
    const automatic = cityfortSite(b);
    let skippedCitizens = false;
    const workers: number[] = [];
    const rest: Squad[] = [];
    for (const sq of squads) {
      if (automatic && sq.type.role === 'citizen') skippedCitizens = true;
      else if (acceptsWorker(b, sq.type.role)) workers.push(sq.id);
      else rest.push(sq);
    }
    if (skippedCitizens) this.deps.selection.ui.toast(CITYFORT_CONSTRUCTION);
    if (workers.length === 0 && !skippedCitizens) return false;
    if (workers.length > 0) {
      const player = this.deps.humanPlayer;
      this.deps.issue(queue ? { kind: 'work', player, squadIds: workers, building: b.id, queue: true } : { kind: 'work', player, squadIds: workers, building: b.id });
    }
    if (rest.length > 0 && this.rightAValid) {
      const target = { x: this.rightA.x, z: this.rightA.z };
      this.issueMove(rest, target, null, null, planGroupMove(rest, target, null, null), queue);
    }
    return true;
  }

  /** Set the rally point of the selected own training building to the ground under the right click. */
  private setRally(): boolean {
    const { world, selection, humanPlayer } = this.deps;
    if (selection.building < 0) return false;
    const b = world.getBuilding(selection.building);
    if (!b || b.owner !== humanPlayer || b.state === 'razed' || !trains(b)) return false;
    const p = this.rightAValid ? this.rightA : this.pickAt(this.px, this.py, this.hit) ? this.hit : null;
    if (!p) return true;
    this.deps.issue({ kind: 'setRally', player: humanPlayer, building: b.id, x: p.x, z: p.z });
    this.deps.markers.showRally(b.id, p.x, p.z);
    return true;
  }

  /** Plain right click: move to the clicked point, default facing and widths. */
  private issueClickMove(queue = false): void {
    const squads = this.ownSelected();
    if (squads.length === 0) return;
    const p = this.rightAValid ? this.rightA : this.pickAt(this.px, this.py, this.hit) ? this.hit : null;
    if (!p) return;
    const target = { x: p.x, z: p.z };
    const slots = planGroupMove(squads, target, null, null);
    this.issueMove(squads, target, null, null, slots, queue);
  }

  /** Right drag: the line A to B is the new front. False when the line is too short to mean anything. */
  private issueDragMove(queue = false): boolean {
    const squads = this.ownSelected();
    if (squads.length === 0) return true;
    const line = this.dragLine();
    if (!line) return false;
    const slots = planGroupMove(squads, line.target, line.facing, line.frontage);
    this.issueMove(squads, line.target, line.facing, line.frontage, slots, queue);
    return true;
  }

  private issueMove(
    squads: readonly Squad[],
    target: Vec2,
    facing: number | null,
    frontage: number | null,
    slots: readonly GroupSlot[],
    queue = false,
  ): void {
    const cmd: Extract<Command, { kind: 'move' }> = {
      kind: 'move',
      squadIds: squads.map((s) => s.id),
      target: { x: target.x, z: target.z },
      facing,
      frontage,
    };
    // Shift (TECH 32): queue it; the markers show the slots planned from where each chain ends.
    if (queue) cmd.queue = true;
    this.deps.issue(cmd);
    this.deps.markers.showMoveOrder(queue ? planQueuedMove(this.deps.world, squads, target, facing, frontage) : slots);
  }

  /**
   * Target, facing and frontage from the drag line A to B (Total War style).
   * The troops' right hand points from A to B, so a left-to-right drag faces them away from the camera.
   * Their true right hand is forward x up = minus core/math right(), because right() is a unit's local
   * +x, which is its left side in three.js. Hence facing = atan2(d.z, -d.x), not atan2(-d.z, d.x).
   */
  private dragLine(): { target: Vec2; facing: number; frontage: number } | null {
    if (!this.rightAValid || !this.rightBValid) return null;
    const a = this.rightA;
    const b = this.rightB;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const frontage = Math.hypot(dx, dz);
    if (frontage < MIN_DRAG_FRONTAGE) return null;
    return {
      target: { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 },
      facing: Math.atan2(dz, -dx),
      frontage,
    };
  }

  private updateDragPreview(): void {
    if (this.pickAt(this.px, this.py, this.hit)) {
      if (
        !this.rightBValid ||
        Math.abs(this.hit.x - this.rightB.x) > PREVIEW_EPS ||
        Math.abs(this.hit.z - this.rightB.z) > PREVIEW_EPS
      ) {
        this.rightB.copy(this.hit);
        this.rightBValid = true;
        this.previewDirty = true;
      }
    }
    if (!this.previewDirty) return;
    this.previewDirty = false;
    const squads = this.ownSelected();
    const line = this.dragLine();
    if (squads.length === 0 || !line) {
      this.deps.markers.setDragPreview(null);
      return;
    }
    this.deps.markers.setDragPreview(
      this.shiftHeld
        ? planQueuedMove(this.deps.world, squads, line.target, line.facing, line.frontage)
        : planGroupMove(squads, line.target, line.facing, line.frontage),
    );
  }

  // ---- Keyboard ----

  private onKeyDown(e: KeyboardEvent): void {
    if (isTypingTarget(e.target)) return;
    const code = e.code;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && !e.altKey && code === 'Backspace' && this.placement.undoWall()) {
      e.preventDefault();
      return;
    }
    if (!ctrl && !e.altKey && this.wallPreview && !this.placement.active && (code === 'KeyQ' || code === 'KeyE')) {
      e.preventDefault();
      if (!e.repeat) this.deps.issue({kind:'greatWallPolicy',player:this.deps.humanPlayer,policy:code==='KeyQ' ? 'left' : 'right'});
      return;
    }
    // On Windows, Shift + a numpad digit (NumLock on) arrives as a navigation key with Shift hidden.
    const numpadShift = code.startsWith('Numpad') && e.key.length > 1 && e.getModifierState('NumLock');
    const mods = { ctrl, shift: e.shiftKey, alt: e.altKey, repeat: e.repeat, numpadShift, key: e.key };
    const r = routeKey(code, mods, this.placement.active);
    if (r.prevent) e.preventDefault();
    switch (r.action) {
      case 'none':
        return;
      case 'saveGroup':
        this.saveGroup(r.n);
        return;
      case 'recallGroup':
        this.recallGroup(r.n);
        return;
      case 'escape':
        // Drags first, then tools, placement and menus (innermost first), then the selection. A consumed
        // Escape is marked handled, so the game menu (game shell) opens only when nothing else was open.
        if (this.leftDown || this.rightDown) {
          // A tool drag (a circle, a line) is dropped with its tool.
          if (this.leftTool) {
            this.leftTool = false;
            this.tool.cancel();
          }
          this.cancelAll();
        } else if (!this.deps.selection.ui.closeTop()) {
          if (!this.hasSelection()) return;
          this.deps.selection.clear();
        }
        e.preventDefault();
        return;
      case 'focusSelection':
        this.focusSelection();
        return;
      case 'cycleCity':
        this.cycleCity();
        return;
      case 'selectMilitary':
        this.selectAllMilitary();
        return;
      case 'nextIdleCitizen':
        this.nextIdle();
        return;
      case 'allIdleCitizens':
        this.selectAllIdle();
        return;
      case 'nextIdleMilitary':
        this.nextIdleMilitary();
        return;
      case 'allIdleMilitary':
        this.selectAllIdleMilitary();
        return;
      case 'lastAlert':
        this.jumpLastAlert();
        return;
      case 'finishTool':
        if (this.tool.finish() || (!this.deps.selection.ui.tool && !this.placement.active &&
          !e.shiftKey && this.deps.selection.ui.runHotkey('Enter', false))) e.preventDefault();
        return;
      case 'rotateGhost':
        this.placement.rotate(r.n);
        return;
      case 'panel':
        // Panel buttons (train, research, build menu, squad buttons) take their own letters.
        if (this.deps.selection.ui.runHotkey(code, e.shiftKey)) e.preventDefault();
        return;
      case 'buildMenu':
        this.toggleBuildMenu();
        return;
      case 'stop':
        this.stop();
        return;
      case 'formation':
        this.toggleFormation();
        return;
      case 'holdFire':
        this.toggleHoldFire();
        return;
      case 'stance':
        this.cycleStance();
        return;
      case 'attackMove':
        toggleAttackMove(this.deps.selection.ui, this.ownSelected());
        return;
    }
  }

  /** True when anything is selected (squads, a building, a trap, an objective or a rare site). */
  private hasSelection(): boolean {
    const sel = this.deps.selection;
    return sel.size > 0 || sel.building >= 0 || sel.trap >= 0 || sel.objective >= 0 || sel.rare >= 0;
  }

  private saveGroup(n: number): void {
    // Control groups hold own squads only; a lone enemy selection, a building, a trap, an objective or a rare
    // site is not saved (it would wipe the group).
    const sel = this.deps.selection;
    if (this.selectionHasForeign() || sel.building >= 0 || sel.trap >= 0 || sel.objective >= 0 || sel.rare >= 0) return;
    // A selection of one whole army makes the group stand for that army (TECH 24.7).
    sel.setGroup(n, this.wholeArmy());
  }

  /** The army whose every living squad (and nothing else) is selected, or -1. */
  private wholeArmy(): number {
    const { world, selection, humanPlayer } = this.deps;
    if (selection.size === 0) return -1;
    let army = -1;
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (!sq || sq.owner !== humanPlayer) continue;
      if (sq.army < 0 || (army >= 0 && sq.army !== army)) return -1;
      army = sq.army;
    }
    const a = army >= 0 ? world.getArmy(army) : undefined;
    if (!a) return -1;
    for (const id of a.squads) if (world.getSquad(id) && !selection.has(id)) return -1;
    return a.id;
  }

  /** The army's squads now (its general included), or null when the army is gone. */
  private readonly armySquads = (army: number): readonly number[] | null => {
    const a = this.deps.world.getArmy(army);
    if (!a || a.owner !== this.deps.humanPlayer) return null;
    if (a.general >= 0 && !a.squads.includes(a.general)) return [...a.squads, a.general];
    return a.squads;
  };

  private recallGroup(n: number): void {
    const t = performance.now();
    const ids = this.deps.selection.recallGroup(n, this.armySquads);
    const isDouble = n === this.lastGroupKey && t - this.lastGroupTime < GROUP_DOUBLE_TAP_MS;
    this.lastGroupKey = n;
    this.lastGroupTime = isDouble ? -Infinity : t;
    if (isDouble && ids.length > 0 && groupCentre(this.deps.world, ids, this.alpha, this.centre)) {
      this.deps.camera.focus(this.centre.x, this.centre.z);
    }
  }

  /** Ctrl + A: every own military squad (GDD 17: select all army). */
  private selectAllMilitary(): void {
    const { world, humanPlayer, selection } = this.deps;
    const ids = militaryIds(world, humanPlayer, this.idleScratch);
    if (ids.length > 0) selection.select(ids);
  }

  /** Comma: the next idle military squad outside an army (cycling), and jump the camera to it. */
  private nextIdleMilitary(): void {
    const { world, selection, humanPlayer, camera } = this.deps;
    const ids = idleMilitaryIds(world, humanPlayer, this.idleScratch);
    const id = nextInCycle(ids, this.lastIdleMilitary);
    if (id < 0) {
      selection.ui.toast('No idle military squads');
      return;
    }
    this.lastIdleMilitary = id;
    selection.select([id]);
    const sq = world.getSquad(id);
    if (sq) camera.focus(sq.anchor.x, sq.anchor.z);
  }

  /** Ctrl + comma: every idle military squad outside an army. */
  private selectAllIdleMilitary(): void {
    const { world, selection, humanPlayer } = this.deps;
    const ids = idleMilitaryIds(world, humanPlayer, this.idleScratch);
    if (ids.length > 0) selection.select(ids);
  }

  /** Backspace: jump to where the last alert was. */
  private jumpLastAlert(): void {
    const at = this.deps.selection.ui.lastAlert;
    if (at) this.deps.camera.focus(at.x, at.z);
  }

  /** B opens the citizen palette or the selected Square Fort Town Hall's menu. */
  private toggleBuildMenu(): void {
    const ui = this.deps.selection.ui;
    if (ui.buildMenu) {
      if (ui.armyRoster) ui.setArmyRoster(false);
      else ui.setBuildMenu(false);
      return;
    }
    const { selection, world, humanPlayer } = this.deps;
    const b = world.getBuilding(selection.building);
    if (b?.type === 'town_hall' && b.owner === humanPlayer && b.state === 'done' &&
        (world.getCity(b.city)?.fortLayout === 'squareFort' || world.players[humanPlayer]?.nation === 'kievan_rus')) {
      ui.setBuildMenu(true, b.city);
    } else if (this.placement.citizens().length > 0) ui.setBuildMenu(true);
  }

  /** Period, or the idle citizen button: select the next idle citizen (cycling through them) and jump the camera to it. */
  nextIdle(): void {
    const { world, selection, humanPlayer, camera } = this.deps;
    const ids = idleIds(world, humanPlayer, 'citizen', this.idleScratch);
    const id = nextInCycle(ids, this.lastIdle);
    if (id < 0) return;
    this.lastIdle = id;
    selection.select([id]);
    const sq = world.getSquad(id);
    if (sq) camera.focus(sq.anchor.x, sq.anchor.z);
  }

  /** Ctrl + period: select every idle citizen. */
  private selectAllIdle(): void {
    const { world, selection, humanPlayer } = this.deps;
    const ids = idleIds(world, humanPlayer, 'citizen', this.idleScratch);
    if (ids.length > 0) selection.select(ids);
  }

  private focusSelection(): void {
    const { world, selection } = this.deps;
    if (groupCentre(world, selection.selected, this.alpha, this.centre)) {
      this.deps.camera.focus(this.centre.x, this.centre.z);
      return;
    }
    const b = selection.building >= 0 ? world.getBuilding(selection.building) : undefined;
    if (b) {
      this.deps.camera.focus(b.x, b.z);
      return;
    }
    const t = selection.trap >= 0 ? world.getTrap(selection.trap) : undefined;
    if (t) {
      this.deps.camera.focus(t.x, t.z);
      return;
    }
    const o = selection.objective >= 0 ? world.getObjective(selection.objective) : undefined;
    if (o) {
      this.deps.camera.focus(o.x, o.z);
      return;
    }
    const rare = rareSite(world, selection.rare);
    if (rare) this.deps.camera.focus(rare.x, rare.z);
  }

  /** Home: jump to the next own city (the capital first); the start area without a city. */
  private cycleCity(): void {
    const { world, humanPlayer, camera } = this.deps;
    const id = nextCity(world, humanPlayer, this.lastCity);
    const c = id >= 0 ? world.getCity(id) : undefined;
    if (c) {
      this.lastCity = c.id;
      const hall = world.getBuilding(c.townHall);
      camera.focus(hall ? hall.x : c.x, hall ? hall.z : c.z);
      return;
    }
    const start = world.map.starts[humanPlayer];
    if (start) camera.focus(start.x, start.z);
  }

  private stop(): void {
    const squads = this.ownSelected();
    if (squads.length === 0) return;
    this.deps.issue({ kind: 'stop', squadIds: squads.map((s) => s.id) });
  }

  /** All tight: go loose. Otherwise: go tight. */
  private toggleFormation(): void {
    const squads = this.ownSelected();
    if (squads.length === 0) return;
    const formation = squads.every((s) => s.formation === 'tight') ? 'loose' : 'tight';
    this.deps.issue({ kind: 'setFormation', squadIds: squads.map((s) => s.id), formation });
    // The layout changes on the next tick: refresh a live drag preview then.
    this.previewRefreshTick = this.deps.world.tick + 1;
  }

  /** G: all on Hold Fire go Aggressive, otherwise all go to Hold Fire. */
  private toggleHoldFire(): void {
    const squads = this.ownSelected();
    if (squads.length === 0) return;
    this.setStance(squads, holdFireToggle(squads));
  }

  /** V: the stance after the first selected own squad's, for the whole selection. */
  private cycleStance(): void {
    const squads = this.ownSelected();
    if (squads.length === 0) return;
    this.setStance(squads, nextStance(shownStance(squads[0]!)));
  }

  private setStance(squads: readonly Squad[], stance: Stance): void {
    this.deps.issue({ kind: 'setStance', squadIds: squads.map((s) => s.id), stance });
  }

  // ---- Hover: attack cursor, hit chance, work and trade cursors ----

  /** Re-pick the enemy under a resting cursor at about 30 Hz, and every frame while it moves. */
  private updateHover(dt: number): void {
    this.hoverAge += dt;
    if (this.tool.active) {
      this.setHover(-1, null, TOOL_CURSOR);
      this.depositNote.hide();
      return;
    }
    if (this.placing) {
      this.setHover(-1, null, PLACE_CURSOR);
      this.depositNote.hide();
      return;
    }
    const busy = this.leftDown || (this.rightDown && this.rightDrag) || this.deps.camera.isRotating;
    if (!this.hoverInside || busy) {
      this.setHover(-1, null);
      this.depositNote.hide();
      return;
    }
    if (!this.hoverMoved && this.hoverAge < HOVER_INTERVAL) return;
    this.hoverMoved = false;
    this.hoverAge = 0;
    this.hoverPick();
    this.updateDepositNote();
  }

  /**
   * The deposit note (TECH 32): over an explored stone, metal or gold deposit with no enemy target and no
   * hit chance tip, name it, what a mine there gathers and whose mine stands on it. Works with or without
   * a selection. The text is rebuilt only when the deposit or the seen mine owner changes.
   */
  private updateDepositNote(): void {
    if (this.hoverTarget >= 0 || this.tip.visible || !this.pickAt(this.px, this.py, this.hit)) {
      this.depositNote.hide();
      return;
    }
    const { world, humanPlayer } = this.deps;
    const i = depositIndexAt(world.map, this.hit.x, this.hit.z, 2);
    const d = i >= 0 ? world.map.deposits[i]! : null;
    if (d === null || !world.vision.explored(humanPlayer, d.x, d.z)) {
      this.depositNote.hide();
      return;
    }
    const owner = seenMineOwner(world, humanPlayer, i);
    if (i !== this.noteDeposit || owner !== this.noteOwner || !this.depositNote.visible) {
      this.noteDeposit = i;
      this.noteOwner = owner;
      this.depositNote.show(depositTipText(world, humanPlayer, i, owner), this.clientX, this.clientY);
    }
  }

  /** The hover pick proper: attack, trade and work cursors and the hit chance tip. */
  private hoverPick(): void {
    const own = this.fillOwnSelected();
    if (own.length === 0) {
      this.setHover(-1, null);
      return;
    }
    const id = this.attackTargetAt(own, this.px, this.py);
    if (id >= 0) {
      // Merchants alone over a rare site trade there (rightPress), even with an enemy on it. Other selections
      // skip the ground pick.
      if (onlyMerchants(own) && this.pickAt(this.px, this.py, this.hit) && this.tradeSiteAt(own, this.hit.x, this.hit.z)) {
        this.setHover(-1, null, TRADE_CURSOR);
        return;
      }
      this.setHover(id, firstRanged(own));
      return;
    }
    const b = this.buildingAt(this.px, this.py);
    this.setHover(-1, null, b ? this.buildingCursor(own, b) : this.groundCursor(own));
  }

  /**
   * Cursor over open ground: the trade cursor over an explored rare site when merchants are selected, the
   * attack crosshair over an enemy field work the selection can fire on, else none.
   */
  private groundCursor(own: readonly Squad[]): string {
    const merchants = anyMerchant(own);
    const shooters = FIELDWORK_ORDERS && anyShootsWorks(own);
    if ((!merchants && !shooters) || !this.pickAt(this.px, this.py, this.hit)) return '';
    const { world, humanPlayer } = this.deps;
    if (merchants && rareAt(world, humanPlayer, this.hit.x, this.hit.z)) return TRADE_CURSOR;
    return shooters && enemyFieldworkAt(world, humanPlayer, this.hit.x, this.hit.z) ? ATTACK_CURSOR : '';
  }

  /** True when `own` is merchants only and an explored rare site lies under (x, z): a right click trades there. */
  private tradeSiteAt(own: readonly Squad[], x: number, z: number): boolean {
    return onlyMerchants(own) && rareAt(this.deps.world, this.deps.humanPlayer, x, z) !== null;
  }

  /**
   * Cursor over a building: the attack crosshair over an enemy building when military squads are selected,
   * the work cursor over an own building that takes a selected civil unit, else none.
   */
  private buildingCursor(own: readonly Squad[], b: Building): string {
    if (b.owner !== this.deps.humanPlayer) {
      // An ally's buildings take no orders and are never attacked.
      if (!isTarget(b) || !hostile(this.deps.world, this.deps.humanPlayer, b.owner)) return '';
      for (let i = 0; i < own.length; i++) if (own[i]!.type.role === 'military') return ATTACK_CURSOR;
      return '';
    }
    for (let i = 0; i < own.length; i++) {
      const role = own[i]!.type.role;
      if (role !== 'military' && acceptsWorker(b, role)) return WORK_CURSOR;
    }
    return '';
  }

  /**
   * Crosshair over an attackable enemy, plus the hit chance tip when a selected squad would shoot.
   * `idleCursor` shows when there is no enemy target (work or placement cursor).
   */
  private setHover(id: number, shooter: Squad | null, idleCursor = ''): void {
    this.hoverTarget = id;
    const cursor = id >= 0 ? ATTACK_CURSOR : idleCursor;
    if (cursor !== this.cursor) {
      this.cursor = cursor;
      this.deps.dom.style.cursor = cursor;
    }
    const target = id >= 0 && shooter ? this.deps.world.getSquad(id) : undefined;
    if (!shooter || !target) {
      this.tip.hide();
      return;
    }
    // A Roman testudo shrugs off arrows: say why the chance reads Low (play-test round 8).
    this.tip.show(hitChanceLabel(this.deps.world, shooter, target), this.clientX, this.clientY, target.testudo ? '(testudo)' : testudoNeedsGeneral(target) ? '(testudo needs a general)' : '');
  }

  // ---- Helpers ----

  /**
   * Selected squads that this player owns and that still exist, in selection order. Retreating squads
   * take no orders (GDD 10.3) and are left out; when that leaves none, a toast says why.
   */
  private ownSelected(): Squad[] {
    const { world, selection, humanPlayer } = this.deps;
    const out: Squad[] = [];
    let retreating = 0;
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (!sq || sq.owner !== humanPlayer) continue;
      if (sq.retreating) retreating++;
      else out.push(sq);
    }
    if (out.length === 0 && retreating > 0) {
      const now = performance.now();
      if (now - this.retreatToastAt > 1500) {
        this.retreatToastAt = now;
        selection.ui.toast(RETREATING);
      }
    }
    return out;
  }

  /** Like ownSelected, into a reused array (valid until the next call). */
  private fillOwnSelected(): readonly Squad[] {
    this.ownScratch.length = 0;
    this.deps.selection.selected.forEach(this.visitOwn);
    return this.ownScratch;
  }

  /**
   * The enemy squad a right click by `own` at canvas pixel (x, y) attacks, or -1. Forgiving: any enemy within
   * ATTACK_PICK_PX of a soldier (ATTACK_ICON_PX of a badge). A hit within the selection radii always wins;
   * a near miss loses to a building under the cursor that takes the click (buildingCursor), so the hover
   * cursor and the click agree.
   */
  private attackTargetAt(own: readonly Squad[], x: number, y: number): number {
    const { world, camera, humanPlayer } = this.deps;
    this.beginProjection();
    const strategic = camera.strategicT > 0.5;
    const near = pickEnemySquad(world, this.proj, this.alpha, x, y, ATTACK_PICK_PX, strategic ? ATTACK_ICON_PX : 0, humanPlayer, this.attackable);
    if (!near) return -1;
    const exact = pickEnemySquad(world, this.proj, this.alpha, x, y, DIRECT_PX, strategic ? ICON_PICK_PX : 0, humanPlayer, this.attackable);
    if (exact) return exact.id;
    const b = this.buildingAt(x, y);
    return b && this.buildingCursor(own, b) !== '' ? -1 : near.id;
  }

  /**
   * An Attack Move tool click (TECH 32) at canvas pixel (px, py), ground `g` (px NaN: a minimap click). The
   * selected military squads march to `g` and fight the nearest enemy on the way; an enemy structure under
   * the cursor is attacked at once instead. An enemy squad under the cursor is not (play-test round 9:
   * attack move never locks on one squad; a plain right click does). Civil units get a plain move.
   */
  private attackMoveAt(px: number, py: number, g: Vec2): void {
    const { world, humanPlayer, selection } = this.deps;
    // Shift (TECH 32): the order goes into the queue and the tool stays out for the next point.
    const queue = this.shiftHeld;
    if (!queue) selection.ui.setTool(null);
    const own = this.ownSelected();
    const cmd = attackMoveCommand(own, g.x, g.z);
    if (cmd === null) {
      selection.ui.setTool(null);
      selection.ui.toast(ATTACK_MOVE_REFUSAL);
      return;
    }
    if (queue) cmd.queue = true;
    if (px === px) {
      const b = this.buildingAt(px, py);
      if (b && b.state !== 'razed' && isTarget(b) && hostile(world, humanPlayer, b.owner) && this.issueAttackBuilding(b, queue)) return;
    }
    this.deps.issue(cmd);
    const mil = own.filter(attackMoves);
    this.deps.markers.showAttackMove(queue ? planQueuedMove(world, mil, cmd.target, null, null) : planGroupMove(mil, cmd.target, null, null));
    const rest = own.filter((sq) => !attackMoves(sq));
    // Issued directly: issueMove would show its own order markers over the red ones.
    if (rest.length > 0) {
      const move: Extract<Command, { kind: 'move' }> = { kind: 'move', squadIds: rest.map((s) => s.id), target: { x: g.x, z: g.z }, facing: null, frontage: null };
      if (queue) move.queue = true;
      this.deps.issue(move);
    }
  }

  /** True when the selection holds a squad this player does not own. */
  private selectionHasForeign(): boolean {
    const { world, selection, humanPlayer } = this.deps;
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (sq && sq.owner !== humanPlayer) return true;
    }
    return false;
  }

  private beginProjection(): void {
    this.proj.begin(this.deps.camera.camera, this.viewW, this.viewH);
  }

  /** Cursor ray through canvas pixel (x, y) into rayO and rayD. */
  private rayAt(x: number, y: number): void {
    const nx = (x / this.viewW) * 2 - 1;
    const ny = 1 - (y / this.viewH) * 2;
    const cam = this.deps.camera.camera;
    this.rayO.set(nx, ny, -1).unproject(cam);
    this.rayD.set(nx, ny, 1).unproject(cam).sub(this.rayO);
  }

  /**
   * The standing building whose box the cursor ray at canvas pixel (x, y) meets first, or null. With
   * `razed`, a foundation under the cursor counts too (selection), when no standing building is hit.
   */
  private buildingAt(x: number, y: number, razed = false): Building | null {
    if (this.deps.world.buildings.length === 0) return null;
    this.rayAt(x, y);
    const o = this.rayO;
    const d = this.rayD;
    if (this.deps.camera.strategicT < .5) {
      const hit = visibleBuilding(this.deps.world, o, d, this.pickable);
      if (hit) return hit;
    }
    return pickBuildingOnRay(this.deps.world, o.x, o.y, o.z, d.x, d.y, d.z, this.pickable, razed);
  }

  /** Ground point under canvas pixel (x, y). */
  private pickAt(x: number, y: number, out: THREE.Vector3): boolean {
    const nx = (x / this.viewW) * 2 - 1;
    const ny = 1 - (y / this.viewH) * 2;
    return screenToGround(this.deps.camera.camera, nx, ny, this.deps.world.map, out) !== null;
  }

  private cancelLeft(): void {
    this.leftDrag = false;
    this.leftIgnored = this.leftDown;
    this.leftPlacing = false;
    if (this.leftTool) {
      this.leftTool = false;
      this.tool.dropPress();
    }
    this.box.hide();
  }

  private cancelRight(): void {
    if (this.rightDrag) this.deps.markers.setDragPreview(null);
    this.rightDrag = false;
    this.rightIgnored = this.rightDown;
  }

  /** Drop any drag in progress. Buttons still held are ignored until released. */
  private cancelAll(): void {
    this.cancelLeft();
    this.cancelRight();
  }
}
