// Dev tool, opt in: draws stick-figure sheets of every combat clip set and a few ragdoll falls as
// PNG files, to look at authored poses without a browser. Runs only when POSE_SHEETS names a folder:
//   POSE_SHEETS=./.shots/poses npx vitest run tests/render/poseSheets.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import type { VisualId, WeaponKind } from '../../src/data/units';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { Ragdoll } from '../../src/render/units/ragdoll/Ragdoll';
import { BONES_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { flatMap } from '../sim/helpers';
import { Canvas, drawBones, sheet, type Hands } from './poseSheet';

const OUT = process.env.POSE_SHEETS ?? '';

const hands = (s: CombatSet): Hands => ({ axisR: s.axisR, reachR: s.reachR || 1.2, axisL: s.axisL, reachL: s.reachL || 0.5 });

/** Families and a visual to measure their items from (a stub still authored for another family is ignored). */
const CASES: readonly [string, WeaponKind, boolean, boolean, VisualId][] = [
  ['spear', 'spear', false, false, 'jp_yari_ashigaru'],
  ['spear-shield', 'spear', true, false, 'eg_fatimid_spear'],
  ['polearm', 'polearm', false, false, 'en_billman'],
  ['sword', 'sword', true, false, 'en_man_at_arms'],
  ['bow', 'bow', false, false, 'jp_bushi_archer'],
  ['gun', 'gun', false, false, 'jp_teppo_ashigaru'],
  ['lance', 'lance', true, true, 'en_knight'],
  ['rammer', 'rammer', false, false, 'en_gun_crew'],
];

describe.skipIf(OUT === '')('pose sheets', () => {
  it('draws every clip set and ragdoll falls', () => {
    mkdirSync(OUT, { recursive: true });
    for (const [name, kind, shield, mounted, id] of CASES) {
      const def = VISUALS[id];
      const b = buildVisual(def);
      const s = combatSetFor(kind, shield, mounted, def.weapon === kind ? b : { ...b, heldR: null, heldL: null });
      const h = hands(s);
      sheet(join(OUT, `${name}-fight.png`), [s.ready, ...s.swings, s.block, s.brace, s.charge], h);
      const ranged = [...(s.aim ? [s.aim] : []), ...(s.fire ? [s.fire] : []), ...s.reload];
      if (ranged.length > 0) sheet(join(OUT, `${name}-ranged.png`), ranged, h);
      sheet(join(OUT, `${name}-body.png`), [s.fallBack, s.fallFwd, s.crumple, s.getUpBack, s.getUpFront, s.knock], h, 0, true);
    }

    const map = flatMap(200);
    const built = buildVisual(VISUALS.jp_yari_ashigaru);
    const s = combatSetFor('spear', false, false, built);
    const pushes: [number, number, number][] = [
      [0, -1, 0.3],
      [0, 1, 0.4],
      [1, 0, 0.3],
      [0, -1, 1],
    ];
    const times = [0, 0.15, 0.3, 0.45, 0.6, 0.9, 1.4, 3];
    const cv = new Canvas(330 * times.length, 300 * pushes.length);
    const h: Hands = { axisR: s.axisR, reachR: 1.6, axisL: null, reachL: 0 };
    pushes.forEach(([dx, dz, f], row) => {
      const bones = new Float32Array(BONES_SIZE);
      const pose = new Float32Array(POSE_SIZE);
      pose.set(s.carry.base);
      solvePose(pose, bones);
      const rag = new Ragdoll();
      rag.init(bones, 100, 5, 100, 1, 0, 1, built.heldR?.tip ?? null, null, map);
      rag.push(dx, dz, f, 0, 1, 1, false);
      const out = new Float32Array(BONES_SIZE);
      let t = 0;
      times.forEach((at, col) => {
        while (t < at - 1e-9) {
          rag.step(map);
          t += 1 / 60;
        }
        rag.write(out);
        drawBones(cv, col * 330 + 165, row * 300 + 278, 100, out, h);
      });
    });
    cv.save(join(OUT, 'ragdoll-falls.png'));
  });
});
