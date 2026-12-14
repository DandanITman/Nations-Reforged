// Townsfolk (play-test round 10): every finished House has a family, one adult and one or two kids.
// They are ambient life, not units: no population, no selection, no orders, no gathering, and they do
// not count for victory. Adults stroll between their house, the Town Hall square, the market and other
// buildings of their city and stop to chat; kids run and chase each other near home and the square or
// tag along after their parent. Enemies near, the town bell or a death in the family sends them
// running indoors; enemies can kill them, and a dead one comes back after a while if the house stands.

export const TOWNSFOLK = {
  /** Kids per family: at least, at most. */
  kidsMin: 1,
  kidsMax: 2,
  /** Height scale of a kid (render). */
  kidScale: 0.6,
  /** Ground speeds (m/s): an adult strolling, a kid at play, anyone running for shelter. */
  walk: 1.3,
  kidWalk: 1.5,
  kidRun: 2.6,
  flee: 3.4,
  kidFlee: 2.9,
  /** Turn rate (rad/s) when they change direction. */
  turnRate: 7,
  /** Seconds a decision lasts before the next (a pause, a game, a stroll waits this long at least). */
  thinkMin: 2,
  thinkMax: 5,
  /** Seconds an adult stands at a stop. */
  pauseMin: 3,
  pauseMax: 8,
  /** Chance an adult looks for someone to chat with when it walks on, how far it looks (m). */
  chatChance: 0.35,
  chatSeek: 40,
  /** Seconds a chat lasts, and how far apart the two stand (m). */
  chatMin: 5,
  chatMax: 10,
  chatGap: 1.4,
  /** Stops lie within this share of the city's territory radius from its centre. */
  wanderShare: 0.8,
  /** Kids play within this distance (m) of home or the square. */
  kidRange: 14,
  /** Chase loops round a centre: radius (m) and length (s). */
  loopRadius: 3.5,
  loopMin: 4,
  loopMax: 9,
  /** Seconds a kid tags along after its parent. */
  followMin: 8,
  followMax: 16,
  /** Enemy military within this distance (m) sends them indoors; the bell does too. */
  dangerNear: 35,
  /** Seconds between danger checks (each person on their own beat). */
  checkEvery: 0.5,
  /** Out again after this long (s) with no enemy near and the bell off. */
  calm: 10,
  /** They go in within this distance (m) of any side of the shelter. */
  enter: 1.6,
  /** An enemy soldier within this distance (m) of someone outside may kill them, with this chance per check. */
  killReach: 2.2,
  killChance: 0.45,
  /** A dead family member comes back (from the house) after this long (s), if the house stands. */
  respawn: 90,
  /** A death sends the rest of the family and folk within this distance (m) running. */
  scare: 25,
  /** Path searches per tick for townsfolk (their own budget), and the node limit of each. */
  pathsPerTick: 3,
  pathNodes: 3000,
};
