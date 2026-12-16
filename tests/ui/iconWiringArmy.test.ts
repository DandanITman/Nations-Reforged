// Icon wiring (2026-10-29, builder B1 army): the army and squad UI picks the painted PNGs (orders, stances,
// formations, doctrines, skills, cries, fieldworks, commands, hud) and the MONO PNGs (states, markers/army),
// and keeps the old SVG where there is no file.

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { getUnitType } from '../../src/data/units';
import { HERO_OF } from '../../src/data/heroes';
import { Selection } from '../../src/input/Selection';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const C = await import('../../src/ui/commandIcons');
const I = await import('../../src/ui/icons');
const { digInWorksIcons } = await import('../../src/ui/SelectionPanel');
const { SkillBar } = await import('../../src/ui/SkillBar');

const painted = (html: string, file: string): void => {
  expect(html).toContain('rw-picon');
  expect(html).toContain(file);
};
const mono = (html: string, file: string): void => {
  expect(html).toContain('rw-micon');
  expect(html).toContain(file);
};

describe('painted army icons', () => {
  it('orders, stances, formations, doctrines and skills use their PNGs', () => {
    for (const [k, html] of Object.entries(C.ORDER_ICONS)) painted(html, `orders/${k}.webp`);
    painted(C.ORDER_ICONS.none, 'orders/none.webp');
    painted(C.ORDER_ICONS.frontLinePush, 'orders/frontLinePush.webp');
    for (const [k, html] of Object.entries(C.STANCE_ICONS)) painted(html, `stances/${k}.webp`);
    painted(C.FORM_TIGHT_ICON, 'formations/tight.webp');
    painted(C.FORM_LOOSE_ICON, 'formations/loose.webp');
    for (const [k, html] of Object.entries(C.DOCTRINE_ICONS)) painted(html, `doctrines/${k}.webp`);
    for (const [k, html] of Object.entries(C.SKILL_ICONS)) painted(html, `skills/${k}.webp`);
    painted(C.STRIKE_CAMP_ICON, 'skills/strikeCamp.webp');
    painted(I.DIG_ICON, 'orders/digIn.webp');
    painted(I.RETREAT_ICON, 'orders/retreat.webp');
    painted(I.AUTO_SCOUT_ICON, 'orders/autoScout.webp');
  });

  it('each hero has his own war cry, an unknown one keeps the shared sword', () => {
    for (const hero of Object.values(HERO_OF)) painted(C.heroCryIcon(hero), getUnitType(hero).artId ? `units/${hero}.webp` : `cries/${hero}.webp`);
    expect(C.heroCryIcon('no_such_hero')).toBe(C.HERO_CRY_ICON);
  });

  it('field works have icons, and the Dig In corner shows the age set', () => {
    for (const k of Object.keys(FIELDWORKS) as FieldworkKind[]) painted(C.fieldworkIcon(k), `fieldworks/${k}.webp`);
    expect(digInWorksIcons(0)).toBe('');
    painted(digInWorksIcons(1), 'fieldworks/stakes.webp');
    const age3 = digInWorksIcons(3);
    expect(age3).toContain('fieldworks/palisade.webp');
    expect(age3).toContain('fieldworks/pavise.webp');
  });

  it('command and HUD constants use their PNGs', () => {
    painted(C.REINFORCE_ICON, 'commands/reinforce.webp');
    painted(C.LEAVE_ICON, 'commands/leaveArmy.webp');
    painted(C.DISBAND_ICON, 'commands/disband.webp');
    painted(C.STOP_ICON, 'commands/stop.webp');
    painted(C.BUILD_ICON, 'commands/build.webp');
    painted(I.ATTACK_MOVE_ICON, 'commands/attackMove.webp');
    painted(I.DISARM_ICON, 'commands/disarm.webp');
    painted(I.SEND_ICON, 'commands/sendAll.webp');
    painted(I.PLUS_ICON, 'commands/makeArmy.webp');
    painted(I.CLOCK_ICON, 'hud/clock.webp');
    painted(I.POP_ICON, 'hud/pop.webp');
    painted(I.TIME_ICON, 'hud/time.webp');
    painted(I.GOVERNOR_ICON, 'hud/governor.webp');
    painted(I.BELL_ICON, 'hud/alertBell.webp');
  });
});

describe('MONO state icons', () => {
  it('squad card and tile states use the states PNGs as masks', () => {
    mono(I.MEN_ICON, 'states/men.webp');
    mono(I.WOUND_ICON, 'states/wound.webp');
    mono(I.HEAL_ICON, 'states/heal.webp');
    mono(I.KILLS_ICON, 'states/kills.webp');
    mono(C.ENGAGED_ICON, 'states/engaged.webp');
    mono(C.CHARGE_ICON, 'states/charging.webp');
    mono(C.RETREATING_ICON, 'states/retreating.webp');
    mono(C.JOB_ICONS.Idle!, 'states/idle.webp');
    for (const r of [1, 2, 3]) mono(I.rankIcon(r), `states/rank_${r}.webp`);
    mono(I.CAPTURE_ICON, 'states/capture.webp');
    mono(I.GENERAL_ICON, 'states/generalBadge.webp');
    mono(I.HERO_ICON, 'states/heroBadge.webp');
    mono(I.WORKER_ICON, 'states/workers.webp');
    mono(I.TRAP_STATE_ICON, 'states/trapState.webp');
    mono(I.REBUILD_STATE_ICON, 'states/rebuildState.webp');
    mono(I.ARMY_ICON, 'markers/army.webp');
  });

  it('keeps the big trap and rebuild fallbacks and the plain chevrons as SVG', () => {
    expect(I.TRAP_ICON.startsWith('<svg')).toBe(true);
    expect(I.REBUILD_ICON.startsWith('<svg')).toBe(true);
    expect(I.chevronsIcon(2).startsWith('<svg')).toBe(true);
  });
});

describe('hero war cry (the general group, play-test round 10)', () => {
  it('shows the selected hero his own war cry, last in the group', () => {
    const w = world();
    const hero = w.spawnSquad(0, 'jp_yoshitsune', { x: 100, z: 100 }, 0);
    const root = new FakeEl('div');
    const selection = new Selection();
    const bar = new SkillBar(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select([hero.id]);
    bar.sync();
    const buttons = root.find('rw-skillbtn');
    const ico = buttons[buttons.length - 1]!.find('rw-ibtn-ico')[0]!;
    painted(ico.innerHTML, 'cries/jp_yoshitsune.webp');
  });
});
