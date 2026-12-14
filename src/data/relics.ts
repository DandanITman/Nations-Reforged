// Artifacts (GDD 12.2): priests carry them to a temple outside the capital; each gives one clear bonus
// while housed. Relic victory (GDD 13.2): hold every relic for RELIC_HOLD seconds.

export type RelicBonus = 'gather' | 'skill' | 'research' | 'heal' | 'trade' | 'defense';

export interface RelicDef {
  id: string;
  name: string;
  bonus: RelicBonus;
  /** Size of the bonus: a fraction (0.1 = +10 percent), or melee skill points. */
  value: number;
  help: string;
}

export const RELICS: readonly RelicDef[] = [
  { id: 'sun_disk', name: 'Sun Disk', bonus: 'gather', value: 0.08, help: '+8 percent food and timber gathering.' },
  { id: 'war_banner', name: 'Ancient War Banner', bonus: 'skill', value: 0.05, help: '+0.05 melee skill for your squads.' },
  { id: 'star_chart', name: 'Star Chart', bonus: 'research', value: 0.15, help: 'Research is 15 percent faster.' },
  { id: 'healing_spring', name: 'Healing Spring Stone', bonus: 'heal', value: 0.5, help: 'Wounded soldiers near your cities heal twice as fast.' },
  { id: 'golden_scale', name: 'Golden Scale', bonus: 'trade', value: 0.15, help: '+15 percent trade income.' },
  { id: 'iron_crown', name: 'Iron Crown', bonus: 'defense', value: 0.2, help: 'Your towers and Town Halls take 20 percent less damage.' },
];

/** Relics placed on a map: 3 on small maps, 4 on normal, 5 on large. */
export const RELICS_PER_SIZE = { small: 3, normal: 4, large: 5 } as const;

/** Relic victory hold time (s) (GDD 13.2: 10 minutes). */
export const RELIC_HOLD = 600;

/** A priest carrying a relic moves at this share of its speed. */
export const RELIC_CARRY_SPEED = 0.6;

/** Seconds an enemy priest needs at a temple to steal a relic from it. */
export const RELIC_STEAL_TIME = 15;

/**
 * Priests heal nearby wounded soldiers: radius (m) and seconds per wound healed out of combat (play-test
 * round 10: was 10), and `battle` seconds per wound while the man's squad fights. A priest in an army
 * walks only to wounded men within `armyLeash` m of the army's centre. An idle priest walks
 * on its own to the nearest friendly squad with wounded men within `seek` m (play-test round 9: priests
 * stood still and healed too slowly to notice). It keeps clear of squads with an enemy within `danger` m.
 */
export const PRIEST_HEAL = { radius: 12, seconds: 5, battle: 30, seek: 45, danger: 12, armyLeash: 20 };
