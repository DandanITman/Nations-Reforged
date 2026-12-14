// Scholars in their city (play-test round 6): they wander between their University and the other
// buildings and the square of its city, stop in pairs or small groups to talk, and run home to shelter
// in the University when trouble comes. The University shoots arrows while they shelter inside.

export const SCHOLAR = {
  /**
   * Play-test round 14: a building trains no more scholars once this many belong to it (those studying
   * there, idle ones it trained, and ones in its queue). One more may come when one dies.
   */
  perBuilding: 7,
  /** Walking pace while they wander, as a share of the run speed (they run home). */
  pace: 0.47,
  /** Seconds a scholar stands at a stop (reading) before he walks on. */
  pauseMin: 4,
  pauseMax: 9,
  /** Seconds a talk lasts. */
  talkMin: 6,
  talkMax: 12,
  /** Chance a scholar seeks someone to talk with when he walks on. */
  talkChance: 0.5,
  /** He looks for a partner within this distance (m). */
  talkSeek: 45,
  /** Most scholars in one talking group. */
  groupMax: 3,
  /** Talkers stand this far apart (m). */
  talkGap: 1.6,
  /** Stops lie within this share of the city's territory radius from its centre. */
  wanderShare: 0.8,
  /** Enemy military within this distance of a scholar sends him home (m). */
  dangerNear: 35,
  /** Or within this distance of his home building (m). */
  dangerHome: 50,
  /**
   * Fast enemies are seen sooner (play-test round 10): an enemy counts as near within its run speed
   * times this many seconds when that is farther than dangerNear (riders at 6 m/s: 60 m), so a
   * scholar on foot still reaches the door before cavalry.
   */
  warnTime: 10,
  /** One scholar who sees an enemy warns the others of his University for this long (s). */
  alarm: 2,
  /** Seconds between danger checks. */
  checkEvery: 0.5,
  /** Out again after this long with no danger (s). */
  calm: 6,
  /** He goes in within this distance (m) of any side of the home (play-test round 10: was its door only). */
  enter: 2.5,
  /** The home building shoots while scholars shelter: range (m), seconds per volley, and one more arrow per this many inside. */
  fireRange: 50,
  firePeriod: 4,
  perArrow: 3,
};
