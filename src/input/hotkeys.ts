// Keyboard routing (docs/TECH.md sections 13, 22.5 and 24.7, GDD 17): which action a key press asks for,
// and whether the browser's default must be stopped. Plain data, no DOM, so the routing is easy to test.
// P (pause) and + and - (game speed) belong to the game shell and are not routed here.

import { PANEL_KEYS } from './UiState';

export type KeyAction =
  | 'none'
  /** Ctrl, Shift (or Shift + numpad) + digit: save control group `n`. */
  | 'saveGroup'
  /** Digit: select control group `n` (a double tap jumps the camera). */
  | 'recallGroup'
  | 'escape'
  | 'focusSelection'
  /** Home: jump to the next own city (the capital first). */
  | 'cycleCity'
  /** Ctrl + A: every own military squad. */
  | 'selectMilitary'
  | 'nextIdleCitizen'
  | 'allIdleCitizens'
  /** Comma: the next idle military squad outside an army; Ctrl + comma all of them. */
  | 'nextIdleMilitary'
  | 'allIdleMilitary'
  /** Backspace: jump to the last alert. */
  | 'lastAlert'
  /** Enter: send a picked city list, line or route. */
  | 'finishTool'
  /** Q (+1) and E (-1) while placing a building. */
  | 'rotateGhost'
  /** A panel button letter (train, research, build menu, squad buttons), or Delete (play-test round 11). */
  | 'panel'
  | 'buildMenu'
  | 'stop'
  | 'formation'
  | 'holdFire'
  | 'stance'
  /** R: put out the Attack Move tool (play-test round 1). */
  | 'attackMove';

export interface KeyRoute {
  action: KeyAction;
  /** Stop the browser default (tab focus, menu bar, page scroll, select all). */
  prevent: boolean;
  /** Group number for group actions, rotate direction for rotateGhost, else 0. */
  n: number;
}

export interface KeyMods {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  repeat: boolean;
  /** Windows sends Shift + a numpad digit as a navigation key with Shift hidden while NumLock is on. */
  numpadShift: boolean;
  /** The character the key types (KeyboardEvent.key), when known. */
  key?: string;
}

/** Order hotkeys, also swallowed with Alt held so they never open a browser menu. */
export const ORDER_KEYS: ReadonlySet<string> = new Set(['KeyH', 'KeyF', 'KeyG', 'KeyV', 'KeyB', 'KeyR']);
const PANEL_KEY_SET: ReadonlySet<string> = new Set(PANEL_KEYS);

/** Group number for Digit1..9 and Numpad1..9, else 0. */
export function digitOf(code: string): number {
  if (code.length === 6 && code.startsWith('Digit')) {
    const n = code.charCodeAt(5) - 48;
    return n >= 1 && n <= 9 ? n : 0;
  }
  if (code.length === 7 && code.startsWith('Numpad')) {
    const n = code.charCodeAt(6) - 48;
    return n >= 1 && n <= 9 ? n : 0;
  }
  return 0;
}

const route = (action: KeyAction, prevent: boolean, n = 0): KeyRoute => ({ action, prevent, n });
const NONE: KeyRoute = route('none', false);

/** The action for a key press. `placing`: a building ghost is out (Q and E turn it). */
export function routeKey(code: string, mods: KeyMods, placing: boolean): KeyRoute {
  const { ctrl, alt, repeat } = mods;
  const digit = digitOf(code);
  if (digit > 0) {
    if (alt) return NONE;
    if (repeat) return route('none', true);
    // Shift also saves: Chrome keeps Ctrl + 1..8 for switching tabs and the page never sees them.
    return route(ctrl || mods.shift || mods.numpadShift ? 'saveGroup' : 'recallGroup', true, digit);
  }
  switch (code) {
    case 'AltLeft':
    case 'AltRight':
    case 'Tab':
      // Alt alone would focus the browser menu bar; Tab would move focus out of the game.
      return route('none', true);
    case 'Escape':
      return route('escape', false);
    case 'Space':
      return route(repeat ? 'none' : 'focusSelection', true);
    case 'Home':
      return route(repeat ? 'none' : 'cycleCity', true);
    case 'Delete':
      // Play-test round 11: the panels' Delete button (ui/deleteButton.ts): press once to arm, again to delete.
      return route(repeat || ctrl || alt ? 'none' : 'panel', true);
    case 'Backspace':
      // Backspace never navigates back in the browser.
      return route(repeat || ctrl || alt ? 'none' : 'lastAlert', true);
    case 'Enter':
    case 'NumpadEnter':
      return route(repeat || ctrl || alt ? 'none' : 'finishTool', false);
    case 'KeyA':
      return ctrl ? route(repeat ? 'none' : 'selectMilitary', true) : NONE;
    case 'Period':
      if (repeat || alt) return route('none', true);
      return route(ctrl ? 'allIdleCitizens' : 'nextIdleCitizen', true);
    case 'Comma':
      if (repeat || alt) return route('none', true);
      return route(ctrl ? 'allIdleMilitary' : 'nextIdleMilitary', true);
    case 'F2':
      // Play-test round 17: the Last Bell button (ui/LastBellButton.ts).
      return route(repeat || ctrl || alt ? 'none' : 'panel', true);
    case 'Digit0':
      // Play-test round 10b: the squad ability buttons (AbilityBar) take 0 and Shift + 0 (0 is no group).
      if (repeat || ctrl || alt) return route('none', true);
      return route('panel', true);
    case 'KeyQ':
    case 'KeyE':
      // While placing a building, Q and E turn the ghost (the camera leaves them alone then). Held keys repeat.
      if (placing && !ctrl && !alt) return route('rotateGhost', true, code === 'KeyQ' ? 1 : -1);
      return NONE;
  }
  // Alt + letter can open browser menus (Alt + H, Alt + F, Alt + V).
  const prevent = alt && !ctrl && ORDER_KEYS.has(code);
  if (ctrl || alt || repeat) return route('none', prevent);
  if (PANEL_KEY_SET.has(code)) {
    // A key that types + or - here (the key beside P on a Portuguese layout, beside L on a Dutch one) is the
    // shell's game speed key, so a panel never takes it too.
    if (mods.key === '+' || mods.key === '-') return NONE;
    // The panel keys beside the letters never reach the browser (Firefox starts Quick Find on the quote key).
    return route('panel', !code.startsWith('Key'));
  }
  switch (code) {
    case 'KeyB':
      return route('buildMenu', false);
    case 'KeyH':
      return route('stop', false);
    case 'KeyF':
      return route('formation', false);
    case 'KeyG':
      return route('holdFire', false);
    case 'KeyV':
      return route('stance', false);
    case 'KeyR':
      return route('attackMove', false);
  }
  return NONE;
}
