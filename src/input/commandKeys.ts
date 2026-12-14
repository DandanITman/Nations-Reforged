// Fixed command hotkeys (play-test round 8): every squad, army and armies-bar command keeps the same key
// whatever else is selected, so players learn them. The order keys B, H, R, F, G and V route through
// hotkeys.ts; the rest are panel keys (UiState.PANEL_KEYS) the panels bind with UiState.setHotkeys. Keys of
// the army panel's second layer need Shift (shiftKey). Buildings, the build menu and the city menus still
// hand out the panel keys in button order (they never show with squads). MAIN_KEYS get the bright key cap.

import type { ArmyOrderKind } from '../data/armies';
import { shiftKey } from './UiState';

/** Order keys handled by routeKey (hotkeys.ts), as key codes. */
export const ORDER_KEY_CODES = {
  build: 'KeyB',
  stop: 'KeyH',
  attackMove: 'KeyR',
  formation: 'KeyF',
  holdFire: 'KeyG',
  stance: 'KeyV',
} as const;

/**
 * The squad bar's own buttons. Auto Scout shares O with Siege: scouts never join armies, so the army panel
 * and Auto Scout never show together. Leave Army (the squad bar's Remove from army) is the same command in the
 * squad bar and the army panel. Add to army (play-test round 10) takes the one free key left beside the army
 * panel and the skill bar: Shift + N (Siege Camp on N has no auto-cast toggle on Shift).
 */
export const SQUAD_BUTTON_KEYS = {
  retreat: 'KeyT',
  digIn: 'KeyY',
  leaveArmy: 'KeyZ',
  addToArmy: shiftKey('KeyN'),
  autoScout: 'KeyO',
  disarm: shiftKey('Backslash'),
} as const;

/** The selected hero's war cry (SkillBar, the general's group). */
export const WAR_CRY_KEY = 'Backslash';

/** Make Army and Send All on the armies bar. */
export const ARMIES_BAR_KEYS = { makeArmy: 'Backquote', sendAll: shiftKey('Backquote') } as const;

/** Order menu entry key: the order kind, with ':push' for Front Line's push mode (OrderEntry.push). */
export const orderEntryKey = (kind: ArmyOrderKind, push: boolean): string => (push ? `${kind}:push` : kind);

/**
 * Army order keys (army panel and the Send All popover). The plain layer has the orders players use most;
 * the rest sit on Shift. Idle shows H: Stop on the whole army ends its order and leaves it idle (manual.ts),
 * so H and Idle do the same.
 */
export const ARMY_ORDER_KEYS: Readonly<Record<string, string>> = {
  defendCity: 'KeyC',
  conquer: 'KeyX',
  attackRegion: 'KeyU',
  holdArea: 'KeyI',
  siege: 'KeyO',
  defendRegion: 'BracketLeft',
  patrol: 'Semicolon',
  raid: 'Quote',
  none: ORDER_KEY_CODES.stop,
  captureObjective: shiftKey('KeyC'),
  chainConquest: shiftKey('KeyX'),
  frontLine: shiftKey('KeyU'),
  'frontLine:push': shiftKey('KeyI'),
  escort: shiftKey('KeyO'),
  autoScout: shiftKey('BracketLeft'),
  retreat: shiftKey('KeyT'),
  digIn: shiftKey('KeyY'),
};

/**
 * Army panel side buttons: one key cycles the doctrine (like V for stances), Reinforce and Disband. Leave
 * Army uses the squad bar's Z.
 */
export const ARMY_PANEL_KEYS = {
  doctrine: shiftKey('KeyZ'),
  reinforce: shiftKey('Semicolon'),
  disband: shiftKey('Quote'),
} as const;

/** Keys of the commands players use most: their key caps are bright (rw-key-main). */
export const MAIN_KEYS: ReadonlySet<string> = new Set([
  ORDER_KEY_CODES.stop,
  ORDER_KEY_CODES.attackMove,
  ORDER_KEY_CODES.formation,
  ORDER_KEY_CODES.holdFire,
  ORDER_KEY_CODES.stance,
  SQUAD_BUTTON_KEYS.retreat,
  ARMY_ORDER_KEYS.defendCity!,
  ARMY_ORDER_KEYS.conquer!,
]);

/** True when the command bound to `code` is one of the main ones. */
export const isMainKey = (code: string): boolean => MAIN_KEYS.has(code);
