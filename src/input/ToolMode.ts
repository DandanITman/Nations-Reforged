// Target tools (docs/TECH.md section 24.7): an army order waiting for its target (a region on the map or
// the minimap, a city, cities in turn, a point, a Hold Area circle drag, an Attack Area click (play-test
// round 11: a circle of fixed radius follows the cursor), a front line or patrol route drawn
// on the ground, a squad to escort), Dig In for the selected squads (facing from the camera, or a quick
// drag toward the enemy), Disarm (click a seen enemy trap) and Attack Move (click the ground the selected
// military squads march to, fighting on the way; TECH 32) and Add to army or Remove from army (play-test round
// 10: click or box squads; the input controller draws the box and calls pickBox). The input controller hands it the left
// button and the ground under the cursor while UiState.tool is set; a hint follows the cursor and the
// overlay previews the target. Right click or Enter sends a picked list or route; with nothing picked,
// right click and Escape cancel.

import type { Vec2 } from '../core/math';
import { PLANT_FOREST } from '../data/districts';
import { FOREST_GROWTH, FOREST_RADIUS, forestPlan } from '../sim/nations/woodland';
import { ARMY, ARMY_ORDERS, type ArmyOrderKind } from '../data/armies';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { addProblem, joinsArmies } from '../sim/armies';
import { regionAt } from '../sim/cities';
import { objectiveAt } from '../sim/objectives';
import type { ArmyOrder, Building, City, Command, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { CursorNote } from '../ui/CursorNote';
import { sendArmyOrder } from './armyCommand';
import { areaParty, areaPartyRadius, attackAreaCommands } from './combatOrders';
import {
  addLinePoint,
  areaRadiusFor,
  canDisarm,
  cityAtPointFor,
  cityTargetProblem,
  dragFacing,
  DRAG_MIN_M,
  enemyTrapAt,
  holdRadius,
  LINE_MIN_LENGTH,
  LINE_STEP,
  lineLength,
  makeOrder,
  OBJECTIVE_SNAP,
  objectivePoint,
  simplifyLine,
  TARGET_MODE,
  targetHint,
  type OrderTarget,
  type TargetMode,
} from './armyTargets';
import type { Selection } from './Selection';
import { OVERLAY_BAD, TargetOverlay } from './TargetOverlay';
import type { Tool } from './UiState';

export interface ToolDeps {
  world: World;
  player: number;
  camera: RTSCamera;
  selection: Selection;
  issue: (cmd: Command) => void;
  /** Parent for the cursor hint and the ground overlay. */
  overlay: HTMLElement;
  /** Own squad under canvas pixel (px, py), or null. */
  squadAt: (px: number, py: number) => Squad | null;
  /** Building under canvas pixel (px, py) that the player may pick, or null. */
  buildingAt: (px: number, py: number) => Building | null;
  /** Attack Move click at canvas pixel (px, py), ground `g` (px NaN: a minimap click). Closes the tool. */
  attackMoveAt: (px: number, py: number, g: Vec2) => void;
  showRally?: (building: number, x: number, z: number) => void;
  /** Capture a sent target click for feedback after the simulation accepts it. */
  armyIssued?: (army: number, order: ArmyOrder, point: Vec2) => void;
}

/** Length of the default facing arrow shown under a resting cursor (m). */
const FACING_ARROW = 10;

export class ToolMode {
  private readonly deps: ToolDeps;
  private readonly note: CursorNote;
  private readonly overlay: TargetOverlay;
  private tool: Tool | null = null;
  private mode: TargetMode = 'none';
  private pressing = false;
  private dragged = false;
  private ax = 0;
  private az = 0;
  private hasCursor = false;
  private cx = 0;
  private cz = 0;
  /** A line or route being drawn by a drag. */
  private readonly drawn: Vec2[] = [];
  /** Line or route points clicked one by one. */
  private readonly clicked: Vec2[] = [];
  /** Chain Conquest: cities picked in order. */
  private readonly cities: number[] = [];
  private firstCityPoint?: Vec2;
  private hint = '';
  /** What the hint was built for (what the cursor is over, and how many points are picked); NaN = rebuild. */
  private hintA = Number.NaN;
  private hintB = Number.NaN;
  private planting: ReturnType<typeof forestPlan> = '';
  private plantingTick = -1;

  constructor(deps: ToolDeps) {
    this.deps = deps;
    this.note = new CursorNote(deps.overlay, 'hint');
    this.overlay = new TargetOverlay(deps.overlay, deps.world.map);
  }

  get active(): boolean {
    return this.tool !== null;
  }

  /** True while the left button is held for a drag tool (circle, facing, line, route). */
  get pressed(): boolean {
    return this.pressing;
  }

  /**
   * True for a tool that picks squads with a click or a selection box (Add to army, Remove from army): the
   * input controller draws the box as for a selection and hands the result to pickBox or pickClick.
   */
  get boxes(): boolean {
    this.sync();
    return this.tool !== null && this.tool.kind === 'armyPick';
  }

  /** A box drawn while picking squads: the own squads in it join or leave the army. `keep` (Shift) leaves the tool out. */
  pickBox(ids: readonly number[], keep: boolean): void {
    this.sync();
    this.pickMembers(ids, keep);
  }

  /** A click while picking squads at canvas pixel (px, py). `keep` (Shift) leaves the tool out. */
  pickClick(px: number, py: number, keep: boolean): void {
    this.sync();
    const sq = this.deps.squadAt(px, py);
    if (!sq) {
      this.deps.selection.ui.toast('Click one of your own squads');
      return;
    }
    this.pickMembers([sq.id], keep);
  }

  /** Follow UiState.tool (call every frame and before handling input). */
  sync(): void {
    const ui = this.deps.selection.ui;
    let t = ui.tool;
    if (t?.kind === 'plantForest' || t?.kind === 'rallyPoint') {
      const b = this.deps.world.getBuilding(t.building);
      if (!b || b.state !== 'done' || b.owner !== this.deps.player || this.deps.selection.building !== t.building) {
        ui.setTool(null);
        t = null;
      }
    }
    if (t !== null && (t.kind === 'army' || t.kind === 'armyPick') && t.army >= 0) {
      const a = this.deps.world.getArmy(t.army);
      if (!a || a.owner !== this.deps.player) {
        ui.setTool(null);
        t = null;
      }
    }
    if (t === this.tool) return;
    this.tool = t;
    this.mode =
      t === null
        ? 'none'
        : t.kind === 'army'
          ? TARGET_MODE[t.order]
          : t.kind === 'armyPick'
            ? 'squad'
            : t.kind === 'digIn'
              ? 'facing'
              : t.kind === 'attackArea'
                ? 'area'
                : 'point';
    this.pressing = false;
    this.dragged = false;
    this.drawn.length = 0;
    this.clicked.length = 0;
    this.cities.length = 0;
    this.firstCityPoint = undefined;
    this.hintA = Number.NaN;
  }

  /** Left button down at ground point `g` (null off the map). */
  press(g: Vec2 | null): void {
    this.sync();
    if (!this.tool || !g) return;
    this.pressing = true;
    this.dragged = false;
    this.ax = g.x;
    this.az = g.z;
    this.drawn.length = 0;
    if (this.mode === 'line' || this.mode === 'route') this.drawn.push({ x: g.x, z: g.z });
  }

  /** Pointer moved with the left button held. */
  drag(g: Vec2 | null): void {
    if (!this.pressing || !g) return;
    if (!this.dragged && Math.hypot(g.x - this.ax, g.z - this.az) >= DRAG_MIN_M) this.dragged = true;
    if ((this.mode === 'line' || this.mode === 'route') && this.dragged) addLinePoint(this.drawn, g.x, g.z, LINE_STEP);
  }

  /** Left button up at canvas pixel (px, py), ground point `g`. */
  release(px: number, py: number, g: Vec2 | null): void {
    if (!this.pressing) return;
    this.pressing = false;
    const t = this.tool;
    if (!t) return;
    const { world } = this.deps;
    switch (this.mode) {
      case 'region':
        if (g) this.pickRegion(g.x, g.z);
        return;
      case 'city':
      case 'cities': {
        const c = this.cityUnder(px, py, g);
        if (c) this.pickCity(c, g ?? undefined);
        else this.deps.selection.ui.toast(t.kind === 'army' && t.order === 'defendCity' ? 'Click one of your cities' : 'Click an enemy city');
        return;
      }
      case 'point':
        if (!g) return;
        if (t.kind === 'attackMove') this.deps.attackMoveAt(px, py, g);
        else if (t.kind === 'rallyPoint') this.pickRally(t.building, g.x, g.z);
        else if (t.kind === 'plantForest') this.pickForest(t.building, g.x, g.z);
        else if (t.kind === 'disarm') this.pickTrap(g.x, g.z);
        else this.completeArmy({ mode: 'point', ...xz(objectivePoint(world, g.x, g.z)) }, g);
        return;
      case 'squad': {
        if (t.kind === 'armyPick') {
          this.pickClick(px, py, false);
          return;
        }
        const sq = this.deps.squadAt(px, py);
        if (sq) this.pickEscort(sq, g ?? undefined);
        else this.deps.selection.ui.toast('Click one of your squads');
        return;
      }
      case 'circle':
        this.completeArmy({ mode: 'circle', x: this.ax, z: this.az, r: g ? holdRadius(this.ax, this.az, g.x, g.z) : ARMY.holdRadius });
        return;
      case 'area':
        if (t.kind === 'attackArea') this.squadArea(this.ax, this.az);
        else this.completeArmy({ mode: 'area', x: this.ax, z: this.az, r: this.areaRadius() });
        return;
      case 'facing': {
        const facing = g ? dragFacing(this.ax, this.az, g.x, g.z, this.deps.camera.yaw) : this.deps.camera.yaw;
        if (t.kind === 'digIn') this.digIn(facing);
        else this.completeArmy({ mode: 'facing', x: this.ax, z: this.az, facing });
        return;
      }
      case 'line':
      case 'route': {
        if (g && this.dragged) {
          addLinePoint(this.drawn, g.x, g.z, 1);
          if (lineLength(this.drawn) >= LINE_MIN_LENGTH) {
            this.completeLine(this.drawn);
            return;
          }
        }
        // A click: one more point of a line or route clicked point by point.
        if (g) addLinePoint(this.clicked, g.x, g.z, 2);
        this.drawn.length = 0;
        this.hintA = Number.NaN;
        return;
      }
      case 'none':
        return;
    }
  }

  /** Right press: send a picked city list, line or route; with nothing picked, cancel the tool. */
  right(): void {
    this.sync();
    if (!this.tool) return;
    if (!this.finish()) this.cancel();
  }

  /** Enter: send a picked city list, line or route. True when something was sent or refused. */
  finish(): boolean {
    this.sync();
    if (!this.tool || this.pressing) return false;
    if (this.mode === 'cities' && this.cities.length > 0) {
      this.completeArmy({ mode: 'cities', cities: this.cities }, this.firstCityPoint);
      return true;
    }
    if ((this.mode === 'line' || this.mode === 'route') && this.clicked.length >= 2) {
      this.completeLine(this.clicked);
      return true;
    }
    return false;
  }

  /** Forget a press without picking (the drag was cancelled; the tool stays out). */
  dropPress(): void {
    this.pressing = false;
    this.dragged = false;
    this.drawn.length = 0;
  }

  cancel(): void {
    this.pressing = false;
    this.deps.selection.ui.setTool(null);
    this.sync();
  }

  /** A minimap click at map point (x, z): `button` 0 picks, 2 sends or cancels. True when it was used. */
  pickPoint(x: number, z: number, button: number): boolean {
    this.sync();
    const t = this.tool;
    if (!t) return false;
    if (button === 2) {
      this.right();
      return true;
    }
    if (button !== 0) return false;
    switch (this.mode) {
      case 'region':
        this.pickRegion(x, z);
        return true;
      case 'city':
      case 'cities': {
        const c = cityAtPointFor(this.deps.world, this.deps.player, x, z);
        if (c) this.pickCity(c, { x, z });
        else this.deps.selection.ui.toast('Click a city');
        return true;
      }
      case 'point':
        if (t.kind === 'disarm') return false;
        if (t.kind === 'rallyPoint') {
          this.pickRally(t.building, x, z);
          return true;
        }
        if (t.kind === 'plantForest') {
          this.pickForest(t.building, x, z);
          return true;
        }
        if (t.kind === 'attackMove') {
          this.deps.attackMoveAt(Number.NaN, Number.NaN, { x, z });
          return true;
        }
        this.completeArmy({ mode: 'point', ...xz(objectivePoint(this.deps.world, x, z)) }, { x, z });
        return true;
      case 'circle':
        this.completeArmy({ mode: 'circle', x, z, r: ARMY.holdRadius });
        return true;
      case 'area':
        if (t.kind === 'attackArea') this.squadArea(x, z);
        else this.completeArmy({ mode: 'area', x, z, r: this.areaRadius() });
        return true;
      case 'facing':
        if (t.kind === 'digIn') return false;
        this.completeArmy({ mode: 'facing', x, z, facing: this.deps.camera.yaw });
        return true;
      case 'line':
      case 'route':
        addLinePoint(this.clicked, x, z, 2);
        this.hintA = Number.NaN;
        return true;
      default:
        return false;
    }
  }

  /** Per frame: the cursor hint and the ground preview. `g` is the ground under the cursor (null off the map). */
  update(g: Vec2 | null, clientX: number, clientY: number, inside: boolean): void {
    this.sync();
    if (!this.tool) {
      this.note.hide();
      this.overlay.hide();
      return;
    }
    this.hasCursor = g !== null;
    if (g) {
      this.cx = g.x;
      this.cz = g.z;
    }
    this.refreshHint();
    if (inside && this.hint !== '') this.note.show(this.hint, clientX, clientY);
    else this.note.hide();
    if (this.overlay.begin(this.deps.camera.camera)) this.drawPreview();
  }

  // ---- Picks ----

  private pickRally(building: number, x: number, z: number): void {
    this.deps.issue({ kind: 'setRally', player: this.deps.player, building, x, z });
    this.deps.showRally?.(building, x, z);
    this.cancel();
  }

  private pickForest(building: number, x: number, z: number): void {
    const { world, player, selection, issue } = this.deps;
    const plan = forestPlan(world, player, { x, z });
    if (typeof plan === 'string') return selection.ui.toast(plan);
    issue({ kind: 'districtProject', player, building, project: PLANT_FOREST.id, target: { x, z } });
    this.cancel();
    selection.ui.toast(`Planting ordered · ${plan.length} trees · ${FOREST_GROWTH} s`, 'info');
  }

  private pickRegion(x: number, z: number): void {
    const region = regionAt(this.deps.world.map, x, z);
    if (region < 0) {
      this.deps.selection.ui.toast('This map has no regions');
      return;
    }
    this.completeArmy({ mode: 'region', region }, { x, z });
  }

  /** The city under the cursor: a Town Hall hit by the ray, else the city of the ground point. */
  private cityUnder(px: number, py: number, g: Vec2 | null): City | null {
    const b = this.deps.buildingAt(px, py);
    if (b && b.type === 'town_hall') {
      const c = this.deps.world.getCity(b.city);
      if (c) return c;
    }
    return g ? cityAtPointFor(this.deps.world, this.deps.player, g.x, g.z) : null;
  }

  private pickCity(c: City, point?: Vec2): void {
    const t = this.tool;
    if (!t || t.kind !== 'army') return;
    const why = cityTargetProblem(this.deps.world, this.deps.player, t.order, c);
    if (why !== '') {
      this.deps.selection.ui.toast(why);
      return;
    }
    if (this.mode === 'cities') {
      if (this.cities.includes(c.id)) {
        this.deps.selection.ui.toast(`${c.name} is on the list already`);
        return;
      }
      if (this.cities.length === 0 && point) this.firstCityPoint = { ...point };
      this.cities.push(c.id);
      this.hintA = Number.NaN;
      return;
    }
    this.completeArmy({ mode: 'city', city: c.id }, point);
  }

  private pickEscort(sq: Squad, point?: Vec2): void {
    const t = this.tool;
    if (!t || t.kind !== 'army') return;
    if (sq.owner !== this.deps.player) {
      this.deps.selection.ui.toast('Click one of your squads');
      return;
    }
    if (t.army >= 0 && sq.army === t.army) {
      this.deps.selection.ui.toast('That squad is in this army');
      return;
    }
    this.completeArmy({ mode: 'squad', squad: sq.id }, point);
  }

  /**
   * Add to army: the own squads of `ids` that may join and are not in it yet join (one of another army
   * moves over). Remove from army: the own squads of `ids` in the army (any army for -1) leave it. A pick
   * that takes no squad shows why and keeps the tool out; otherwise the tool closes unless `keep`.
   */
  private pickMembers(ids: readonly number[], keep: boolean): void {
    const t = this.tool;
    if (!t || t.kind !== 'armyPick') return;
    const { world, player, issue, selection } = this.deps;
    const ui = selection.ui;
    const army = t.army >= 0 ? world.getArmy(t.army) : undefined;
    const out: number[] = [];
    for (const id of ids) {
      const sq = world.getSquad(id);
      if (!sq || sq.destroyed || sq.owner !== player) continue;
      if (t.add ? sq.army !== t.army && joinsArmies(sq) && sq.garrison < 0 : sq.army >= 0 && (t.army < 0 || sq.army === t.army)) out.push(id);
    }
    if (out.length === 0) {
      if (ids.length === 0) ui.toast(t.add ? 'Click or box your own squads' : 'Click a squad of the army');
      else if (t.add && army) ui.toast(addProblem(world, player, army, ids));
      else ui.toast(army ? `Click a squad of ${army.name}` : 'Click a squad in an army');
      return;
    }
    if (t.add) issue({ kind: 'armyAdd', player, army: t.army, squadIds: out });
    else issue({ kind: 'armyRemove', player, squadIds: out });
    if (!keep) ui.setTool(null);
    this.sync();
  }

  private pickTrap(x: number, z: number): void {
    const { world, player, selection } = this.deps;
    const trap = enemyTrapAt(world, player, x, z);
    if (!trap) {
      selection.ui.toast('Click an enemy trap you have found');
      return;
    }
    const ids = this.ownSelected(canDisarm);
    if (ids.length === 0) {
      selection.ui.toast('Needs engineers or scouts');
      selection.ui.setTool(null);
      return;
    }
    this.deps.issue({ kind: 'disarmTrap', squadIds: ids, trap: trap.id });
    selection.ui.setTool(null);
  }

  private digIn(facing: number): void {
    const ids = this.ownSelected((sq) => sq.type.role === 'military');
    const ui = this.deps.selection.ui;
    if (ids.length === 0) ui.toast('Select military squads first');
    else this.deps.issue({ kind: 'digIn', squadIds: ids, facing });
    ui.setTool(null);
  }

  private completeLine(points: readonly Vec2[]): void {
    const simple = simplifyLine(points);
    if (simple.length < 2) {
      this.deps.selection.ui.toast('Draw a longer line');
      return;
    }
    this.completeArmy(this.mode === 'route' ? { mode: 'route', points: simple } : { mode: 'line', points: simple });
  }

  /** Build and send the army order; the tool closes when it went out. */
  private completeArmy(target: OrderTarget, point?: Vec2): void {
    const t = this.tool;
    if (!t || t.kind !== 'army') return;
    const { world, issue, player, selection } = this.deps;
    const order = makeOrder(t.order, t.push, target);
    if (order === null) {
      selection.ui.toast('That target does not fit the order');
      return;
    }
    const toast = (text: string): void => selection.ui.toast(text);
    if (sendArmyOrder(world, issue, toast, player, t.army, order)) {
      if (point) this.deps.armyIssued?.(t.army, order, point);
      selection.ui.setTool(null);
    }
    this.sync();
  }

  /** Attack Area radius for the tool's army (Send All: the widest army's), or for the selected squads (the squad bar's tool). */
  private areaRadius(): number {
    const t = this.tool;
    const { world, player } = this.deps;
    if (t !== null && t.kind === 'attackArea') return areaPartyRadius(areaParty(world, player, this.ownSquads()));
    return areaRadiusFor(world, player, t !== null && t.kind === 'army' ? t.army : -1);
  }

  /** The squad bar's Attack Area at (x, z): the free squads as a group, the armies of the others by army order. */
  private squadArea(x: number, z: number): void {
    const { world, player, issue, selection } = this.deps;
    const { cmds, refusal } = attackAreaCommands(world, player, this.ownSquads(), x, z);
    if (refusal !== null) selection.ui.toast(refusal);
    for (const cmd of cmds) issue(cmd);
    if (cmds.length > 0) selection.ui.setTool(null);
    this.sync();
  }

  /** The own selected squads. */
  private ownSquads(): Squad[] {
    const { world, selection, player } = this.deps;
    const out: Squad[] = [];
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (sq && sq.owner === player && !sq.destroyed) out.push(sq);
    }
    return out;
  }

  /** Own selected squads that pass `keep`. */
  private ownSelected(keep: (sq: Squad) => boolean): number[] {
    const { world, selection, player } = this.deps;
    const out: number[] = [];
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (sq && sq.owner === player && keep(sq)) out.push(sq.id);
    }
    return out;
  }

  // ---- Hint and preview ----

  private refreshHint(): void {
    const t = this.tool!;
    const { world } = this.deps;
    if (t.kind === 'rallyPoint') {
      this.setHint(0, 0, 'Click to set the rally point. Right click cancels.');
      return;
    }
    if (t.kind === 'plantForest') {
      if (!this.hasCursor) {
        this.setHint(NaN, 0, 'Choose open ground inside your borders. Dense trees block all troops. Right click cancels');
        return;
      }
      const x = world.map.nav.cellX(this.cx), z = world.map.nav.cellZ(this.cz);
      if (this.hintA === x && this.hintB === z && world.tick - this.plantingTick < 3) return;
      this.plantingTick = world.tick;
      this.planting = forestPlan(world, this.deps.player, { x: this.cx, z: this.cz });
      this.setHint(x, z, typeof this.planting === 'string' ? this.planting :
        `Plant ${this.planting.length} trees · Blocks movement · Harvest in ${FOREST_GROWTH} s · Right click cancels`);
      return;
    }
    if (t.kind === 'digIn') {
      if (this.hintA !== -2) this.setHint(-2, 0, 'Click to dig in facing away from the camera, or drag toward the enemy');
      return;
    }
    if (t.kind === 'attackMove') {
      if (this.hintA !== -3) this.setHint(-3, 0, 'Attack Move: click the ground, or an enemy building to attack it. Right click cancels');
      return;
    }
    if (t.kind === 'attackArea') {
      if (this.hintA !== -5) this.setHint(-5, 0, 'Attack Area: click the ground. Every enemy in the circle is attacked. Right click cancels');
      return;
    }
    if (t.kind === 'armyPick') {
      if (this.hintA !== -4) {
        const name = t.army >= 0 ? (world.getArmy(t.army)?.name ?? 'the army') : 'its army';
        this.setHint(
          -4,
          0,
          t.add
            ? `Add to ${name}: click or box your squads. Shift keeps adding. Right click cancels`
            : `Remove from ${name}: click or box its squads. Shift keeps removing. Right click cancels`,
        );
      }
      return;
    }
    if (t.kind === 'disarm') {
      const trap = this.hasCursor ? enemyTrapAt(world, this.deps.player, this.cx, this.cz) : null;
      const id = trap ? trap.id : -1;
      if (id !== this.hintA) this.setHint(id, 0, trap ? 'Click to disarm this trap' : 'Click an enemy trap you have found');
      return;
    }
    // What the cursor is over: a region or a city for those modes, else nothing.
    const picked = this.mode === 'cities' ? this.cities.length : this.clicked.length;
    let over = -1;
    let city: City | null = null;
    if (this.mode === 'region' && this.hasCursor) over = regionAt(world.map, this.cx, this.cz);
    else if ((this.mode === 'city' || this.mode === 'cities') && this.hasCursor) {
      city = cityAtPointFor(world, this.deps.player, this.cx, this.cz);
      over = city ? city.id : -1;
    }
    if (over === this.hintA && picked === this.hintB) return;
    let extra = '';
    if (this.mode === 'region' && over >= 0) extra = regionLabel(world, over);
    else if (city) {
      const why = cityTargetProblem(world, this.deps.player, t.order, city);
      extra = why === '' ? city.name : `${city.name}: ${why}`;
    }
    const name = t.army >= 0 ? (world.getArmy(t.army)?.name ?? 'Army') : 'All armies';
    const order = ARMY_ORDERS[t.order].name + (t.order === 'frontLine' ? (t.push ? ' (push)' : ' (hold)') : '');
    this.setHint(over, picked, `${name}, ${order}: ${extra !== '' ? extra : targetHint(t.order, picked)}`);
  }

  private setHint(a: number, b: number, text: string): void {
    this.hintA = a;
    this.hintB = b;
    this.hint = text;
  }

  private drawPreview(): void {
    const o = this.overlay;
    const live = this.hasCursor;
    switch (this.mode) {
      case 'circle':
        if (this.pressing) o.circle(this.ax, this.az, live ? holdRadius(this.ax, this.az, this.cx, this.cz) : ARMY.holdRadius);
        else if (live) o.circle(this.cx, this.cz, ARMY.holdRadius);
        return;
      case 'area':
        if (live) o.circle(this.pressing ? this.ax : this.cx, this.pressing ? this.az : this.cz, this.areaRadius(), OVERLAY_BAD);
        return;
      case 'facing':
        if (this.pressing && this.dragged && live) o.arrow(this.ax, this.az, this.cx, this.cz);
        else if (live) {
          const yaw = this.deps.camera.yaw;
          o.arrow(this.cx, this.cz, this.cx + Math.sin(yaw) * FACING_ARROW, this.cz + Math.cos(yaw) * FACING_ARROW);
        }
        return;
      case 'line':
      case 'route': {
        const drawing = this.pressing && this.dragged;
        const points = drawing ? this.drawn : this.clicked;
        o.polyline(points, live ? this.cx : NaN, live ? this.cz : NaN, this.mode === 'route');
        return;
      }
      case 'cities': {
        const world = this.deps.world;
        for (let i = 0; i < this.cities.length; i++) {
          const c = world.getCity(this.cities[i]!);
          if (!c) continue;
          const hall = world.getBuilding(c.townHall);
          o.badge(hall ? hall.x : c.x, hall ? hall.z : c.z, i + 1);
        }
        return;
      }
      case 'point': {
        const t = this.tool;
        if (!live || !t) return;
        if (t.kind === 'rallyPoint') {
          o.circle(this.cx, this.cz, 3);
          return;
        }
        if (t.kind === 'plantForest') {
          const valid = typeof this.planting !== 'string';
          o.circle(this.cx, this.cz, FOREST_RADIUS, valid ? '#7eea8a' : OVERLAY_BAD);
          if (typeof this.planting !== 'string') for (const tree of this.planting) o.dot(tree.x, tree.z, '#a2fc98');
          return;
        }
        if (t.kind === 'disarm') {
          const trap = enemyTrapAt(this.deps.world, this.deps.player, this.cx, this.cz);
          if (trap) o.circle(trap.x, trap.z, 3, OVERLAY_BAD);
          return;
        }
        if (t.kind === 'attackMove') {
          o.circle(this.cx, this.cz, 6, OVERLAY_BAD);
          return;
        }
        const obj = objectiveAt(this.deps.world, this.cx, this.cz, OBJECTIVE_SNAP);
        if (obj) o.circle(obj.x, obj.z, 10);
        return;
      }
      default:
        return;
    }
  }
}

const xz = (p: { x: number; z: number }): { x: number; z: number } => ({ x: p.x, z: p.z });

function regionLabel(world: World, id: number): string {
  for (const r of world.map.regions) if (r.id === id) return r.name;
  return 'the wilds';
}

/** True when an order kind starts a target tool (it needs a pick before it can be sent). */
export function needsTarget(kind: ArmyOrderKind): boolean {
  return TARGET_MODE[kind] !== 'none';
}
