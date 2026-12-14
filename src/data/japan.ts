// Japan's unique techs (play-test round 10b, docs/IDEAS_round10.md section 2): the fast nation. The tech
// rows are in data/techs.ts (TechDef.nation 'japan'); the squad buttons Metsubushi and Umadome Fences are
// in data/abilities.ts; Nagashino Volley is a general skill (data/armies.ts). This file holds their
// tuning, and that of Kirikomi, the sword line's own button (round 16, free with the nation). The sim side is sim/nations/japan.ts. Times are seconds, distances meters.
// Hayagake replaced the idea's Satoyama Woods: six uniques per nation, and Japan's are about speed.

/** Tech ids. */
export const JP = {
  hayagake: 'hayagake',
  bushido: 'bushido',
  metsubushi: 'metsubushi',
  yabusame: 'yabusame',
  umadome: 'umadome',
  nagashino: 'nagashino',
} as const;

/** Hayagake (Barracks, age 2): Japanese foot soldiers run and charge faster. */
export const HAYAGAKE = {
  /** Run and charge speed multiplier (walk is unchanged). */
  speed: 1.08,
} as const;

/**
 * Bushido (Forge, age 3): a shock squad (the Iga Shinobi are one) down to half its men or fewer makes a
 * last stand: more melee skill and no fatigue slowdown (swings, land chance and pace).
 */
export const BUSHIDO = {
  /** At or below this share of the squad's full size. */
  share: 0.5,
  /** Melee skill added. */
  skill: 0.08,
  /** The shout when the squad drops to half (sim 'cheer' action, seconds). */
  shout: 1.4,
} as const;

/**
 * Metsubushi (Barracks, age 3; ability 'metsubushi'): the Iga Shinobi throw smoke bombs. The cloud
 * stands for `duration` s with `radius` m; every squad shooting from it or into it, of any side, aims at
 * `aim` times its chance. Shinobi in their own cloud are hidden again at once, and enemies must come
 * within `spot` m to see them there (STEALTH.spot outside).
 */
export const SMOKE = {
  radius: 4,
  duration: 8,
  aim: 0.5,
  spot: 4,
  /** Men of the squad who throw a bomb (the 'torch' throw clip), and how long the throw shows. */
  throwers: 2,
  /** Auto-cast: shot at within this many seconds, or in a melee at or below this share of its men. */
  autoShotAt: 2,
  autoShare: 0.6,
} as const;

/**
 * Yabusame (Stable, age 3): Bushi Horse Archers shoot on the move at a trot (never at a gallop): a squad
 * with a target in range keeps to `trot` of its run speed and shoots at `aim` times its chance, also
 * while it rides away (they stay trainable beside the later light horse: data/roster.ts KEPT_UNITS).
 */
export const YABUSAME = {
  unit: 'jp_bushi_horse_archer',
  aim: 0.7,
  /** Share of run speed (below the run gait, so the men count as walking). */
  trot: 0.55,
  /** The squad trots while its target's edge is within its range plus this. */
  reach: 5,
} as const;

/**
 * Umadome Fences (Barracks, age 4; ability 'umadome'): Teppo squads plant bamboo fences (FIELDWORKS
 * umadome: anti-cavalry, light cover, not blocking) in front of them. At most `max` stand per squad.
 */
export const UMADOME = {
  pieces: 2,
  /** Seconds to plant them. */
  time: 10,
  /** Most fences one squad keeps standing. */
  max: 4,
  /** The squad more than this far (m) from a fence pulls it up (section 5: no free walls). */
  leash: 30,
  /** Auto-cast: stood this long (s) with an enemy in front within `autoRange` m (horse first). */
  autoHalt: 3,
  autoRange: 90,
} as const;

/**
 * Kirikomi (play-test round 16, ability 'kirikomi'): Japan's sword line has no shields, so it does not
 * hold a shield wall. On the button the squad breaks ranks (loose order, about 2 m between men), runs at
 * the enemy within `reach` m and fights duels: each man takes a free foe before one his friends already
 * fight. For 20 s the men gain `skill` in melee and can open with two quick cuts against exposed foot.
 * They lose their shields and ranks, so blows of braced spears and
 * pikes do `spearTaken` times the damage, a man who runs onto braced spears dies with chance `spearKill`
 * x the brace (else he is knocked down), and a cavalry charge kills `cavTaken` times as many. When it
 * ends every man takes `fatigue` and a squad that was in tight order closes up again.
 */
export const KIRIKOMI = {
  /** An enemy squad's anchor this close (m) is in reach of the cast (a charge starts at 30 m). */
  reach: 35,
  /** Duels: an enemy who already fights counts this much farther (m) for a man cutting in (others count him GANG_PULL nearer). */
  duelPush: 4,
  /** Speed (m/s) added to the charge burst (Charge! adds 1). */
  speed: 2.25,
  /** Melee skill added while it runs (to the man's blows and his guard). */
  skill: 0.05,
  /** A fast opening cut and a return cut. The rest of the duel uses the normal swing. */
  swingDur: 0.4,
  swingHit: 0.2,
  firstBlow: 4.25,
  returnBlow: 2.5,
  openingAccuracy: 0.23,
  /** A plain Japanese sword Charge! gets a shorter opening window than Kirikomi. */
  chargeWindow: 3,
  /** Damage multiplier of blows by spears and pikes (a brace over 0.5) on the men. */
  spearTaken: 1.5,
  /** Chance per brace point that a man running onto braced spears dies (horse: 0.35). */
  spearKill: 0.35,
  /** Kill chance multiplier of a cavalry charge on the men. */
  cavTaken: 1.5,
  /** Fatigue every man takes when it ends. */
  fatigue: 0.25,
  /** Auto-cast: the attack order's target, foot without braced spears, within this many meters. */
  autoRange: 35,
} as const;

/**
 * Nagashino Volley (Forge, age 5): a general skill. Every own gun squad within the general's aura holds
 * for his signal, then fires its next volley together (every loaded man at once) at `aim` times its
 * chance; then for `fast` s the squads reload `reload` times the time. The signal waits `signal` s for
 * the arm to drop; a squad with no target in range keeps the volley ready for `wait` s.
 */
export const NAGASHINO = {
  aim: 1.15,
  fast: 20,
  reload: 0.8,
  signal: 0.9,
  wait: 10,
  /** The general's arm: the sim 'point' action for this long. */
  point: 1.6,
  /** Auto-cast: at least this many gun squads in the aura have an enemy within `autoRange` m. */
  autoSquads: 1,
  autoRange: 40,
} as const;
