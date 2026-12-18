// Skirmish lobby model (GDD 15, docs/TECH.md section 28.1): the choices on the setup screen, their
// validation and the GameOptions they build. Pure data and functions, no DOM.

import { LAST_AGE } from '../data/ages';
import {
  DEFAULT_COMBAT_RULES, MAP_KINDS, MAX_PLAYERS, validCombatRules,
  type CombatRules, type GameRules, type MapKind, type MapSize, type StartResources,
} from '../data/maps';
import { EXPANSION_IDS, HORIZON, fromKits, type NationId } from '../data/nations';
import { PLAYER_COLORS, type Difficulty, type PlayerInfo } from '../data/players';
import type { GameOptions } from '../game/Game';
import { CURRENT_MAP_GENERATION } from '../sim/map/types';

export type MapChoice = MapKind | 'random';

export interface LobbyPlayer {
  name: string;
  nation: NationId;
  /** One of PLAYER_COLORS, unique in the lobby. */
  color: number;
  /** 0 = no team (a side of its own), else team 1 to MAX_TEAMS. */
  team: number;
  /** AI difficulty (ignored for the human, slot 0). */
  difficulty: Difficulty;
}

export interface LobbyState extends CombatRules {
  map: MapChoice;
  size: MapSize;
  /** Slot 0 is the human; the rest are AIs. */
  players: LobbyPlayer[];
  startAge: number;
  lastAge: number;
  resources: StartResources;
  relicVictory: boolean;
  wonderVictory: boolean;
  seed: number;
  /** Explicit seeds survive a trip through a match. Random ones only survive editing. */
  keepSeed: boolean;
}

export const NATION_ORDER: readonly NationId[] = ['japan', 'egypt', 'england', 'rome', ...EXPANSION_IDS];
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard', 'expert'];
export const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' };
/** GDD 14: Expert gets small bonuses (Easy and Normal small handicaps since round 11), and the lobby says so. */
export const EXPERT_NOTE = 'Expert gets small bonuses';
export const SIZE_NAMES: Record<MapSize, string> = { small: 'Small', normal: 'Normal', large: 'Large' };
export const SIZES: readonly MapSize[] = ['small', 'normal', 'large'];
export const RESOURCE_CHOICES: readonly StartResources[] = ['low', 'normal', 'high'];
export const RESOURCE_NAMES: Record<StartResources, string> = { low: 'Low', normal: 'Normal', high: 'High' };

export const MIN_AIS = 1;
export const MAX_AIS = MAX_PLAYERS - 1;
/** Team choices: 0 (none) and 1 to MAX_TEAMS. */
export const MAX_TEAMS = 4;
export const NAME_MAX = 20;
/** Seeds are whole numbers from 0 to SEED_MAX. */
export const SEED_MAX = 999_999_999;
export const DEFAULT_SEED = 1337;
export const HUMAN_NAME = 'Player';

/** Default AI names per nation (GDD 14 personalities: Japan raids, Egypt builds, England trades). */
const AI_NAMES = fromKits<readonly string[]>({
  japan: ['Lord Takeda', 'Lord Uesugi', 'Lord Mori', 'Lord Shimazu'],
  egypt: ['Pharaoh Thutmose', 'Queen Hatshepsut', 'Pharaoh Ramesses', 'Queen Nefertari'],
  england: ['King Edward', 'Queen Eleanor', 'King Henry', 'Queen Matilda'],
  rome: ['Emperor Augustus', 'Empress Livia', 'Emperor Trajan', 'Empress Theodora'],
}, (_, id) => [HORIZON[id].hero, ...HORIZON[id].cities.map(c => c.length + 8 <= NAME_MAX ? c + ' Council' : c)]);

const ALL_AI_NAMES = new Set(Object.values(AI_NAMES).flat());

/** True when `name` is one of the stock AI names (it follows the AI's nation when that changes). */
export const isStockName = (name: string): boolean => ALL_AI_NAMES.has(name);

export const teamName = (team: number): string => (team > 0 ? `Team ${team}` : 'None');

/** A stock AI name for `nation` that no other slot uses. */
export function aiName(state: LobbyState, nation: NationId, slot: number): string {
  const used = new Set(state.players.filter((_, i) => i !== slot).map((p) => p.name));
  const names = AI_NAMES[nation];
  for (const n of names) if (!used.has(n)) return n;
  return `${names[0]} ${slot + 1}`;
}

/** First colour of PLAYER_COLORS no slot but `except` uses. */
export function freeColor(state: LobbyState, except = -1): number {
  const used = new Set(state.players.filter((_, i) => i !== except).map((p) => p.color));
  for (const c of PLAYER_COLORS) if (!used.has(c)) return c;
  return PLAYER_COLORS[0]!;
}

/** The lobby the setup screen opens with: you (Japan, blue) against one Normal AI (Egypt, red). */
export function defaultLobby(seed?: number): LobbyState {
  const state: LobbyState = {
    ...DEFAULT_COMBAT_RULES,
    map: 'nileValley',
    size: 'normal',
    players: [{ name: HUMAN_NAME, nation: 'japan', color: PLAYER_COLORS[0]!, team: 0, difficulty: 'normal' }],
    startAge: 1,
    lastAge: LAST_AGE,
    resources: 'normal',
    relicVictory: false,
    wonderVictory: false,
    seed: seed === undefined ? randomSeed() : clampSeed(seed),
    keepSeed: seed !== undefined,
  };
  setAiCount(state, 1);
  return state;
}

/** Add or remove AIs (from the end) so there are `n` (MIN_AIS to MAX_AIS). New AIs get a free colour. */
export function setAiCount(state: LobbyState, n: number): void {
  const want = Math.max(MIN_AIS, Math.min(MAX_AIS, Math.round(n))) + 1;
  while (state.players.length > want) state.players.pop();
  while (state.players.length < want) {
    const slot = state.players.length;
    // AIs cycle through the nations, starting with the one after the human's.
    const human = NATION_ORDER.indexOf(state.players[0]!.nation);
    const nation = NATION_ORDER[(human + slot) % NATION_ORDER.length]!;
    const p: LobbyPlayer = { name: '', nation, color: freeColor(state), team: 0, difficulty: 'normal' };
    state.players.push(p);
    p.name = aiName(state, nation, slot);
  }
}

/** Number of AIs. */
export const aiCount = (state: LobbyState): number => state.players.length - 1;

/** Give slot `i` a colour; a slot that had it takes slot `i`'s old one (colours stay unique). */
export function setColor(state: LobbyState, i: number, color: number): void {
  const p = state.players[i];
  if (p === undefined || !PLAYER_COLORS.includes(color)) return;
  const other = state.players.find((q, j) => j !== i && q.color === color);
  if (other !== undefined) other.color = p.color;
  p.color = color;
}

/** Change a slot's nation; an AI with a stock name takes the new nation's stock name. */
export function setNation(state: LobbyState, i: number, nation: NationId): void {
  const p = state.players[i];
  if (p === undefined) return;
  p.nation = nation;
  if (i > 0 && isStockName(p.name)) p.name = aiName(state, nation, i);
}

/** Starting age, kept at or below the last age. */
export function setStartAge(state: LobbyState, age: number): void {
  state.startAge = Math.max(1, Math.min(state.lastAge, Math.round(age)));
}

/** Last age (1 to LAST_AGE); a later starting age comes down with it. */
export function setLastAge(state: LobbyState, age: number): void {
  state.lastAge = Math.max(1, Math.min(LAST_AGE, Math.round(age)));
  if (state.startAge > state.lastAge) state.startAge = state.lastAge;
}

/** A whole seed from 0 to SEED_MAX (non-finite values become the fallback). */
export function clampSeed(seed: number): number {
  if (!Number.isFinite(seed)) return DEFAULT_SEED;
  return Math.abs(Math.trunc(seed)) % (SEED_MAX + 1);
}

/** A seed from the seed field's text (digits only), or null when it is not one. */
export function parseSeed(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,9}$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= SEED_MAX ? n : null;
}

/** Uniform integer in [0, count). Rejection avoids favouring seeds when reducing 32-bit entropy. */
function randomIndex(count: number, random?: () => number): number {
  if (random !== undefined) return Math.floor(random() * count);
  if (globalThis.crypto?.getRandomValues !== undefined) {
    const value = new Uint32Array(1);
    const limit = Math.floor(0x1_0000_0000 / count) * count;
    do globalThis.crypto.getRandomValues(value);
    while (value[0]! >= limit);
    return value[0]! % count;
  }
  return Math.floor(Math.random() * count);
}

/** Fresh browser entropy for a new lobby (menu only; the sim never calls this). */
export function randomSeed(random?: () => number): number {
  return randomIndex(SEED_MAX + 1, random);
}

/** A fresh seed excluding the current one, without retries or a bias toward its neighbour. */
export function rerollSeed(current: number, random?: () => number): number {
  if (parseSeed(String(current)) === null) return randomSeed(random);
  const next = randomIndex(SEED_MAX, random);
  return next >= current ? next + 1 : next;
}

/** Prepare another skirmish without touching the options used by the current match or Rematch. */
export function nextLobby(state: LobbyState): LobbyState {
  const next = cloneLobby(state);
  if (!next.keepSeed) next.seed = rerollSeed(state.seed);
  return next;
}

/** Map kind for a choice: Random picks one from the seed (so a rematch gets the same map). */
export function resolveMap(choice: MapChoice, seed: number): MapKind {
  if (choice !== 'random') return choice;
  let h = (clampSeed(seed) ^ 0x5bd1e995) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = (h ^ (h >>> 12)) >>> 0;
  return MAP_KINDS[h % MAP_KINDS.length]!;
}

/** Side of a slot: its team, or a side of its own (no team). */
const sideOf = (p: LobbyPlayer, i: number): string => (p.team > 0 ? `t${p.team}` : `p${i}`);

/** Number of sides (teams, and players without one). */
export function sidesOf(players: readonly LobbyPlayer[]): number {
  return new Set(players.map(sideOf)).size;
}

/** What stops the match from starting, as short lines for the setup screen (empty when it can start). */
export function lobbyProblems(state: LobbyState): string[] {
  const out: string[] = [];
  const n = state.players.length;
  if (n < MIN_AIS + 1 || n > MAX_AIS + 1) out.push(`Choose 1 to ${MAX_AIS} AI players.`);
  const names = state.players.map((p) => p.name.trim());
  if (names.some((s) => s.length === 0)) out.push('Every player needs a name.');
  if (names.some((s) => s.length > NAME_MAX)) out.push(`Names can have at most ${NAME_MAX} letters.`);
  if (new Set(names).size !== names.length) out.push('Every player needs a different name.');
  const colors = state.players.map((p) => p.color);
  if (colors.some((c) => !PLAYER_COLORS.includes(c)) || new Set(colors).size !== colors.length) {
    out.push('Every player needs a different colour.');
  }
  if (state.players.some((p) => !NATION_ORDER.includes(p.nation))) out.push('Choose a nation for every player.');
  if (state.players.some((p) => !Number.isInteger(p.team) || p.team < 0 || p.team > MAX_TEAMS)) out.push('Choose a valid team.');
  if (sidesOf(state.players) < 2) out.push('Put the players on at least 2 different sides.');
  if (state.lastAge < 1 || state.lastAge > LAST_AGE) out.push(`The last age must be 1 to ${LAST_AGE}.`);
  if (state.startAge < 1 || state.startAge > state.lastAge) out.push('The starting age must not be after the last age.');
  if (!validCombatRules(state)) out.push('Choose a valid peace time and raider setting.');
  if (parseSeed(String(state.seed)) === null) out.push(`The seed must be a whole number from 0 to ${SEED_MAX}.`);
  return out;
}

/** Match rules from the lobby (Random resolved from the seed). */
export function lobbyRules(state: LobbyState): GameRules {
  return {
    map: resolveMap(state.map, state.seed),
    size: state.size,
    startAge: Math.max(1, Math.min(state.startAge, state.lastAge)),
    lastAge: Math.max(1, Math.min(LAST_AGE, state.lastAge)),
    resources: state.resources,
    relicVictory: state.relicVictory,
    wonderVictory: state.wonderVictory,
    peaceMinutes: state.peaceMinutes ?? DEFAULT_COMBAT_RULES.peaceMinutes,
    raiders: state.raiders ?? DEFAULT_COMBAT_RULES.raiders,
  };
}

/** Lobby players as PlayerInfo (ids 0 up, the human is player 0; Game appends the neutral side). */
export function lobbyPlayers(state: LobbyState): PlayerInfo[] {
  return state.players.map((p, i) => {
    const info: PlayerInfo = { id: i, name: p.name.trim().slice(0, NAME_MAX), nation: p.nation, color: p.color, isHuman: i === 0 };
    if (p.team > 0) info.team = p.team;
    if (i > 0) info.difficulty = p.difficulty;
    return info;
  });
}

/** GameOptions for a skirmish from the lobby. Call only when lobbyProblems is empty. */
export function buildOptions(state: LobbyState, debug = false): GameOptions {
  return { seed: clampSeed(state.seed), mapGeneration: CURRENT_MAP_GENERATION, debug, mode: 'skirmish', rules: lobbyRules(state), players: lobbyPlayers(state) };
}

/** A deep copy (the setup screen edits its own copy; a rematch keeps the options it started with). */
export function cloneLobby(state: LobbyState): LobbyState {
  return { ...state, players: state.players.map((p) => ({ ...p })) };
}
