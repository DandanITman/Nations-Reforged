// Small DOM and colour helpers shared by the HUD and minimap.

import type { PlayerInfo } from '../data/players';
import { iconOr } from './iconFiles';

/** Create an element with an optional class name and text. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Set text only when it changed, so the browser does no needless DOM work. */
export function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** CSS colour string for a 0xRRGGBB number. */
export const cssColor = (hex: number): string => '#' + (hex & 0xffffff).toString(16).padStart(6, '0');

/** Mix a 0xRRGGBB colour toward white (t > 0) or black (t < 0) by |t|. */
export function shade(hex: number, t: number): number {
  const target = t > 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(t));
  const mix = (c: number): number => Math.round(c + (target - c) * k);
  return (mix((hex >> 16) & 255) << 16) | (mix((hex >> 8) & 255) << 8) | mix(hex & 255);
}

/** Fallback colour for a squad whose owner is not in the player list. */
export const NEUTRAL_COLOR = 0x8a8f96;

/** Player colour by player id. */
export function playerColor(players: readonly PlayerInfo[], owner: number): number {
  for (const p of players) if (p.id === owner) return p.color;
  return NEUTRAL_COLOR;
}

/** Zoom of the anchored HUD in a window (--rw-scale): its layout is always at least 1600 x 760. */
export function hudScale(width: number, height: number): number {
  return Math.min(1.25, width / 1600, height / 760);
}

/**
 * Keep pointer presses on a HUD panel from reaching game input listeners on window or document.
 * Release events still bubble, so a drag that started on the map can end over the HUD.
 */
export function isolatePointer(e: HTMLElement): void {
  const stop = (ev: Event): void => ev.stopPropagation();
  e.addEventListener('pointerdown', stop);
  e.addEventListener('mousedown', stop);
  e.addEventListener('dblclick', stop);
  e.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  });
}

/** Panel close buttons (rw-x): the painted close icon, else the old "x" glyph. */
export const CLOSE_ICON = iconOr('hud', 'close', '&times;');

/**
 * A painted icon (docs/ICON_PROMPTS.md) in a span to sit beside a text label, or null when there is no file
 * (the label then shows alone). CSS sizes it to the font and draws it first (rw-licon, order -1), so it can
 * be appended after the text and stays out of textContent.
 */
export function labelIcon(category: string, id: string, className = 'rw-licon'): HTMLSpanElement | null {
  const html = iconOr(category, id, '');
  if (html === '') return null;
  const s = el('span', className);
  s.innerHTML = html;
  return s;
}

/** Add the painted icon `category/id` beside an element's text label (menu buttons). Returns the element. */
export function withIcon<T extends HTMLElement>(e: T, category: string, id: string): T {
  const s = labelIcon(category, id);
  if (s !== null) {
    e.append(s);
    e.classList.add('rw-has-licon');
  }
  return e;
}

/** Set a button's text label and its painted icon together (text writes would drop the icon). */
export function setIconLabel(e: HTMLElement, category: string, id: string, text: string): void {
  e.textContent = text;
  e.classList.remove('rw-has-licon');
  withIcon(e, category, id);
}
