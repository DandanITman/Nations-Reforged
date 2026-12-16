import { describe, expect, it } from 'vitest';
import { counter, unitClass } from '../../src/data/counters';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { unitRoleText } from '../../src/ui/unitRoleText';

const hint = (id: string) => unitRoleText(getUnitType(id));

describe('unit role hints', () => {
  it('provides one line for every squad without inserting extra tooltip rows', () => {
    for (const type of UNIT_TYPES) {
      expect(unitRoleText(type), type.id).toMatch(/^\S[^\r\n]*\S$/);
    }
  });

  it('distinguishes bracing against cavalry from dealing extra melee damage to spears and archers', () => {
    const sword = getUnitType('jp_bronze_sword');
    expect(hint('jp_hoko_spear')).toMatch(/Set Spears.*cavalry/);
    expect(unitRoleText(sword)).toMatch(/spearmen.*archers.*melee/);
    for (const target of ['jp_hoko_spear', 'jp_yumi_hunter']) {
      expect(counter(unitClass(sword), getUnitType(target), true)).toBeGreaterThan(1);
    }
  });

  it('respects weapon differences within a training line', () => {
    expect(hint('eg_war_chariot')).toContain('arrows');
    expect(hint('eg_heavy_chariot')).toMatch(/charge/i);
    expect(hint('eg_mamluk_horse_archer')).toContain('arrows');
    expect(hint('eg_naffatun')).toContain('fire pots');
    expect(hint('ro_veles')).toContain('javelins');
    expect(hint('jp_iga_shinobi')).toContain('hidden');
  });

  it('explains how siege crews help take a wall', () => {
    expect(hint('en_ladder_crew')).toMatch(/wall.*infantry/);
    expect(hint('en_ram')).toContain('gates');
    expect(hint('en_trebuchet')).toContain('structures only');
    expect(hint('en_ballista')).toContain('soldiers');
  });

  it('distinguishes supply from trade and army leaders from engineers', () => {
    expect(hint('eg_supply')).toContain('supplied');
    expect(hint('eg_caravan')).toContain('trade routes');
    expect(hint('eg_engineer')).toContain('traps');
    expect(hint('eg_commander')).toContain('army');
    expect(hint('eg_saladin')).toContain('war cry');
  });
});
