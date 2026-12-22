import { describe, expect, it } from 'vitest';
import { Selection } from '../src/input/Selection';
import { allowedOrder } from '../src/multiplayer/orders';
import { worldHash } from '../src/save/hash';
import { abilitiesOfSquad, slotOf } from '../src/sim/abilities';
import { createArmy } from '../src/sim/armies/commands';
import type { Command, Squad } from '../src/sim/types';
import type { World } from '../src/sim/World';
import { world } from './ui/armyFixtures';
import { FakeEl, asHtml, installFakeDom } from './ui/fakeDom';

installFakeDom();
const { AbilityBar } = await import('../src/ui/AbilityBar');
const { SkillBar } = await import('../src/ui/SkillBar');

function recruit(w: World, unit: string, owner = 0): Squad {
  return w.spawnSquad(owner, unit, { x: 40 + w.squads.length * 18, z: owner ? 245 : 45 }, 0);
}

function hud(w: World) {
  const selection = new Selection();
  const sent: Command[] = [];
  const deps = { world: w, selection, humanPlayer: 0, issue: (c: Command) => { sent.push(c); w.issue(c); } };
  const root = new FakeEl('div');
  const units = new AbilityBar(asHtml(root), deps);
  const skills = new SkillBar(asHtml(root), deps);
  const visible = (name: string) => root.find(name).filter(el => el.shown);
  return { units, skills, sent, selection, visible };
}

describe('player-wide auto-cast', () => {
  it('uses one matching squad as source, shares only Auto and leaves all manual casts and timers local', () => {
    const w = world();
    const a = recruit(w, 'cn_bronze_sword');
    const b = recruit(w, 'cn_bronze_sword');
    const spear = recruit(w, 'cn_hoko_spear');
    const bows = recruit(w, 'cn_yumi_hunter');
    const foe = recruit(w, 'cn_bronze_sword', 1);
    const { units, visible, sent } = hud(w);
    units.setSquads([spear, a, bows]);
    // Set Spears, Charge!, Plant Stakes, and the archers' Rocket Swarm (round 17).
    expect(visible('rw-abtn')).toHaveLength(4);
    visible('rw-abtn')[1]!.dispatch('click');
    w.step();
    const readyAt = slotOf(a, 'charge')!.readyAt;
    expect(readyAt).toBeGreaterThan(w.time);
    expect(slotOf(b, 'charge')!.on).toBe(false);
    visible('rw-skill-auto')[1]!.dispatch('click');
    expect(allowedOrder(w, 0, sent.at(-1))).toBe(true);
    w.step();
    expect(slotOf(a, 'charge')).toMatchObject({ auto: true, on: true, readyAt });
    expect(slotOf(b, 'charge')).toMatchObject({ auto: true, on: false, readyAt: -Infinity });
    expect(slotOf(spear, 'setSpears')!.auto).toBe(false);
    expect(slotOf(bows, 'plantStakes')!.auto).toBe(false);
    const c = recruit(w, 'cn_tachi_warrior');
    expect(abilitiesOfSquad(w, c).slots[0]!.auto).toBe(true);
    units.setSquads([a]);
    visible('rw-abtn')[0]!.dispatch('contextmenu');
    w.step();
    for (const sq of [a, b, c]) expect(slotOf(sq, 'charge')!.auto).toBe(false);
    expect(slotOf(a, 'charge')!.readyAt).toBe(readyAt);
    expect(slotOf(foe, 'charge')!.auto).toBe(true);
    expect(sent.filter(c => c.kind === 'ability' && c.mode === 'use')).toHaveLength(1);
  });

  it('reconciles legacy mixed Auto on selection without an unrecorded mutation or cast', () => {
    const w = world();
    const a = recruit(w, 'cn_hoko_spear');
    const b = recruit(w, 'cn_hoko_spear');
    const bows = recruit(w, 'cn_yumi_hunter');
    w.issue({ kind: 'ability', player: 0, ability: 'setSpears', mode: 'auto', squadIds: [a.id] });
    w.step();
    const { units, sent, visible } = hud(w);
    units.setSquads([b, bows]);
    units.patch();
    expect(visible('rw-skill-auto')[0]!.classList.contains('on')).toBe(true);
    expect(sent).toEqual([{ kind: 'ability', player: 0, ability: 'setSpears', mode: 'auto', squadIds: [b.id], playerWide: true }]);
    expect(slotOf(b, 'setSpears')!.auto).toBe(false);
    w.step();
    units.setSquads([a, b]);
    expect(sent).toHaveLength(1);
    for (const sq of [a, b]) expect(slotOf(sq, 'setSpears')).toMatchObject({ auto: true, on: false });
    expect(abilitiesOfSquad(w, recruit(w, 'cn_hoko_spear')).slots[0]!.auto).toBe(true);
  });

  it('persists explicit off for a normally automatic ability, never touching a second slot or hostile owner', () => {
    const w = world();
    const roman = recruit(w, 'ro_legionary');
    const enemy = recruit(w, 'ro_legionary', 1);
    const { units, visible, sent } = hud(w);
    units.setSquads([roman]);
    expect(slotOf(roman, 'pila')!.auto).toBe(true);
    visible('rw-abtn').find(b => b.title.startsWith('Pila'))!.dispatch('contextmenu');
    w.step();
    const cmd = sent.at(-1)!;
    expect(allowedOrder(w, 0, { ...cmd, squadIds: [enemy.id] })).toBe(false);
    expect(allowedOrder(w, 0, { ...cmd, playerWide: 'yes' })).toBe(false);
    expect(allowedOrder(w, 0, { ...cmd, mode: 'use' })).toBe(false);
    const next = recruit(w, 'ro_legionary');
    abilitiesOfSquad(w, next);
    expect(slotOf(next, 'pila')!.auto).toBe(false);
    expect(slotOf(enemy, 'pila')!.auto).toBe(true);
    expect(abilitiesOfSquad(w, next).slots.filter(s => s.def.id !== 'pila').every(s => !s.auto)).toBe(true);
  });

  it('synchronizes mixed generals, then switches one skill for present and future armies, never casting from A', () => {
    const w = world();
    const general = recruit(w, 'cn_taisho');
    const a = createArmy(w, 0, [general.id])!;
    const b = createArmy(w, 0, [recruit(w, 'cn_hoko_spear').id])!;
    const enemy = createArmy(w, 1, [recruit(w, 'cn_hoko_spear', 1).id])!;
    w.issue({ kind: 'armySettings', player: 0, army: a.id, autoSkills: { rally: false }, doctrine: null, reinforce: null });
    w.step();
    expect(a.autoSkills.rally).toBe(false);
    expect(b.autoSkills.rally).toBe(true);
    const { skills, selection, sent, visible } = hud(w);
    selection.select([general.id]);
    skills.sync();
    skills.refresh();
    expect(sent).toHaveLength(1);
    expect(allowedOrder(w, 0, sent[0])).toBe(true);
    w.step();
    expect(a.autoSkills.rally).toBe(true);
    const labels = visible('rw-skill-auto');
    expect(labels).toHaveLength(3);
    const checkbox = labels[0]!.children[0]!;
    checkbox.checked = false;
    checkbox.dispatch('change');
    w.step();
    const c = createArmy(w, 0, [recruit(w, 'cn_bronze_sword').id])!;
    for (const army of [a, b, c]) expect(army.autoSkills).toEqual({ rally: false, inspire: true, forcedMarch: true });
    expect(enemy.autoSkills.rally).toBe(true);
    selection.ui.runHotkey('KeyJ', true);
    w.step();
    for (const army of [a, b, c]) expect(army.autoSkills.rally).toBe(true);
    expect(sent).toHaveLength(3);
    expect(sent.every(cmd => cmd.kind === 'armySettings' && cmd.playerWide)).toBe(true);
  });

  it('replays old local commands and new scoped preferences through a JSON log', () => {
    const setup = () => {
      const w = world();
      const a = recruit(w, 'cn_hoko_spear');
      const b = recruit(w, 'cn_hoko_spear');
      const army = createArmy(w, 0, [a.id])!;
      return { w, a, b, army };
    };
    const { w, a, b, army } = setup();
    w.recorder = [];
    w.issue({ kind: 'ability', player: 0, squadIds: [a.id], ability: 'setSpears', mode: 'auto' });
    w.step();
    expect(slotOf(b, 'setSpears')!.auto).toBe(false);
    w.issue({ kind: 'ability', player: 0, squadIds: [a.id], ability: 'setSpears', mode: 'auto', playerWide: true });
    w.issue({ kind: 'armySettings', player: 0, army: army.id, autoSkills: { inspire: false }, doctrine: null, reinforce: null, playerWide: true });
    w.step();
    const copy = setup();
    const log: typeof w.recorder = JSON.parse(JSON.stringify(w.recorder));
    for (let tick = 0; tick < w.tick; tick++) {
      for (const entry of log) if (entry.tick === tick) copy.w.issue(entry.cmd);
      copy.w.step();
      expect(slotOf(copy.b, 'setSpears')!.auto).toBe(tick > 0);
    }
    expect(worldHash(copy.w)).toEqual(worldHash(w));
    expect(copy.w.player(0).autoAbilities).toEqual({ setSpears: true });
    expect(copy.w.player(0).autoSkills).toEqual({ inspire: false });
    expect(copy.army.autoSkills.inspire).toBe(false);
  });
});
