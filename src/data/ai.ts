// AI opponents (GDD 14, docs/TECH.md section 25): difficulty and nation personalities.

import type { Doctrine } from './armies';
import type { NationId } from './nations';
import type { Difficulty } from './players';
import type { UnitLine } from './units';

export interface DifficultyDef {
  id: Difficulty;
  name: string;
  /** Seconds between AI thinks. */
  think: number;
  /** Most commands the AI issues per minute. */
  commandsPerMinute: number;
  /** Seconds before the AI answers an attack on its land. */
  reaction: number;
  /** Chance a good planned step is skipped (a mistake). */
  slip: number;
  /** Seconds into the match of the first attack wave (roughly; scouting and army size decide). */
  firstAttack: number;
  /** Army strength (soldiers) the first wave waits for. */
  firstWave: number;
  /**
   * Gathering and age cost multipliers of an AI player (sim/economy work and research). Expert gets
   * small bonuses (GDD 14, the lobby says so); play-test round 11: Easy and Normal gather slower and pay
   * more for an age.
   */
  gatherMul: number;
  ageCostMul: number;
  /** Play-test round 11: scales the military's share of spending (a smaller standing army). */
  armyMul: number;
  /** Play-test round 11: no wave leaves before this many seconds into the match, however big the army (0: no wait). */
  firstLeave: number;
  /** Play-test round 11: scales how fast later waves grow (WAVE_GROW). */
  waveGrow: number;
  /** Play-test round 11: a wave takes fighters up to this many x the wave size (at least one squad), the rest stays home (0: all but the guard). */
  waveTake: number;
  /** Play-test round 11: least seconds from the end of one wave to the start of the next (0: no rest). */
  waveRest: number;
  /**
   * Play-test round 11: a calm AI stops adding soldiers once its home army holds this many waves'
   * worth (0: never stops), so a wave that waited for its time is not bigger for it.
   */
  armyCap: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  // Play-test round 11: Easy and Normal were too hard. Easy gathers at 0.75x, pays 1.2x for ages and
  // keeps 0.7x the army share; its first wave is small (one or two squads, at most 20 soldiers),
  // leaves at 8 minutes and grows slowly, with 4 minutes of rest between waves. Normal is about 12
  // percent weaker, its first, medium wave (about 30) leaves at 7.5 minutes. Both keep about a wave
  // at home while calm, and a wave takes about its size (the rest stays home).
  easy: { id: 'easy', name: 'Easy', think: 1.5, commandsPerMinute: 30, reaction: 25, slip: 0.25, firstAttack: 630, firstWave: 16, gatherMul: 0.75, ageCostMul: 1.2, armyMul: 0.7, firstLeave: 480, waveGrow: 0.5, waveTake: 1.25, waveRest: 240, armyCap: 1.2 },
  normal: { id: 'normal', name: 'Normal', think: 1.0, commandsPerMinute: 60, reaction: 12, slip: 0.1, firstAttack: 570, firstWave: 30, gatherMul: 0.88, ageCostMul: 1.08, armyMul: 0.88, firstLeave: 450, waveGrow: 0.8, waveTake: 1, waveRest: 150, armyCap: 1.3 },
  hard: { id: 'hard', name: 'Hard', think: 0.6, commandsPerMinute: 120, reaction: 5, slip: 0.03, firstAttack: 720, firstWave: 70, gatherMul: 1, ageCostMul: 1, armyMul: 1, firstLeave: 0, waveGrow: 1, waveTake: 0, waveRest: 0, armyCap: 0 },
  expert: { id: 'expert', name: 'Expert', think: 0.5, commandsPerMinute: 180, reaction: 3, slip: 0, firstAttack: 600, firstWave: 80, gatherMul: 1.2, ageCostMul: 0.9, armyMul: 1, firstLeave: 0, waveGrow: 1, waveTake: 0, waveRest: 0, armyCap: 0 },
};

/** Nation personalities (GDD 5, 14). */
export interface PersonalityDef {
  nation: NationId;
  name: string;
  /** How it runs its economy and army: raiders ride early, builders grow, traders found cities, legions march heavy foot and engines. */
  style: 'raider' | 'builder' | 'trader' | 'legion';
  doctrine: Doctrine;
  /** Share of military spending on light cavalry and raids. */
  raidShare: number;
  /** Fortify early (and how): 0 never early, 1 as soon as stone allows. */
  wallEagerness: number;
  /** Extra cities wanted beyond the capital. */
  extraCities: number;
  /** Goes for relics with priests and the wonder when the options are on. */
  relics: boolean;
  wonders: boolean;
  /** Scales the soldiers an attack wave waits for, and the time between waves (round 17). */
  waveSize: number;
  waveEvery: number;
  /** The unit lines it loves (above 1) and shuns (below 1), on top of its style (round 17). */
  lines: Partial<Record<UnitLine, number>>;
}

type Plan = Omit<PersonalityDef, 'nation'>;

const PLANS: Record<NationId, Plan> = {
  japan: { name: 'Raider', style: 'raider', doctrine: 'bold', raidShare: 0.35, wallEagerness: 0.4, extraCities: 1, relics: false, wonders: false, waveSize: 1, waveEvery: 1, lines: {} },
  egypt: { name: 'Wonder Builder', style: 'builder', doctrine: 'methodical', raidShare: 0.1, wallEagerness: 0.5, extraCities: 1, relics: true, wonders: true, waveSize: 1, waveEvery: 1, lines: {} },
  england: { name: 'Trader', style: 'trader', doctrine: 'methodical', raidShare: 0.1, wallEagerness: 0.9, extraCities: 2, relics: false, wonders: false, waveSize: 1, waveEvery: 1, lines: {} },
  // Play-test round 8: heavy infantry in shield blocks, siege engines, few riders and almost no raids.
  rome: { name: 'Legion', style: 'legion', doctrine: 'methodical', raidShare: 0.04, wallEagerness: 0.6, extraCities: 2, relics: false, wonders: false, waveSize: 1, waveEvery: 1, lines: {} },
  // Round 17: the nine expansion nations play their own way (before, each was a copy of its source kit).
  // Holds the high ground behind walls, founds many cities, then comes down with one big spear and sling host.
  inca: { name: 'Mountain Lord', style: 'builder', doctrine: 'methodical', raidShare: 0.04, wallEagerness: 0.85, extraCities: 3, relics: false, wonders: false, waveSize: 1.2, waveEvery: 1.2, lines: { spear: 1.5, archers: 1.3 } },
  // Small, frequent wars by shock troops: every fight feeds its prestige.
  mexica: { name: 'Captive Taker', style: 'raider', doctrine: 'bold', raidShare: 0.12, wallEagerness: 0.2, extraCities: 1, relics: false, wonders: false, waveSize: 0.85, waveEvery: 0.65, lines: { shock: 1.9, archers: 1.2, spear: 0.7, lightCav: 0.4, heavyCav: 0.3 } },
  // Everyone rides: constant raids, quick waves, no walls.
  mongols: { name: 'Horde', style: 'raider', doctrine: 'bold', raidShare: 0.5, wallEagerness: 0.05, extraCities: 1, relics: false, wonders: false, waveSize: 0.85, waveEvery: 0.7, lines: { lightCav: 1.8, heavyCav: 1.5, archers: 1.3, spear: 0.5, shock: 0.5 } },
  // Bow bands that strike often and keep their villages open.
  haudenosaunee: { name: 'Ambusher', style: 'raider', doctrine: 'bold', raidShare: 0.2, wallEagerness: 0.3, extraCities: 2, relics: false, wonders: false, waveSize: 0.85, waveEvery: 0.75, lines: { archers: 1.8, spear: 0.8 } },
  // Grows rice and temples, then sends elephants.
  khmer: { name: 'Elephant King', style: 'builder', doctrine: 'bold', raidShare: 0.04, wallEagerness: 0.5, extraCities: 2, relics: true, wonders: true, waveSize: 1.2, waveEvery: 1.25, lines: { heavyCav: 2, spear: 1.2, lightCav: 0.5 } },
  // Walls first, then armoured riders and fire.
  byzantines: { name: 'Fortress', style: 'legion', doctrine: 'methodical', raidShare: 0.08, wallEagerness: 1, extraCities: 1, relics: true, wonders: false, waveSize: 1.1, waveEvery: 1.15, lines: { heavyCav: 1.8, siege: 1.2, shock: 0.8 } },
  // Spreads over the land with many towns, axes and shields.
  kievan_rus: { name: 'Frontier Prince', style: 'trader', doctrine: 'bold', raidShare: 0.15, wallEagerness: 0.6, extraCities: 3, relics: false, wonders: false, waveSize: 1, waveEvery: 0.9, lines: { shock: 1.6, spear: 1.3, archers: 0.7 } },
  // Slow and huge: walls, wonders, then crossbows, guns and engines in mass.
  chinese: { name: 'Dynasty', style: 'builder', doctrine: 'methodical', raidShare: 0.05, wallEagerness: 0.95, extraCities: 2, relics: false, wonders: true, waveSize: 1.4, waveEvery: 1.35, lines: { archers: 1.3, gunpowder: 1.7, artillery: 1.4, siege: 1.3, heavyCav: 0.6 } },
  // A great mixed host out of many rich cities.
  persians: { name: 'King of Kings', style: 'trader', doctrine: 'bold', raidShare: 0.2, wallEagerness: 0.4, extraCities: 3, relics: false, wonders: false, waveSize: 1.3, waveEvery: 1, lines: { archers: 1.3, heavyCav: 1.5, spear: 1.3, siege: 0.8 } },
};

export const PERSONALITY = Object.fromEntries(
  Object.entries(PLANS).map(([nation, plan]) => [nation, { nation, ...plan }]),
) as Record<NationId, PersonalityDef>;

/** A line weighted this much is what the nation's army is built round. */
export const PLAN_LINE = 1.5;

/** The building that trains the line a nation loves most, or null when no line stands out. */
export function planBuilding(p: Pick<PersonalityDef, 'lines'>): 'barracks' | 'stable' | 'siege_works' | null {
  let top: UnitLine | null = null;
  for (const line of Object.keys(p.lines) as UnitLine[]) if (p.lines[line]! >= PLAN_LINE && p.lines[line]! > (top === null ? 0 : p.lines[top]!)) top = line;
  if (top === null) return null;
  return top === 'lightCav' || top === 'heavyCav' ? 'stable' : top === 'siege' || top === 'artillery' ? 'siege_works' : 'barracks';
}

/** At most one AI message every this many seconds per AI (GDD 14). */
export const AI_MESSAGE_GAP = 60;
