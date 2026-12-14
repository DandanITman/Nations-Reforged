import { describe, expect, it } from 'vitest';
import { FIELDWORK_LIMIT } from '../../src/data/fieldworks';
import { getWonder } from '../../src/data/wonders';
import { wonderBlockReason, wonderOffer } from '../../src/input/wonders';
import type { Fieldwork } from '../../src/sim/types';
import { bellView, shelteredCount } from '../../src/ui/BuildingPanel';
import { wonderTag } from '../../src/ui/BuildMenu';
import { buildTimeOf, structureName } from '../../src/ui/cityText';
import { digInReason, digInText } from '../../src/ui/SelectionPanel';
import { building, city, world } from './armyFixtures';

describe('wonders in the build menu', () => {
  it('offer the nation wonders of the match in era order, the Great Wonder last', () => {
    const w = world();
    expect(wonderOffer(w, 0).map((x) => x.id)).toEqual(['great_shrine', 'great_buddha_hall', 'dejima', 'white_heron']);
    expect(wonderOffer(w, 1).map((x) => x.id)).toEqual(['stonehenge', 'tower_of_london', 'crystal_palace', 'westminster']);
    expect(wonderTag(getWonder('white_heron')!)).toBe('Great Wonder');
    expect(wonderTag(getWonder('great_shrine')!)).toBe('Ancient wonder');
  });

  it('grey a wonder built already, too early, off by the rules, or too dear', () => {
    const w = world();
    const ps = w.player(0);
    const shrine = getWonder('great_shrine')!;
    ps.resources = { food: 0, timber: 5000, stone: 5000, metal: 5000, wealth: 5000, knowledge: 5000, oil: 0 };
    expect(wonderBlockReason(w, 0, shrine)).toBe('');
    // Too early: the age (the sim's wording).
    expect(wonderBlockReason(w, 0, getWonder('dejima')!)).not.toBe('');
    ps.age = 3;
    expect(wonderBlockReason(w, 0, getWonder('white_heron')!)).toBe('Wonder victory is off in this match');
    ps.resources.timber = 0;
    expect(wonderBlockReason(w, 0, shrine)).toMatch(/timber/i);
    const b = building(w, 'wonder', 0, -1, 100, 100);
    b.variant = 'great_shrine';
    b.state = 'site';
    expect(wonderBlockReason(w, 0, shrine)).toBe('Being built already');
    b.state = 'done';
    expect(wonderBlockReason(w, 0, shrine)).toBe('Built already');
    expect(structureName(b, 'japan')).toBe('Great Shrine');
    expect(buildTimeOf(b)).toBe(shrine.buildTime);
  });
});

describe('town bell', () => {
  it('counts citizens sheltered in the Town Hall and words the button', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const a = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 70 }, 0);
    const b = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 70 }, 0);
    w.spawnSquad(0, 'jp_citizen', { x: 60, z: 70 }, 0);
    a.garrison = c.townHall;
    b.garrison = c.townHall;
    expect(shelteredCount(w, c.townHall)).toBe(2);
    const off = bellView(false, 0, 1, 6, 3);
    expect(off.label).toBe('Ring Bell');
    expect(off.text).toMatch(/1 arrow every 3 s now, 6 with 20 inside/);
    const on = bellView(true, 2, 2, 6, 3);
    expect(on.label).toBe('Release');
    expect(on.text).toMatch(/^Sheltered 2\/20 in the Town Hall/);
    expect(bellView(true, 12, 4, 7, 3, 30).text).toMatch(/^Sheltered 12\/30/);
    expect(on.text).toMatch(/Arrows: \d+ every 3 s/);
  });
});

describe('Dig In button', () => {
  it('needs military squads and room under the field defense limit', () => {
    const w = world();
    expect(digInReason(w, 0, 0)).toBe('Select military squads first');
    expect(digInReason(w, 0, 2)).toBe('');
    expect(digInText(w, 0)).toBe('Sharp Stakes (10 Timber each)');
    w.player(0).age = 2;
    expect(digInText(w, 0)).toBe('Shield Wall and Sharp Stakes (10 Timber each)');
    for (let i = 0; i < FIELDWORK_LIMIT; i++) {
      const f: Fieldwork = { id: w.newFieldworkId(), kind: 'stakes', owner: 0, x: 0, z: 0, rot: 0, w: 4, d: 1, state: 'done', progress: 0, integrity: 1, maxIntegrity: 1 };
      w.addFieldwork(f);
    }
    expect(digInReason(w, 0, 2)).toBe(`Field defense limit reached (${FIELDWORK_LIMIT})`);
  });
});
