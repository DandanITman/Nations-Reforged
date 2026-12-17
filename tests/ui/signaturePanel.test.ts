// Signature buildings in the UI (play-test round 10b): the power section on the building card (its button,
// tooltip, state text and cooldown sweep, the command it sends), the power cards for the owner and for an
// enemy who sees the building, and the build menu's reasons.

import { describe, expect, it } from 'vitest';
import { SIGNATURES } from '../../src/data/signatures';
import { Selection } from '../../src/input/Selection';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS, flat } from '../sim/fortsHelpers';
import type { Command } from '../../src/sim/types';
import { building, city, ev, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { buildBlockReason } = await import('../../src/ui/BuildMenu');
const { noteFor } = await import('../../src/ui/notify');
const { powerState, powerTitle, sweepShare } = await import('../../src/ui/signaturePanel');

type FakeElT = InstanceType<typeof FakeEl>;

/** A building card for building `id` of player 0 (Japan); `sent` gets every command. */
function panel(w: ReturnType<typeof world>, id: number, sent: Command[]): FakeElT {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return root;
}

describe('signature power section', () => {
  it('shows the Grand Council guard count, its countdown and a missing forest', () => {
    const w = new World(flat(), { seed: 5, players: [{ ...FORT_PLAYERS[0]!, nation: 'haudenosaunee' }] });
    const c = city(w, 0, 'Onondaga', 100, 100, true);
    const council = building(w, 'castra', 0, c.id, 100, 130);
    const read = () => panel(w, council.id, []).find('rw-wardens')[0]!.textContent;
    council.council!.due = 90;
    w.time = 12;
    expect(read()).toBe('Forest Wardens 0/2 · 78 s');
    w.time = 90;
    expect(read()).toContain('Need 4 mature trees within 25 m');
    council.council!.wardens.push(2, 3);
    expect(read()).toBe('Forest Wardens 2/2 · Full');
  });

  it('shows the power, sends signaturePower on a click, and sweeps while it comes back', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 100, 100, true);
    const station = building(w, 'relay_station', 0, c.id, 100, 130);
    const sent: Command[] = [];
    const root = panel(w, station.id, sent);
    const btn = root.find('rw-sigpower');
    expect(btn).toHaveLength(1);
    expect(btn[0]!.title).toContain('Swift Relay');
    expect(root.find('rw-sigstate')[0]!.textContent).toBe('Ready');
    btn[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'signaturePower', player: 0, building: station.id }]);
    // Cast for real: the sweep and the text follow the cooldown.
    w.issue(sent[0]!);
    w.step();
    const def = SIGNATURES.japan;
    expect(powerState(w, 0, def)).toMatch(/^Active: \d+ s$/);
    expect(sweepShare(w, 0, def)).toBeGreaterThan(0.95);
    for (let i = 0; i < 20 * 30; i++) w.step();
    expect(powerState(w, 0, def)).toMatch(/^Ready in \d+ s$/);
  });

  it('has no power section on other buildings or an enemy signature building', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 100, 100, true);
    const barracks = building(w, 'barracks', 0, c.id, 100, 130);
    expect(panel(w, barracks.id, []).find('rw-sigpower')).toHaveLength(0);
    const foe = city(w, 1, 'York', 220, 220, true);
    const keep = building(w, 'royal_keep', 1, foe.id, 220, 250);
    expect(panel(w, keep.id, []).find('rw-sigpower')).toHaveLength(0);
  });

  it('names the price in the tooltip only when there is one', () => {
    expect(powerTitle(SIGNATURES.rome)).toContain('Costs');
    expect(powerTitle(SIGNATURES.japan)).not.toContain('Costs');
  });
});

describe('signature power cards', () => {
  it('tells the owner what it does and warns an enemy who knows the building; an unseen muster says nothing', () => {
    const w = world();
    const c = city(w, 1, 'York', 100, 100, true);
    const keep = building(w, 'royal_keep', 1, c.id, 100, 130);
    const e = ev({ kind: 'signaturePower', owner: 1, building: keep.id, power: 'beaconFires', x: keep.x, z: keep.z, until: 30 });
    const own = noteFor(w, e, 1);
    expect(own?.tone).toBe('good');
    expect(own?.text).toContain('Beacon Fires');
    const foe = noteFor(w, e, 0);
    expect(foe?.tone).toBe('warn');
    expect(foe?.text).toContain('Beacon Fires');
    w.vision.buildingInSight = () => false;
    const muster = ev({ kind: 'signaturePower', owner: 1, building: keep.id, power: 'legionMuster', x: keep.x, z: keep.z, until: 0 });
    expect(noteFor(w, muster, 0)).toBeNull();
  });
});

describe('build menu', () => {
  it('greys another nation\'s signature building and a second one', () => {
    const w = world();
    const ps = w.player(0);
    ps.age = 3;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 10000;
    const c = city(w, 0, 'Edo', 100, 100, true);
    expect(buildBlockReason(w, 0, ps, 'royal_keep')).toBe('Not your nation');
    expect(buildBlockReason(w, 0, ps, 'relay_station')).toBe('');
    building(w, 'relay_station', 0, c.id, 100, 130);
    expect(buildBlockReason(w, 0, ps, 'relay_station')).toBe('Already built');
    ps.age = 2;
    expect(buildBlockReason(w, 0, ps, 'relay_station')).toBe('Needs the Medieval Age');
  });
});
