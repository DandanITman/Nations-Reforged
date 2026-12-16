import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../../src/data/abilities';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { nationKit, NATIONS } from '../../src/data/nations';
import { SIGNATURE_POWERS } from '../../src/data/signatures';
import { TECHS } from '../../src/data/techs';
import { UNIT_TYPES } from '../../src/data/units';
import { iconFile, iconOr } from '../../src/ui/iconFiles';
import { installFakeDom } from './fakeDom';

installFakeDom();
const { abilityIcon } = await import('../../src/ui/AbilityBar');
const { buildingIcon } = await import('../../src/ui/buildingIcons');
const { powerIcon } = await import('../../src/ui/signaturePanel');
const { techIcon, NO_SUPPLY_ICON, JOIN_ICON } = await import('../../src/ui/commandIcons');
const { DELETE_ICON } = await import('../../src/ui/deleteButton');

function painted(html: string, key: string): void {
  expect(html).toContain('rw-picon');
  expect(html).toContain(`${key}.webp`);
}

describe('new content artwork coverage', () => {
  it('has a portrait for every current unit, including generated civil units', () => {
    for (const unit of UNIT_TYPES) expect(iconFile('units', unit.id), unit.id).not.toBeNull();
  });

  it('uses painted icons for every squad ability and signature power', () => {
    for (const ability of ABILITIES) painted(abilityIcon(ability.id), `abilities/${ability.id}`);
    for (const id of Object.keys(SIGNATURE_POWERS)) painted(powerIcon(id), `powers/${id}`);
  });

  it('uses painted research icons for every current technology', () => {
    for (const tech of TECHS) painted(techIcon(tech.id, 'missing'), `techs/${tech.id}`);
  });

  it('covers all buildings and each nation forge variant', () => {
    for (const type of Object.keys(BUILDINGS) as BuildingTypeId[]) painted(buildingIcon(type, null), `buildings/${type}`);
    for (const nation of Object.values(NATIONS)) painted(buildingIcon('forge', nation.id), `buildings/forge_${nationKit(nation.id)}`);
  });

  it('covers new command and castle slots and uses a tintable supply mask', () => {
    for (const id of ['generalOrders', 'generalSkills', 'heroSkills']) painted(iconOr('commands', id, ''), `commands/${id}`);
    painted(JOIN_ICON, 'commands/joinArmy');
    painted(DELETE_ICON, 'commands/delete');
    for (const id of ['arrowSlits', 'fireArrows']) painted(iconOr('castle', id, ''), `castle/${id}`);
    expect(NO_SUPPLY_ICON).toContain('rw-micon');
    expect(NO_SUPPLY_ICON).toContain('states/noSupply.webp');
    expect(iconOr('commands', 'missing-test-icon', '<svg></svg>')).toBe('<svg></svg>');
  });
});
