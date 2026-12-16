import type { Vec2 } from '../core/math';
import type { FortPlan } from '../sim/forts';
import { surveyGreatWall, wallStartProblem } from '../sim/forts/greatWall';
import type { CursorNote } from '../ui/CursorNote';
import { costText } from '../ui/econText';
import type { PlacementDeps } from './PlacementMode';

/** First click chooses the start, Shift-clicks mark corners, a plain click commits the route. */
export class WallSurveyMode {
  private readonly path: Vec2[] = [];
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
    if (this.cursor?.x !== x || this.cursor.z !== z || this.recheck <= 0) {
      this.cursor = { x, z };
      this.recheck = 0.33;
      if (this.path.length > 0) {
        const { plan, problem } = surveyGreatWall(world, player, [...this.path, this.cursor]);
        this.plan = plan;
        this.reason = problem;
        this.hint = Math.round(plan.wallLength) + ' m · ' + plan.towers + ' towers · ' + plan.gates + (plan.gates === 1 ? ' gate\n' : ' gates\n') +
          costText(plan.cost) + ' total, billed in sections\nClick to commission · ' +
          (this.path.length < 31 ? 'Shift-click to bend · ' : 'Bend limit · ') + 'Q undo';
      } else {
        this.plan = { city: -1, owner: player, layout: 'tight', era: 2, cost: {}, towers: 1, gates: 0, wallLength: 0, buildTime: 0,
          pieces: [{ type: 'tower', x, z, rot: 0, w: 7, d: 7, height: 13 }] };
        this.hint = 'Great Wall · Click to start, then click to finish.\nShift-click to add bends · Esc cancels';
        this.reason = wallStartProblem(world, player, this.cursor);
      }
      this.note.root.style.maxWidth = 'min(390px, 70vw)';
      this.note.root.style.whiteSpace = 'pre-line';
      selection.ui.setFortGhost(this.plan, !this.reason);
    }
    this.note.setBad(!!this.reason);
    this.note.show(this.reason ? this.reason + (this.path.length ? '\nQ undo · Esc cancels' : '') : this.hint, px, py);
  }

  undo(): void {
    this.path.pop();
    this.cursor = null;
  }

  place(bend: boolean): boolean {
    if (!this.cursor || this.reason) return false;
    if (!this.path.length || bend) {
      if (this.path.length < 31) this.path.push(this.cursor);
      this.cursor = null;
      return false;
    }
    this.deps.issue({ kind: 'greatWall', player: this.deps.player, route: [...this.path, this.cursor] });
    return true;
  }
}
