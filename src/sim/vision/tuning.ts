// Vision tuning that is not game data (docs/TECH.md section 24.5).

/** A signal chain that fires (TECH 23.3) lets its owner see around the spotted enemy for a while. */
export const SIGNAL_REVEAL = { radius: 40, hold: 8 };

/** Players a vision mask can hold (one bit each). */
export const MAX_VISION_PLAYERS = 32;
