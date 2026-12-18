import { LAST_AGE } from '../src/data/ages';
import { DEFAULT_COMBAT_RULES, MAP_KINDS, MAX_PLAYERS, validCombatRules } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import {
  DIFFICULTIES, MAX_TEAMS, NAME_MAX, NATION_ORDER, RESOURCE_CHOICES, SEED_MAX, SIZES,
  type LobbyPlayer, type LobbyState,
} from '../src/menu/lobby';

export class Invalid extends Error {}

export function requireThat(check: unknown, message = 'Invalid lobby request.'): asserts check {
  if (!check) throw new Invalid(message);
}

export function label(value: unknown, max = NAME_MAX): string {
  requireThat(typeof value === 'string');
  const clean = value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim();
  requireThat(clean.length > 0 && clean.length <= max, `Use 1 to ${max} characters.`);
  return clean;
}

function integer(value: number, low: number, high: number): boolean {
  return Number.isInteger(value) && low <= value && value <= high;
}

export function faction(p: LobbyPlayer): Pick<LobbyPlayer, 'nation' | 'team' | 'color'> {
  requireThat(p && NATION_ORDER.includes(p.nation) && integer(p.team, 0, MAX_TEAMS) && PLAYER_COLORS.includes(p.color));
  return { nation: p.nation, team: p.team, color: p.color };
}

/** Build an allowlisted copy. A host cannot inject other game options, extra properties or seats. */
export function settings(s: LobbyState, capacity: number): LobbyState {
  requireThat(s && Array.isArray(s.players) && integer(capacity, 2, MAX_PLAYERS) && integer(s.players.length, capacity, MAX_PLAYERS));
  const players = s.players.map((p, seat) => {
    const fields = faction(p);
    requireThat(DIFFICULTIES.includes(p.difficulty));
    const name = seat < capacity ? `Player ${seat + 1}` : label(p.name);
    return { ...fields, name, difficulty: p.difficulty };
  });
  requireThat(new Set(players.map(p => p.color)).size === players.length, 'Choose different colours.');
  const { map, size, startAge, lastAge, resources, relicVictory, wonderVictory, seed, keepSeed } = s;
  requireThat(map === 'random' || MAP_KINDS.includes(map));
  requireThat(SIZES.includes(size) && RESOURCE_CHOICES.includes(resources));
  requireThat(integer(startAge, 1, LAST_AGE) && integer(lastAge, startAge, LAST_AGE) && integer(seed, 0, SEED_MAX));
  requireThat([relicVictory, wonderVictory, keepSeed].every(x => typeof x === 'boolean'));
  requireThat(validCombatRules(s));
  const { peaceMinutes = DEFAULT_COMBAT_RULES.peaceMinutes, raiders = DEFAULT_COMBAT_RULES.raiders } = s;
  return { map, size, players, startAge, lastAge, resources, relicVictory, wonderVictory, peaceMinutes, raiders, seed, keepSeed };
}

export function uniqueName(input: string, taken: string[]): string {
  const name = label(input);
  let candidate = name;
  for (let i = 2; taken.some(t => t.toLowerCase() === candidate.toLowerCase()); i++) {
    const suffix = ' ' + i;
    candidate = name.slice(0, NAME_MAX - suffix.length) + suffix;
  }
  return candidate;
}

export function secret(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

function hex(data: Uint8Array): string {
  return Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function equalSecret(expected: string, supplied: unknown): boolean {
  if (typeof supplied !== 'string' || supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}

/** Only the salted verifier is retained by the room. Passwords never appear in listings or invites. */
export async function verifier(password: unknown, salt: string): Promise<string> {
  requireThat(typeof password === 'string' && password.length <= 128 && password.trim().length, 'Enter the match password.');
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const params = { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100_000, hash: 'SHA-256' };
  return hex(new Uint8Array(await crypto.subtle.deriveBits(params, key, 256)));
}
