// The main menu's Tutorial page (docs/TECH.md section 29): the tutorial module's own menu when it has one
// (src/tutorial/menu.ts: tutorialMenu(root, onStart)), else a list of TUTORIALS that starts each one with
// its match options (tutorialOptions(id) when the module has it, else a default skirmish) and
// GameOptions.tutorial set. The menu file is looked up by glob, so this page works with or without it.

import type { GameOptions } from '../game/Game';
import * as tutorial from '../tutorial';
import { el } from '../ui/dom';
import { buildOptions, defaultLobby } from './lobby';

type TutorialMenuFn = (root: HTMLElement, onStart: (options: GameOptions) => void) => unknown;
type TutorialOptionsFn = (id: string) => GameOptions | null | undefined;

/** The tutorial module's menu file, when there is one (an empty record otherwise). */
const MENU_MODULES = import.meta.glob<Record<string, unknown>>('../tutorial/menu.ts', { eager: true });

/** An exported function of a module, looked up by name (null when it has none). */
function exported<T>(mod: unknown, name: string): T | null {
  if (typeof mod !== 'object' || mod === null) return null;
  const v = (mod as Record<string, unknown>)[name];
  return typeof v === 'function' ? (v as T) : null;
}

/** The tutorial module's menu file, or null. */
const menuModule = (): unknown => Object.values(MENU_MODULES)[0] ?? null;

/** GameOptions for tutorial `id`. */
export function tutorialStart(id: string, debug: boolean): GameOptions {
  const fn = exported<TutorialOptionsFn>(menuModule(), 'tutorialOptions') ?? exported<TutorialOptionsFn>(tutorial, 'tutorialOptions');
  let base: GameOptions | null | undefined = null;
  try {
    base = fn?.(id);
  } catch (err) {
    console.warn('Tutorial options failed:', err);
  }
  return { ...(base ?? buildOptions(defaultLobby(), debug)), debug, tutorial: id };
}

export interface TutorialListDeps {
  debug: boolean;
  onStart(options: GameOptions): void;
  onBack(): void;
}

export class TutorialList {
  readonly root: HTMLDivElement;
  /** What the tutorial module's menu returned (disposed with the page when it can be). */
  private handle: unknown = null;

  constructor(parent: HTMLElement, deps: TutorialListDeps) {
    this.root = el('div', 'rw-menu-page rw-tutorials');
    this.root.append(el('h2', 'rw-menu-heading', 'Tutorial'));
    const host = el('div', 'rw-tutorials-host');
    const actions = el('div', 'rw-menu-actions');
    const back = el('button', 'rw-menu-btn', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => deps.onBack());
    actions.append(back);
    this.root.append(host, actions);
    parent.append(this.root);

    const start = (options: GameOptions): void => {
      deps.onStart({ ...options, debug: deps.debug });
    };
    const menuFn = exported<TutorialMenuFn>(menuModule(), 'tutorialMenu');
    if (menuFn !== null) {
      try {
        this.handle = menuFn(host, start);
        return;
      } catch (err) {
        console.warn('Tutorial menu failed, showing the plain list:', err);
        host.replaceChildren();
      }
    }
    this.list(host, deps);
  }

  /** The first button to focus. */
  get firstButton(): HTMLButtonElement | null {
    return this.root.querySelector<HTMLButtonElement>('button:not([disabled])');
  }

  dispose(): void {
    const h = this.handle as { dispose?: unknown } | null;
    if (h !== null && typeof h === 'object' && typeof h.dispose === 'function') {
      try {
        (h.dispose as () => void).call(h);
      } catch (err) {
        console.warn('Tutorial menu dispose failed:', err);
      }
    }
    this.handle = null;
    this.root.remove();
  }

  private list(host: HTMLElement, deps: TutorialListDeps): void {
    const defs = tutorial.TUTORIALS;
    if (defs.length === 0) {
      host.append(el('div', 'rw-loadlist-empty', 'No tutorials are available yet.'));
      return;
    }
    const list = el('div', 'rw-tutorials-list');
    defs.forEach((def, i) => {
      const b = el('button', 'rw-menu-btn rw-tutorial-item');
      b.type = 'button';
      const text = el('div', 'rw-tutorial-text');
      text.append(el('div', 'rw-tutorial-name', `${i + 1}. ${def.name}`), el('div', 'rw-tutorial-help', def.help));
      b.append(text);
      const minutes = (def as { minutes?: unknown }).minutes;
      if (typeof minutes === 'number' && minutes > 0) b.append(el('span', 'rw-menu-soon', `${minutes} min`));
      b.addEventListener('click', () => deps.onStart(tutorialStart(def.id, deps.debug)));
      list.append(b);
    });
    host.append(list);
  }
}
