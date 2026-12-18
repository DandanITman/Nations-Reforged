import type { Vec2 } from '../core/math';
import type { FortPlan } from '../sim/forts';
import { spanGreatWall, surveyGreatWall, WALL_TURN, wallStartProblem } from '../sim/forts/greatWall';
import type { CursorNote } from '../ui/CursorNote';
import { costText } from '../ui/econText';
import type { PlacementDeps } from './PlacementMode';

/** Pin a map-wide preview, turn it, then commit. Shift-click opts into
 * hand-drawn corners so the original precision surveying remains available. */
export class WallSurveyMode {
  private readonly path: Vec2[] = [];
  private route: Vec2[] = [];
  private turns = 0;
  private manual = false;
  private cursor: Vec2 | null = null;
  private plan: FortPlan | null = null;
  private hint = '';
  private reason = '';
  private recheck = 0;

  constructor(private deps: PlacementDeps, private note: CursorNote) {
    deps.camera.surveyView();
  }

  end(): void {
    this.note.root.style.maxWidth = '';
    this.note.root.style.whiteSpace = '';
    this.deps.selection.ui.setFortGhost(null, false);
  }

  update(dt: number, hit: Vec2 | null, px: number, py: number): void {
    const { world, player, selection } = this.deps;
    if (!hit) {
      this.cursor = null;
      this.note.hide();
      selection.ui.setFortGhost(null, false);
      return;
    }
    // Let the line reach exactly to the map rim without requiring a sub-pixel click.
    const snap = (v: number, max: number) => v < 5 ? 0 : v > max - 5 ? max : Math.round(v);
    const x = snap(hit.x, world.map.width), z = snap(hit.z, world.map.depth);
    this.recheck -= dt;
    const pinned = this.path.length > 0 && !this.manual;
    const changed = !this.cursor || !pinned && (this.cursor.x !== x || this.cursor.z !== z);
    // The click location is still needed to switch to a hand-drawn bend,
    // but moving the mouse alone doesn't change a pinned automatic line.
    this.cursor = { x, z };
    if (changed || this.recheck <= 0) {
      this.recheck = 0.33;
      if (this.manual && this.path.length > 0) {
        const { plan, problem } = surveyGreatWall(world, player, [...this.path, this.cursor]);
        this.plan = plan;
        this.reason = problem;
        this.hint = Math.round(plan.wallLength) + ' m · ' + plan.towers + ' towers · ' + plan.gates + (plan.gates === 1 ? ' gate\n' : ' gates\n') +
          costText(plan.cost) + ' total, billed in sections\nClick to commission · ' +
          (this.path.length < 31 ? 'Shift-click to bend · ' : 'Bend limit · ') + 'Backspace undo';
      } else {
        const auto = spanGreatWall(world,player,this.path[0] ?? this.cursor,this.turns*WALL_TURN);
        this.route = auto.route;
        this.plan = auto.plan;
        this.reason = auto.problem;
        this.hint = 'Great Wall · ' + Math.round(auto.plan.wallLength) + ' m · ' + auto.plan.towers + ' beacons\n' +
          costText(auto.plan.cost) + ' total, billed in sections\n' +
          (this.path.length ? 'Click to commission · Backspace to unpin' : 'Click to pin · Shift-click to draw by hand') +
          '\nQ / E rotate by 15° · Esc cancels';
      }
      this.note.root.style.maxWidth = 'min(390px, 70vw)';
      this.note.root.style.whiteSpace = 'pre-line';
      selection.ui.setFortGhost(this.plan, !this.reason);
    }
    this.note.setBad(!!this.reason);
    this.note.show(this.reason ? this.reason + (this.manual ? '\nBackspace undo · Esc cancels' : '\nQ / E rotate · Shift-click for a custom route') : this.hint, px, py);
  }

  undo(): void {
    this.path.pop();
    if (!this.path.length) this.manual = false;
    this.cursor = null;
  }

  rotate(steps: number): void {
    this.turns = (this.turns-steps+36)%24-12;
    this.manual = false;
    if (this.path.length>1) this.path.splice(1);
    this.cursor = null;
  }

  place(bend: boolean): boolean {
    if (!this.cursor) return false;
    if (bend && !this.manual) {
      const first = this.path[0] ?? this.cursor;
      if (wallStartProblem(this.deps.world,this.deps.player,first)) return false;
      if (this.path.length && surveyGreatWall(this.deps.world,this.deps.player,[first,this.cursor]).problem) return false;
      this.manual = true;
    } else if (this.reason) return false;
    if (!this.path.length || bend) {
      if (this.path.length < 31) this.path.push(this.cursor);
      this.cursor = null;
      return false;
    }
    this.deps.issue(this.manual
      ? {kind:'greatWall', player:this.deps.player, route:[...this.path, this.cursor]}
      : {kind:'greatWall', player:this.deps.player, route:this.route, auto:true, turns:this.turns});
    return true;
  }
}
