// Delete button (play-test round 11, sim/demolish): the building panel and the squad bar each show one for
// own buildings and own squads. The first press (a click or the Delete key) arms it: a small red note pops
// up above the button ("Click again to delete"). A second press while armed deletes. It disarms by itself
// after ARM_MS, and the panels disarm it when the selection changes.

import type { HotkeyAction } from '../input/UiState';
import { COLLAPSE_TIME, deleteProblem } from '../sim/demolish';
import type { Building, Command } from '../sim/types';
import type { World } from '../sim/World';
import { iconOr } from './iconFiles';
import { el } from './dom';
import { iconButton, setKeyCap, type ActionSet } from './panelKit';

/** How long a first press stays armed (ms). */
export const ARM_MS = 3000;
/** The keyboard key that presses Delete (a panel hotkey, routed by input/hotkeys.ts). */
export const DELETE_KEY = 'Delete';

/** A rubbish bin. */
export const DELETE_ICON = iconOr(
  'commands',
  'delete',
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M2.6 4h10.8M6.2 4V2.4h3.6V4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M3.8 4.6l.8 9.4h6.8l.8-9.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
    '<path d="M6.6 6.8v4.8M9.4 6.8v4.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
    '</svg>',
);

/** The note text for a press by click or by key. */
export const armNote = (byKey: boolean): string => (byKey ? 'Press Delete again to delete' : 'Click again to delete');

/** The armed state of one Delete button and the note above it. */
export class DeleteArm {
  readonly button: HTMLButtonElement;
  /** The small red note above the button (a child of it, shown while armed). */
  readonly note: HTMLSpanElement;
  private armedFlag = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(button: HTMLButtonElement) {
    this.button = button;
    this.note = el('span', 'rw-del-note');
    this.note.hidden = true;
    button.append(this.note);
  }

  get armed(): boolean {
    return this.armedFlag;
  }

  /** A press: arms on the first, returns true on the second (delete now, and disarmed again). */
  press(byKey: boolean): boolean {
    if (this.armedFlag) {
      this.disarm();
      return true;
    }
    this.armedFlag = true;
    this.note.textContent = armNote(byKey);
    this.note.hidden = false;
    this.button.classList.add('armed');
    this.timer = setTimeout(() => this.disarm(), ARM_MS);
    return false;
  }

  /** Back to unarmed: the note goes. */
  disarm(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.armedFlag) return;
    this.armedFlag = false;
    this.note.hidden = true;
    this.button.classList.remove('armed');
  }
}

/** Tooltip head of a building's Delete button. */
export function deleteTitle(name: string, site: boolean): string {
  const back = site ? 'An unfinished building gives back what Cancel would.' : 'Nothing is given back.';
  return `Delete: press twice (click or the Delete key) to pull the ${name} down. It comes down over ${COLLAPSE_TIME} seconds and leaves no ruin. ${back}`;
}

/** The building panel's Delete: its armed state and the hotkey that presses it. */
export interface BuildingDelete {
  arm: DeleteArm;
  key: HotkeyAction;
}

/**
 * Make the Delete button of own building `b` (named `name`) in `parent`: greyed with the sim's reason
 * (sim/demolish deleteProblem, a finished Town Hall for one), pressed twice it issues `deleteBuilding`
 * and calls `done` (the panel drops the selection).
 */
export function buildingDeleteButton(
  world: World,
  player: number,
  b: Building,
  name: string,
  parent: HTMLElement,
  actions: ActionSet,
  issue: (cmd: Command) => void,
  done: () => void,
): BuildingDelete {
  const btn = iconButton('rw-ibtn-sm rw-danger rw-delete-btn', DELETE_ICON, 'Delete');
  setKeyCap(btn.kbd, DELETE_KEY);
  parent.append(btn.root);
  const arm = new DeleteArm(btn.root);
  let byKey = false;
  const action = actions.add(
    btn.root,
    deleteTitle(name, b.state === 'site'),
    () => deleteProblem(world, player, b),
    () => {
      if (!arm.press(byKey)) return;
      issue({ kind: 'deleteBuilding', player, building: b.id });
      done();
    },
  );
  const key: HotkeyAction = () => {
    byKey = true;
    actions.press(action, false);
    byKey = false;
  };
  return { arm, key };
}
