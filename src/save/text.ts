// Save names, summaries and dates for the load list (docs/TECH.md section 17). Pure text, no DOM.

import { ageDef } from '../data/ages';
import { MAPS } from '../data/maps';
import type { GameOptions } from '../game/Game';
import { formatClock } from '../ui/TopBar';
import type { World } from '../sim/World';

/** Name of every autosave. */
export const AUTOSAVE_NAME = 'Autosave';
/** Longest save name. */
export const SAVE_NAME_MAX = 40;

/** Where the match is played: the tutorial's name, the map's, or the battle sandbox. */
export function placeName(world: World, options: GameOptions, tutorialName?: string): string {
  if (options.tutorial !== undefined) return tutorialName !== undefined && tutorialName !== '' ? `Tutorial: ${tutorialName}` : 'Tutorial';
  if (options.mode === 'battle') return 'Battle sandbox';
  return MAPS[world.rules.map]?.name ?? 'Skirmish';
}

/** The load list's line: the place, the human's age and the match time. */
export function saveSummary(world: World, place: string, humanPlayer: number): string {
  const age = world.playerStates[humanPlayer]?.age ?? 1;
  return `${place}, ${ageDef(age).name}, ${formatClock(world.time)}`;
}

/** A suggested name for a new save: the place and the match time. */
export function suggestName(world: World, place: string): string {
  return cleanSaveName(`${place} ${formatClock(world.time)}`);
}

/** A save name as typed, tidied: no control characters, single spaces, at most SAVE_NAME_MAX letters. */
export function cleanSaveName(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    out += c < 32 || (c >= 127 && c < 160) ? ' ' : ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  return Array.from(out).slice(0, SAVE_NAME_MAX).join('').trim();
}

const dateFormat = ((): Intl.DateTimeFormat | null => {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return null;
  }
})();

/** "24 Oct 2026, 14:05" in the player's locale, or '' for text that is not a date. */
export function savedAtText(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return dateFormat !== null ? dateFormat.format(d) : d.toLocaleString();
}
