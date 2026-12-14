// Who digs at which field work (docs/TECH.md section 30): an army dug in shoulder to shoulder has more
// own sites in reach of a squad than the crew looks at, so the crew keeps the ones nearest the squad,
// and its men work their own works, not a neighbour's far down the line.

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { DigCrew, workDist2 } from '../../src/render/effects/fieldSites';
import type { Fieldwork } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function site(world: World, kind: FieldworkKind, x: number, z: number): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: world.newFieldworkId(), kind, owner: 0, x, z, rot: 0, w: def.w, d: def.d, state: 'site', progress: 0, integrity: 10, maxIntegrity: def.integrity };
  world.addFieldwork(f);
  return f;
}

describe('dig crew', () => {
  it('keeps the works nearest the squad when more own sites are in reach than it looks at', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 5 });
    // Thirty sites of the rest of the army, laid first, 25 to 37 m off.
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      const r = 25 + (i % 4) * 4;
      site(world, 'trench', 150 + Math.cos(a) * r, 150 + Math.sin(a) * r);
    }
    // The squad's own works, laid last, just in front of it.
    const own = [-6, 0, 6].map((dx) => site(world, 'stakes', 150 + dx, 146));
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 150 }, Math.PI);
    for (const so of sq.soldiers) so.action = 'work';
    const crew = new DigCrew(world);
    expect(crew.begin(sq)).toBe(true);
    for (const so of sq.soldiers) {
      const f = crew.workOf(so);
      expect(f).not.toBeNull();
      expect(own).toContain(f);
      expect(workDist2(f!, so.pos.x, so.pos.z)).toBeLessThan(10 * 10);
    }
  });
});
