// Play-test icons (2026-10-29, B5 buildings): the painted building, wonder and age icons win over the flat
// SVGs, nation variants where there is one, and every unit badge and civil role has its MONO file.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { getUnitType } from '../../src/data/units';
import { WONDERS } from '../../src/data/wonders';
import { Selection } from '../../src/input/Selection';
import type { World } from '../../src/sim/World';
import { badgeArt, BADGE_GLYPHS, CIVIL_GLYPHS, glyphOf } from '../../src/ui/badge';
import { BUILDING_ICONS, BUILDING_SVGS, buildingIcon, wonderIcon } from '../../src/ui/buildingIcons';
import { iconFile } from '../../src/ui/iconFiles';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel, ageUpIcon } = await import('../../src/ui/BuildingPanel');

function panel(w: World, id: number): FakeEl {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {}, toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return root;
}

describe('painted building icons', () => {
  it('uses the PNG of every building type that has one, else the flat SVG', () => {
    for (const type of Object.keys(BUILDINGS) as BuildingTypeId[]) {
      const file = iconFile('buildings', type);
      if (file === null) {
        expect(BUILDING_ICONS[type]).toBe(BUILDING_SVGS[type]);
      } else {
        expect(BUILDING_ICONS[type]).toContain('rw-picon');
        expect(BUILDING_ICONS[type]).toContain(`${type}.webp`);
      }
    }
    // The map sites and the generic wonder are painted too.
    for (const type of ['wonder', 'signal_tower', 'landmark', 'dam', 'siege_camp'] as const) expect(BUILDING_ICONS[type]).toContain(`${type}.webp`);
  });

  it('takes the nation variant where one exists', () => {
    expect(buildingIcon('town_hall', 'rome')).toContain('town_hall_rome.webp');
    expect(buildingIcon('town_hall', 'japan')).toContain('town_hall_japan.webp');
    expect(buildingIcon('farm', 'rome')).toContain('farm.webp');
    expect(buildingIcon('farm', null)).toBe(BUILDING_ICONS.farm);
  });

  it('gives every wonder its own painted icon', () => {
    for (const w of WONDERS) {
      expect(iconFile('wonders', w.id)).not.toBeNull();
      expect(wonderIcon(w.id)).toContain(`wonders/${w.artId ?? w.id}.webp`);
      expect(buildingIcon('wonder', w.nation, w.id)).toContain(`${w.artId ?? w.id}.webp`);
    }
    expect(wonderIcon(null)).toBe(BUILDING_ICONS.wonder);
  });

  it('shows the next age on the age-up tile', () => {
    expect(ageUpIcon(2)).toContain('age_2.webp');
    expect(ageUpIcon(5)).toContain('age_5.webp');
  });

  it('puts the painted icons in the building panel head and age tile', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const hall = panel(w, c.townHall);
    const head = hall.find('rw-bico-lg')[0]!;
    expect(head.innerHTML).toContain('rw-picon');
    expect(head.innerHTML).toContain('town_hall_japan.webp');
    // The age-up tile sits on the Town Hall (play-test round 10).
    const age = hall.find('rw-agebtn')[0]!;
    expect(age.find('rw-ibtn-ico')[0]!.innerHTML).toContain(`age_${w.player(0).age + 1}.webp`);
  });

  it('shows Buy and Sell icons over the Market columns', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const m = building(w, 'market', 0, c.id, 80, 80);
    const root = panel(w, m.id);
    const icons = root.find('rw-mlabel-ico').map((e) => e.innerHTML);
    expect(icons.some((h) => h.includes('buy.webp'))).toBe(true);
    expect(icons.some((h) => h.includes('sell.webp'))).toBe(true);
  });
});

describe('MONO unit badges and role tokens', () => {
  it('has a badges file for every glyph and a roles file for every civil role', () => {
    for (const g of BADGE_GLYPHS) {
      const a = badgeArt(g, false);
      expect(iconFile(a.category, a.id), g).not.toBeNull();
    }
    for (const r of CIVIL_GLYPHS) {
      const a = badgeArt(r, true);
      expect(iconFile(a.category, a.id), r).not.toBeNull();
    }
  });

  it('gives light and heavy cavalry, generals, engineers, heroes and support their own badges', () => {
    expect(iconFile('badges', 'lightCav')).not.toBe(iconFile('badges', 'heavyCav'));
    expect(glyphOf(getUnitType('en_general'))).toBe('general');
    expect(glyphOf(getUnitType('ro_legate'))).toBe('general');
    expect(glyphOf(getUnitType('en_sapper'))).toBe('engineer');
    expect(glyphOf(getUnitType('ro_fabri'))).toBe('engineer');
    expect(glyphOf(getUnitType('ro_caesar'))).toBe('hero');
    expect(BADGE_GLYPHS).toContain('support');
  });
});
