import type { NationId } from './nations';

/** AI difficulty (GDD 14). Only Expert gets small bonuses, and the lobby says so. */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'expert';

export interface PlayerInfo {
  id: number;
  name: string;
  nation: NationId;
  /** Player colour shown on banners, sashes and shield faces. */
  color: number;
  isHuman: boolean;
  /** Lobby team (GDD 15); players of one team are allies. Undefined = a team of their own. */
  team?: number;
  /** AI difficulty (AI players only). */
  difficulty?: Difficulty;
  /**
   * The neutral side (milestone 7): city-states, neutral forts and raiders. Hostile to everyone,
   * never a winner or loser, no economy or AI of its own (sim/objectives drives it).
   */
  neutral?: boolean;
}

/** Colour of the neutral side (city-states, neutral forts, raiders). */
export const NEUTRAL_COLOR = 0x8a8a7a;

/** Player colours in slot order. Chosen to stay readable on grass, sand and water. */
export const PLAYER_COLORS: readonly number[] = [
  0x2f6fdb, // blue
  0xd63a2f, // red
  0xe0b81f, // yellow
  0x2e9e4f, // green
  0x8e44ad, // purple
  0xe67e22, // orange
];
