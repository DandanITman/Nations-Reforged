// The tutorial list (docs/TECH.md section 29): one card per lesson with its number, name, what it
// teaches, its rough length and a mark when this browser has finished it. Built into `root` (the main
// menu's Tutorial page); a click hands the lesson's GameOptions to `onStart`.

import type { GameOptions } from '../game/Game';
import { el } from '../ui/dom';
import { iconOr } from '../ui/iconFiles';
import { TUTORIAL_SPECS } from './defs';
import { tutorialOptions } from './options';
import { finishedTutorials } from './progress';
import './tutorial.css';

export { tutorialOptions } from './options';

export interface TutorialMenu {
  readonly root: HTMLDivElement;
  show(): void;
  hide(): void;
  dispose(): void;
}

const CHECK_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Build the tutorial list into `root`. `onStart` gets the chosen lesson's match options. */
export function tutorialMenu(root: HTMLElement, onStart: (options: GameOptions) => void): TutorialMenu {
  const box = el('div', 'rw-tutmenu');
  box.append(el('div', 'rw-tutmenu-intro', 'Four short lessons, each a small match with a guide card. Start with Command if you are new.'));
  const list = el('div', 'rw-tutmenu-list');
  const done = new Set(finishedTutorials());
  TUTORIAL_SPECS.forEach((spec, i) => {
    const b = el('button', 'rw-menu-btn rw-tutmenu-item');
    b.type = 'button';
    const num = el('span', 'rw-tutmenu-num', String(i + 1));
    const body = el('span', 'rw-tutmenu-body');
    body.append(el('span', 'rw-tutmenu-name', spec.name), el('span', 'rw-tutmenu-help', spec.help));
    const side = el('span', 'rw-tutmenu-side');
    if (done.has(spec.id)) {
      const mark = el('span', 'rw-tutmenu-done');
      mark.innerHTML = iconOr('hud', 'check', CHECK_ICON);
      mark.append(el('span', '', 'Done'));
      side.append(mark);
    }
    side.append(el('span', 'rw-tutmenu-time', `${spec.minutes} min`));
    b.append(num, body, side);
    b.title = `Start the ${spec.name} lesson`;
    b.addEventListener('click', () => onStart(tutorialOptions(spec.id)));
    list.append(b);
  });
  box.append(list);
  root.append(box);
  return {
    root: box,
    show(): void {
      box.hidden = false;
    },
    hide(): void {
      box.hidden = true;
    },
    dispose(): void {
      box.remove();
    },
  };
}
