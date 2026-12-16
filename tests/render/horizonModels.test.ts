import { expect, it } from 'vitest';
import { EXPANSION_IDS, isExpansion } from '../../src/data/nations';
import { ELITE_OF, HERO_OF } from '../../src/data/heroes';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { typeSet } from '../../src/render/units/anim/typeSet';
import { buildVisual } from '../../src/render/units/build';
import { VISUALS } from '../../src/render/units/visuals';
import { ToolGroup } from '../../src/render/units/visuals/types';

const featured = [...EXPANSION_IDS.flatMap(n => [ELITE_OF[n], HERO_OF[n]]), 'kr_cossack'];

it('keeps the 19 featured models independent, including mounted and resized squads', () => {
  const models = new Set();
  for (const id of featured) {
    const unit = getUnitType(id);
    expect(unit.visual, id).toBe(id);
    const def = VISUALS[unit.visual];
    expect(def, id).not.toBe(VISUALS[unit.kitVisual!]);
    models.add(def);
    const built = buildVisual(def);
    try {
      const set = typeSet(unit, built);
      for (const clip of [set.aim, set.fire, set.charge, set.hit, ...set.swings]) {
        if (clip) for (const key of clip.keys) expect(key.pose.every(Number.isFinite), id).toBe(true);
      }
      if (unit.hasShield || unit.weapon === 'bow') expect(built.heldL, id).not.toBeNull();
      if (unit.weapon !== 'bow') expect(built.heldR, id).not.toBeNull();
      if (unit.ranged) expect(set.fire, id).not.toBeNull();
    } finally { built.geometry.dispose(); }
  }
  expect(models.size).toBe(19);
});

it('builds every expansion uniform with valid geometry, player colors and all work tools', () => {
  const visited = new Set<string>();
  for (const t of UNIT_TYPES) {
    if (!isExpansion(t.nation) || t.mount === 'beast') continue;
    const def = VISUALS[t.visual];
    expect(def.weapon, t.id).toBe(t.weapon);
    expect(t.kitVisual, t.id).toBeDefined();
    expect(def, t.id).not.toBe(VISUALS[t.kitVisual!]);
    if (visited.has(t.visual)) continue;
    visited.add(t.visual);
    const {geometry, radius, detail} = buildVisual(def);
    try {
      expect(Number.isFinite(radius) && radius > 0, t.id).toBe(true);
      for (const attr of ['position','normal','color','rwPart']) {
        expect(geometry.getAttribute(attr).array.every(Number.isFinite), t.id).toBe(true);
      }
      const rw = geometry.getAttribute('rwPart');
      const groups = new Set<number>();
      let painted = false;
      for (let i=0;i<rw.count;i++) {
        groups.add(rw.getX(i) >> 4);
        if (rw.getY(i)===1) painted = true;
      }
      expect(painted, t.id).toBe(true);
      expect(detail.far, t.id).toBeGreaterThan(0);
      if (t.role==='citizen') {
        for (const group of [ToolGroup.Axe, ToolGroup.Hoe, ToolGroup.Pick, ToolGroup.Hammer])
          expect(groups.has(group), t.id).toBe(true);
      }
    } finally { geometry.dispose(); }
  }
}, 60000);
