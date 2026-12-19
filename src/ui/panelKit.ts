// Small DOM pieces shared by the building panel, the city menus and the trap card (docs/TECH.md sections
// 22.5 and 23.4): cost rows, time tags, progress bars, buttons, and actions whose greyed state and tooltip
// are re-checked at about 10 Hz.

import type { Cost } from '../data/resources';
import { isMainKey } from '../input/commandKeys';
import { keyLabel, SHIFT_PREFIX } from '../input/UiState';
import { el } from './dom';
import { costEntries, formatDuration } from './econText';
import { GENERAL_ICON, resourceIcon, TIME_ICON } from './icons';
import { iconOr } from './iconFiles';
import type { Squad } from '../sim/types';

/** Army membership can change between selections. Repaint only when the officer changes. */
export function setGeneralMark(mark: HTMLSpanElement, leader: Squad | undefined): void {
  mark.hidden = !leader;
  if (!leader || mark.dataset.leader === leader.type.id) return;
  mark.dataset.leader = leader.type.id;
  mark.innerHTML = iconOr('generals', leader.type.id, GENERAL_ICON);
}

/** Small cost row: resource icons and amounts. */
export function costRow(cost: Cost, className = 'rw-cost'): HTMLSpanElement {
  const row = el('span', className);
  for (const [r, n] of costEntries(cost)) {
    const part = el('span', 'rw-cost-part');
    const ico = el('span', 'rw-cost-ico');
    ico.innerHTML = resourceIcon(r);
    part.append(ico, el('span', '', String(n)));
    row.append(part);
  }
  if (row.childElementCount === 0) row.append(el('span', 'rw-cost-free', 'Free'));
  return row;
}

export function timeTag(seconds: number): HTMLSpanElement {
  const t = el('span', 'rw-time');
  const ico = el('span', 'rw-cost-ico');
  ico.innerHTML = TIME_ICON;
  t.append(ico, el('span', '', formatDuration(seconds)));
  return t;
}

export function svgSpan(className: string, svg: string): HTMLSpanElement {
  const s = el('span', className);
  s.innerHTML = svg;
  return s;
}

/** A progress bar: track and fill. */
export function bar(className = ''): { root: HTMLDivElement; fill: HTMLDivElement } {
  const root = el('div', `rw-pbar ${className}`.trim());
  const fill = el('div', 'rw-pbar-fill');
  root.append(fill);
  return { root, fill };
}

/** A panel button that never takes keyboard focus (so hotkeys keep working). */
export function panelButton(className: string, text?: string): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.tabIndex = -1;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  return b;
}

/** A small square button (plus, minus, re-arm). */
export function smallButton(text: string, title: string): HTMLButtonElement {
  const b = panelButton('rw-sbtn-sm', text);
  b.title = title;
  return b;
}

/** A square icon button (compact HUD): the parts panel code patches later. */
export interface IconButton {
  root: HTMLButtonElement;
  ico: HTMLSpanElement;
  /** The visually hidden name: tooltips read the title, the tutorial matches this text. */
  name: HTMLSpanElement;
  /** The hotkey badge in the top left corner (hidden while empty). */
  kbd: HTMLElement;
}

/** Square icon button: icon, hidden name (the tutorial and tests match it), optional key badge. */
export function iconButton(className: string, icon: string, label: string, key = ''): IconButton {
  const root = panelButton(`rw-ibtn ${className}`.trim());
  const ico = svgSpan('rw-ibtn-ico', icon);
  const name = el('span', 'rw-ibtn-name rw-sr', label);
  const kbd = el('kbd', 'rw-ibtn-key', key);
  kbd.hidden = key === '';
  root.append(ico, name, kbd);
  return { root, ico, name, kbd };
}

/** Keep the painted command square. Its native label also activates the same
 * button, so names and live prices remain useful click targets. */
export function commandLabel(button: HTMLButtonElement, text: string) {
  const label = el('label', 'rw-command-label');
  const caption = el('span', 'rw-command-caption');
  const title = el('strong', '', text);
  caption.append(title);
  label.append(button, caption);
  button.ariaLabel = text;
  return { label, caption, title };
}

export function captionedButton(className: string, icon: string, text: string, key = '') {
  const button = iconButton(className, icon, text, key);
  return { ...button, ...commandLabel(button.root, text) };
}

/**
 * Show key `code` on a button's key badge (play-test round 8): its label ('' hides the badge), and the bright
 * cap of the commands players use most (rw-key-main). The HUD tooltip shows the same cap beside the name.
 */
export function setKeyCap(kbd: HTMLElement, code: string): void {
  const text = code === '' ? '' : keyLabel(code);
  if (kbd.textContent !== text) kbd.textContent = text;
  kbd.hidden = text === '';
  kbd.classList.toggle('rw-key-main', code !== '' && isMainKey(code));
  kbd.classList.toggle('rw-key-shift', code.startsWith(SHIFT_PREFIX));
}

/** A key badge element for `code` (hidden when empty). */
export function keyCap(code: string, className = ''): HTMLElement {
  const kbd = el('kbd', className);
  setKeyCap(kbd, code);
  return kbd;
}

/** Count badge for a tile's bottom right corner (hidden by default). */
export function countBadge(): HTMLSpanElement {
  const b = el('span', 'rw-ibtn-badge');
  b.hidden = true;
  return b;
}

/** A button whose enabled state and tooltip are re-checked at about 10 Hz. */
export interface Action {
  root: HTMLButtonElement;
  /** Why it is greyed ('' when usable). */
  check: () => string;
  /** Tooltip head (the reason is added below it). */
  title: string;
  /** Soft warning shown in the tooltip but not blocking (population cap). */
  warn?: () => string;
  run: (shift: boolean) => void;
  reason: string;
  warning: string;
}

/** The actions of one panel: added on build, patched together, pressed by click or hotkey. */
export class ActionSet {
  private readonly list: Action[] = [];
  private readonly toast: (text: string) => void;

  constructor(toast: (text: string) => void) {
    this.toast = toast;
  }

  add(root: HTMLButtonElement, title: string, check: () => string, run: (shift: boolean) => void, warn?: () => string): Action {
    const a: Action = { root, title, check, run, warn, reason: '\u0000', warning: '\u0000' };
    root.title = title;
    root.addEventListener('click', (e) => this.press(a, e.shiftKey));
    this.list.push(a);
    return a;
  }

  /** Change an action's tooltip head (re-applied on the next patch). */
  retitle(a: Action, title: string): void {
    if (title === a.title) return;
    a.title = title;
    a.reason = '\u0000';
  }

  /** Click or hotkey: run when allowed, else say why. */
  press(a: Action, shift: boolean): void {
    const reason = a.check();
    if (reason !== '') {
      this.toast(reason);
      a.root.classList.remove('deny');
      void a.root.offsetWidth;
      a.root.classList.add('deny');
      return;
    }
    a.run(shift);
  }

  /** Re-check every action: grey, warn and tooltip. */
  patch(): void {
    for (const a of this.list) patchAction(a);
  }

  clear(): void {
    this.list.length = 0;
  }
}

function patchAction(a: Action): void {
  const reason = a.check();
  const warning = a.warn ? a.warn() : '';
  if (reason === a.reason && warning === a.warning) return;
  a.reason = reason;
  a.warning = warning;
  a.root.classList.toggle('off', reason !== '');
  a.root.ariaDisabled = String(reason !== '');
  a.root.classList.toggle('warn', reason === '' && warning !== '');
  a.root.title = a.title + (reason !== '' ? `\n${reason}` : warning !== '' ? `\n${warning}` : '');
}
