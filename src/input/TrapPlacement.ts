// Trap placement mode (docs/TECH.md sections 23.3 and 23.4): like building placement, a ghost follows the
// cursor, green when the trap can go there and red with the reason under the cursor when not. Step traps go
// on the ground; gate and tower traps need the cursor on an own finished gate or tower, which becomes their
// host (the ghost then sits on it). A left click places the trap; the sim pays for it and arms it.

import { getTrap, type TrapDef } from '../data/traps';
import type { BuildingRenderer } from '../render/buildings/BuildingRenderer';
import { trapProblem } from '../sim/forts';
import type { Building, Command } from '../sim/types';
import type { World } from '../sim/World';
import { CursorNote } from '../ui/CursorNote';
import { shortfallText } from '../ui/econText';
import { snapToGrid } from './placement';
import { hostHint, trapHostFor } from './trapPick';

export interface TrapPlacementDeps {
  world: World;
  player: number;
  buildings: BuildingRenderer;
  issue: (cmd: Command) => void;
  /** Parent for the reason note under the cursor. */
  overlay: HTMLElement;
}

/** Validity is re-checked at least this often while the ghost rests (s): resources and hosts change. */
const RECHECK = 0.25;

export class TrapPlacement {
  private readonly deps: TrapPlacementDeps;
  private readonly note: CursorNote;
  private def: TrapDef | null = null;
  private x = 0;
  private z = 0;
  private host = -1;
  private hasPoint = false;
  private valid = false;
  private reason = '';
  private sinceCheck = 0;
  private checkedX = Number.NaN;
  private checkedZ = Number.NaN;
  private checkedHost = -2;
  private ghostShown = false;
  private ghostX = Number.NaN;
  private ghostZ = Number.NaN;
  private ghostValid = false;

  constructor(deps: TrapPlacementDeps) {
    this.deps = deps;
    this.note = new CursorNote(deps.overlay);
  }

  get active(): boolean {
    return this.def !== null;
  }

  /** Trap type being placed, or null. */
  get current(): string | null {
    return this.def ? this.def.id : null;
  }

  /** True when the trap goes on a gate or tower (the controller then picks buildings under the cursor). */
  get needsHost(): boolean {
    return this.def !== null && this.def.trigger !== 'step';
  }

  begin(id: string): void {
    this.def = getTrap(id) ?? null;
    this.hasPoint = false;
    this.checkedX = Number.NaN;
    this.ghostShown = false;
  }

  end(): void {
    if (this.def === null) return;
    this.def = null;
    this.hasPoint = false;
    this.hideGhost();
    this.note.hide();
  }

  /**
   * Per frame. `hit` is the ground point under the cursor (null off the map or canvas); `under` is the
   * building under the cursor (gate and tower traps only). (clientX, clientY) place the reason note.
   */
  update(dt: number, hit: { x: number; z: number } | null, under: Building | null, clientX: number, clientY: number): void {
    const def = this.def;
    if (def === null) return;
    this.sinceCheck += dt;
    const { player } = this.deps;
    const host = trapHostFor(under, player, def.trigger);
    if (host >= 0 && under) {
      this.x = under.x;
      this.z = under.z;
    } else if (hit) {
      this.x = snapToGrid(hit.x);
      this.z = snapToGrid(hit.z);
    } else {
      this.hasPoint = false;
      this.hideGhost();
      this.note.hide();
      return;
    }
    this.host = host;
    this.hasPoint = true;
    if (this.x !== this.checkedX || this.z !== this.checkedZ || host !== this.checkedHost || this.sinceCheck >= RECHECK) {
      this.checkedX = this.x;
      this.checkedZ = this.z;
      this.checkedHost = host;
      this.sinceCheck = 0;
      this.reason = this.blockReason(def, host);
      this.valid = this.reason === '';
    }
    this.showGhost(def.id);
    if (this.valid) this.note.hide();
    else this.note.show(this.reason, clientX, clientY);
  }

  /** Left click: place the trap here. True when the order went out. */
  place(): boolean {
    const def = this.def;
    if (def === null || !this.hasPoint || !this.valid) return false;
    this.deps.issue({ kind: 'placeTrap', player: this.deps.player, trap: def.id, x: this.x, z: this.z, host: this.host });
    // Re-check at once: the spot or host may now be taken.
    this.checkedX = Number.NaN;
    return true;
  }

  /** Why the trap cannot go here ('' when it can): a missing host, the price, then the sim's own rules. */
  private blockReason(def: TrapDef, host: number): string {
    const { world, player } = this.deps;
    if (def.trigger !== 'step' && host < 0) return hostHint(def.trigger);
    const short = shortfallText(def.cost, world.player(player).resources);
    if (short !== '') return short;
    return trapProblem(world, player, def.id, this.x, this.z, host) ?? '';
  }

  private showGhost(id: string): void {
    if (this.ghostShown && this.ghostX === this.x && this.ghostZ === this.z && this.ghostValid === this.valid) return;
    this.ghostShown = true;
    this.ghostX = this.x;
    this.ghostZ = this.z;
    this.ghostValid = this.valid;
    this.deps.buildings.setTrapGhost(id, this.x, this.z, this.valid);
  }

  private hideGhost(): void {
    if (!this.ghostShown) return;
    this.ghostShown = false;
    this.deps.buildings.setTrapGhost(null, 0, 0, false);
  }
}
