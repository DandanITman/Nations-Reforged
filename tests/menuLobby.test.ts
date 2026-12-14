// Skirmish lobby (GDD 15, docs/TECH.md section 28.1): defaults, AI slots, colours, nations, ages, seeds,
// validation and the GameOptions it builds.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAST_AGE } from '../src/data/ages';
import { MAP_KINDS, MAX_PLAYERS } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import {
  aiCount,
  buildOptions,
  clampSeed,
  cloneLobby,
  defaultLobby,
  isStockName,
  lobbyProblems,
  lobbyRules,
  MAX_AIS,
  nextLobby,
  parseSeed,
  randomSeed,
  rerollSeed,
  resolveMap,
  SEED_MAX,
  setAiCount,
  setColor,
  setLastAge,
  setNation,
  setStartAge,
  sidesOf,
} from '../src/menu/lobby';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lobby defaults', () => {
  it('rerolls between skirmishes without changing the last match, and honours pinned seeds including zero', () => {
    const lobby = defaultLobby();
    const match = buildOptions(lobby);
    const next = nextLobby(lobby);
    expect(next.seed).not.toBe(match.seed);
    expect(buildOptions(lobby)).toEqual(match);
    expect(next.players).toEqual(lobby.players);
    expect(next.players[0]).not.toBe(lobby.players[0]);
    expect(nextLobby(defaultLobby(0)).seed).toBe(0);
    lobby.keepSeed = true;
    expect(nextLobby(lobby).seed).toBe(match.seed);
  });

  it('starts valid: you against one Normal AI, default rules', () => {
    const s = defaultLobby();
    expect(lobbyProblems(s)).toEqual([]);
    expect(aiCount(s)).toBe(1);
    expect(s.players[0]!.name).toBe('Player');
    expect(s.players[1]!.difficulty).toBe('normal');
    expect(s.players[0]!.color).not.toBe(s.players[1]!.color);
    expect(s.lastAge).toBe(LAST_AGE);
    expect(s.startAge).toBe(1);
    expect(s.relicVictory).toBe(false);
    expect(s.wonderVictory).toBe(false);
  });

  it('adds and removes AIs within 1 to MAX_PLAYERS - 1, each with a unique colour and name', () => {
    const s = defaultLobby();
    setAiCount(s, 10);
    expect(aiCount(s)).toBe(MAX_AIS);
    expect(s.players).toHaveLength(MAX_PLAYERS);
    expect(new Set(s.players.map((p) => p.color)).size).toBe(s.players.length);
    expect(new Set(s.players.map((p) => p.name)).size).toBe(s.players.length);
    for (const p of s.players) expect(PLAYER_COLORS).toContain(p.color);
    expect(lobbyProblems(s)).toEqual([]);
    setAiCount(s, 0);
    expect(aiCount(s)).toBe(1);
  });
});

describe('lobby edits', () => {
  it('swaps colours so they stay unique', () => {
    const s = defaultLobby();
    const a = s.players[0]!.color;
    const b = s.players[1]!.color;
    setColor(s, 0, b);
    expect(s.players[0]!.color).toBe(b);
    expect(s.players[1]!.color).toBe(a);
    setColor(s, 0, 0x123456);
    expect(s.players[0]!.color).toBe(b);
  });

  it('gives an AI with a stock name the new nation stock name, keeps a typed one', () => {
    const s = defaultLobby();
    setNation(s, 1, 'egypt');
    expect(isStockName(s.players[1]!.name)).toBe(true);
    expect(['Pharaoh Thutmose', 'Queen Hatshepsut', 'Pharaoh Ramesses', 'Queen Nefertari']).toContain(s.players[1]!.name);
    s.players[1]!.name = 'Bob';
    setNation(s, 1, 'japan');
    expect(s.players[1]!.name).toBe('Bob');
    expect(s.players[1]!.nation).toBe('japan');
  });

  it('keeps the starting age at or below the last age', () => {
    const s = defaultLobby();
    setStartAge(s, 4);
    expect(s.startAge).toBe(4);
    setLastAge(s, 2);
    expect(s.lastAge).toBe(2);
    expect(s.startAge).toBe(2);
    setStartAge(s, 5);
    expect(s.startAge).toBe(2);
    setLastAge(s, 99);
    expect(s.lastAge).toBe(LAST_AGE);
  });

  it('copies deeply', () => {
    const s = defaultLobby();
    const c = cloneLobby(s);
    c.players[0]!.name = 'Changed';
    expect(s.players[0]!.name).toBe('Player');
  });
});

describe('lobby validation', () => {
  it('needs at least 2 sides', () => {
    const s = defaultLobby();
    setAiCount(s, 2);
    for (const p of s.players) p.team = 1;
    expect(sidesOf(s.players)).toBe(1);
    expect(lobbyProblems(s).join(' ')).toMatch(/2 different sides/);
    s.players[2]!.team = 2;
    expect(sidesOf(s.players)).toBe(2);
    expect(lobbyProblems(s)).toEqual([]);
    // No team: each player is a side of its own.
    for (const p of s.players) p.team = 0;
    expect(sidesOf(s.players)).toBe(3);
  });

  it('flags empty, long and duplicate names, duplicate colours and bad seeds', () => {
    const s = defaultLobby();
    s.players[1]!.name = '  ';
    expect(lobbyProblems(s).join(' ')).toMatch(/needs a name/);
    s.players[1]!.name = 'x'.repeat(30);
    expect(lobbyProblems(s).join(' ')).toMatch(/at most/);
    s.players[1]!.name = 'Player';
    expect(lobbyProblems(s).join(' ')).toMatch(/different name/);
    s.players[1]!.name = 'Rival';
    s.players[1]!.color = s.players[0]!.color;
    expect(lobbyProblems(s).join(' ')).toMatch(/different colour/);
    s.players[1]!.color = PLAYER_COLORS[1]!;
    s.seed = Number.NaN;
    expect(lobbyProblems(s).join(' ')).toMatch(/seed/);
  });

  it('parses and clamps seeds', () => {
    expect(parseSeed('42')).toBe(42);
    expect(parseSeed(' 7 ')).toBe(7);
    expect(parseSeed('0')).toBe(0);
    expect(parseSeed('-3')).toBeNull();
    expect(parseSeed('1.5')).toBeNull();
    expect(parseSeed('1234567890')).toBeNull();
    expect(clampSeed(Number.NaN)).toBe(1337);
    expect(clampSeed(-55)).toBe(55);
    expect(clampSeed(0)).toBe(0);
    for (let i = 0; i < 50; i++) {
      const r = randomSeed();
      expect(Number.isInteger(r)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(SEED_MAX);
    }
    expect(randomSeed(() => 0.999999999)).toBeLessThanOrEqual(SEED_MAX);
  });

  it('resolves Random from the seed, the same every time', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 200; seed++) {
      const k = resolveMap('random', seed);
      expect(MAP_KINDS).toContain(k);
      expect(resolveMap('random', seed)).toBe(k);
      seen.add(k);
    }
    expect(seen.size).toBe(MAP_KINDS.length);
    expect(resolveMap('twinRivers', 5)).toBe('twinRivers');
  });
});

describe('fresh lobby seeds', () => {
  it('draws fresh crypto entropy for each new lobby instead of reusing 1337', () => {
    let entropy = 4207;
    const getRandomValues = vi.fn((values: Uint32Array) => {
      values[0] = entropy++;
      return values;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    const first = defaultLobby();
    const second = defaultLobby();
    expect(first.seed).toBe(4207);
    expect(second.seed).toBe(4208);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
    // Back/settings snapshots and match options preserve the chosen seed without another roll.
    expect(cloneLobby(first).seed).toBe(first.seed);
    expect(buildOptions(first).seed).toBe(first.seed);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });

  it('keeps explicit seeds, including zero, reproducible without drawing entropy', () => {
    const getRandomValues = vi.fn(() => { throw new Error('Unexpected seed roll'); });
    vi.stubGlobal('crypto', { getRandomValues });
    for (const seed of [0, 1337, SEED_MAX]) {
      const lobby = defaultLobby(seed);
      lobby.map = 'random';
      expect(lobbyProblems(lobby)).toEqual([]);
      expect(buildOptions(lobby).seed).toBe(seed);
      expect(buildOptions(lobby)).toEqual(buildOptions(cloneLobby(lobby)));
    }
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it('rejects the uneven tail of 32-bit entropy before choosing a seed', () => {
    const samples = [0xffff_ffff, 4_000_000_000, 3_999_999_999];
    const getRandomValues = vi.fn((values: Uint32Array) => {
      values[0] = samples.shift()!;
      return values;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    expect(randomSeed()).toBe(SEED_MAX);
    expect(getRandomValues).toHaveBeenCalledTimes(3);
  });

  it('falls back to browser randomness where crypto is unavailable', () => {
    vi.stubGlobal('crypto', undefined);
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999999999);
    expect(randomSeed()).toBe(0);
    expect(randomSeed()).toBe(SEED_MAX);
    expect(random).toHaveBeenCalledTimes(2);
  });

  it('rerolls without repeating the current seed, including range endpoints', () => {
    expect(rerollSeed(0, () => 0)).toBe(1);
    expect(rerollSeed(SEED_MAX, () => 0.999999999)).toBe(SEED_MAX - 1);
    expect(rerollSeed(42, () => 42 / SEED_MAX)).toBe(43);
    expect(rerollSeed(42, () => 41 / SEED_MAX)).toBe(41);
    expect(rerollSeed(Number.NaN, () => 0)).toBe(0);
  });
});

describe('lobby options', () => {
  it('builds skirmish GameOptions: the human is player 0, teams and difficulty carried', () => {
    const s = defaultLobby(4242);
    setAiCount(s, 3);
    s.players[0]!.team = 1;
    s.players[1]!.team = 1;
    s.players[2]!.difficulty = 'expert';
    s.players[0]!.name = '  Scout  ';
    s.map = 'random';
    s.size = 'large';
    s.resources = 'high';
    s.relicVictory = true;
    setLastAge(s, 4);
    setStartAge(s, 2);
    const o = buildOptions(s, true);
    expect(o.mode).toBe('skirmish');
    expect(o.seed).toBe(4242);
    expect(o.mapGeneration).toBe(3);
    expect(o.debug).toBe(true);
    expect(o.players).toHaveLength(4);
    o.players!.forEach((p, i) => expect(p.id).toBe(i));
    expect(o.players![0]!.isHuman).toBe(true);
    expect(o.players![0]!.name).toBe('Scout');
    expect(o.players![0]!.difficulty).toBeUndefined();
    expect(o.players!.slice(1).every((p) => !p.isHuman)).toBe(true);
    expect(o.players![0]!.team).toBe(1);
    expect(o.players![1]!.team).toBe(1);
    expect(o.players![2]!.team).toBeUndefined();
    expect(o.players![2]!.difficulty).toBe('expert');
    expect(o.players!.some((p) => p.neutral === true)).toBe(false);
    expect(o.rules).toEqual(lobbyRules(s));
    expect(o.rules!.map).toBe(resolveMap('random', 4242));
    expect(o.rules!.size).toBe('large');
    expect(o.rules!.startAge).toBe(2);
    expect(o.rules!.lastAge).toBe(4);
    expect(o.rules!.resources).toBe('high');
    expect(o.rules!.relicVictory).toBe(true);
    expect(o.rules!.wonderVictory).toBe(false);
  });
});
