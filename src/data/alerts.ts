// Alerts and notifications (GDD section 11, docs/TECH.md section 24).

export type AlertKind = 'attack' | 'cityLost' | 'objectiveLost' | 'routeMissing' | 'idle' | 'lowIncome';

export interface AlertDef {
  kind: AlertKind;
  name: string;
  /** Lower comes first (GDD 11: attack, city lost, objective lost, route missing, idle units, low income). */
  priority: number;
  /** Seconds before the same alert in the same region sounds again. */
  cooldown: number;
}

export const ALERTS: Record<AlertKind, AlertDef> = {
  attack: { kind: 'attack', name: 'Under attack', priority: 0, cooldown: 20 },
  cityLost: { kind: 'cityLost', name: 'City lost', priority: 1, cooldown: 0 },
  objectiveLost: { kind: 'objectiveLost', name: 'Objective lost', priority: 2, cooldown: 30 },
  routeMissing: { kind: 'routeMissing', name: 'Route missing', priority: 3, cooldown: 30 },
  idle: { kind: 'idle', name: 'Idle units', priority: 4, cooldown: 60 },
  lowIncome: { kind: 'lowIncome', name: 'Low income', priority: 5, cooldown: 120 },
};

/** The red glow on an attacked area (GDD 11): radius (m) and seconds it lasts after the last hit. */
/**
 * Attack glow (round 10b: a short warning, not a lasting tint). `show`: seconds a glow lasts from its first
 * hit even while hits keep coming; `rearm`: a quiet gap (s) after which a new hit there glows again.
 */
export const ATTACK_GLOW = { radius: 40, hold: 8, show: 6, rearm: 30 };

/** Town bell (GDD 7.5): citizens of the city within this distance run into the Town Hall. */
export const TOWN_BELL = {
  radius: 90,
  /** Each this many citizens inside (rounded up) add one arrow to every Town Hall volley. */
  citizensPerArrow: 5,
  /** Most citizens a Town Hall holds at city level 0; each city level adds `perLevel` (play-test round 10). */
  capacity: 20,
  perLevel: 5,
  /** Most citizens a finished standalone fort holds; a Watch Fort holds `watchCapacity`. */
  fortCapacity: 20,
  watchCapacity: 10,
  /** Own forts within the radius plus this (m) of the Town Hall shelter citizens too. */
  fortPad: 20,
};
