// The effect hook of every squad ability, by id (play-test round 10b). A new ability: add its row to
// data/abilities.ts ABILITIES, write its hook file here (an AbilityEffect), and list it below.

import type { AbilityId } from '../../../data/abilities';
import type { AbilityEffect } from '../effect';
import { arrowStorm } from './arrowStorm';
import { charge } from './charge';
import { holdVolley } from './holdVolley';
import { hollowSquare } from './hollowSquare';
import { incendiary } from './incendiary';
import { kirikomi } from './kirikomi';
import { metsubushi } from './metsubushi';
import { palings } from './palings';
import { pila } from './pila';
import { plantStakes } from './plantStakes';
import { scatter } from './scatter';
import { setSpears } from './setSpears';
import { umadome } from './umadome';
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
};
