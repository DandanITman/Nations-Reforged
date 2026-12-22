// The effect hook of every squad ability, by id (play-test round 10b). A new ability: add its row to
// data/abilities.ts ABILITIES, write its hook file here (an AbilityEffect), and list it below.

import type { AbilityId } from '../../../data/abilities';
import type { AbilityEffect } from '../effect';
import { arrowStorm } from './arrowStorm';
import { charge } from './charge';
import { deathWhistle } from './deathWhistle';
import { feignedRetreat } from './feignedRetreat';
import { greekFire } from './greekFire';
import { holdVolley } from './holdVolley';
import { hollowSquare } from './hollowSquare';
import { incendiary } from './incendiary';
import { kirikomi } from './kirikomi';
import { metsubushi } from './metsubushi';
import { palings } from './palings';
import { pila } from './pila';
import { plantStakes } from './plantStakes';
import { rocketSwarm } from './rocketSwarm';
import { rollingStones } from './rollingStones';
import { scatter } from './scatter';
import { setSpears } from './setSpears';
import { stampede } from './stampede';
import { umadome } from './umadome';
import { walkingWalls } from './walkingWalls';
import { wheelAway } from './wheelAway';

export const EFFECTS: Readonly<Record<AbilityId, AbilityEffect>> = {
  setSpears,
  charge,
  plantStakes,
  holdVolley,
  scatter,
  wheelAway,
  incendiary,
  palings,
  hollowSquare,
  pila,
  metsubushi,
  umadome,
  arrowStorm,
  kirikomi,
  feignedRetreat,
  deathWhistle,
  stampede,
  greekFire,
  rocketSwarm,
  walkingWalls,
  rollingStones,
};
