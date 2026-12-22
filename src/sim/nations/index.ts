// Nation uniques (play-test round 10b, docs/IDEAS_round10.md section 2; data/techs.ts techs with a
// `nation`). England is the castle nation, Rome the infantry nation. Each unique is one file here; the
// ones that need a tick run from stepNations (World.step, after the signature buildings). The squad
// abilities among them (Longbow Palings, Hollow Square, Pila) live in sim/abilities/effects. Which player
// has which unique: ./common.ts nationFx. Deterministic: no clocks, no Math.random.
//   England: Murder Holes (./murderHoles.ts), Longbow Palings (ability), Network of Castles
//     (./network.ts), Bill Hooks (./billHooks.ts), Warwolf Siege Train (./warwolf.ts), Hollow Square (ability).
//   Rome: Viae (./viae.ts), Pila (ability), Castra Aestiva (./camps.ts), Cohort Drill (./cohortDrill.ts),
//     Marian Reforms (./marian.ts), Theodosian Walls (./theodosian.ts).
//   Japan (fast): Hayagake, Bushido (./japan.ts), Metsubushi (ability, ./smoke.ts), Yabusame
//     (./onTheMove.ts), Umadome Fences (ability), Nagashino Volley (general skill, ./nagashino.ts).
//   Egypt (plenty, chariots): Nile Granaries, Chariot Runners, Naft Fire, Desert Heat (./egypt.ts),
//     Ta-Seti Bowmen (Arrow Storm ability), Furusiyya (./onTheMove.ts).
//   The nine expansion nations: one war move each (data/horizonWar.ts). Abilities, and the passives in
//     ./warPassives.ts; ./warEdges.ts and ./warState.ts are what combat reads of them.

import type { World } from '../World';
import { stepJapan } from './japan';
import { stepMigration } from './migration';
import { stepMurderHoles } from './murderHoles';
import { stepNetwork } from './network';
import { stepTheodosian } from './theodosian';
import { stepViae } from './viae';
import { stepUndying } from './warPassives';
import { stepWarwolf } from './warwolf';
import { stepWorkElephants } from './workElephant';

export { nationFx } from './common';

/** One sim tick of the nation uniques that act on their own. */
export function stepNations(world: World, dt: number): void {
  stepMigration(world, dt);
  stepMurderHoles(world, dt);
  stepNetwork(world, dt);
  stepViae(world, dt);
  stepWarwolf(world);
  stepTheodosian(world, dt);
  stepJapan(world);
  stepUndying(world);
  stepWorkElephants(world, dt);
}
