// Notice card icons (docs/ICON_PROMPTS.md sheets 25 and 26, and the notes for the lead): each card kind shows
// its alerts/ or notes/ icon, or the icon of the thing itself (unit, tech, age, objective, relic, trap, wonder,
// rare), on the left of the card; the alert mutes show the alert icons. Checked in a small fake DOM.

import { describe, expect, it } from 'vitest';
import { iconFile } from '../../src/ui/iconFiles';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';
import { ev, objective, relic, trap, world } from './armyFixtures';

installFakeDom();
const { Notifications, noteIconHtml } = await import('../../src/ui/Notifications');
const { createNote, iconIsMono, mergeNote, noteFor, noteIcon, pickIcon, toastNote, refusedNote } = await import('../../src/ui/notify');
const { rareNote } = await import('../../src/ui/rares/rareNotice');

/** True when an icon "category/id" has a PNG file. */
const hasFile = (icon: string): boolean => {
  const i = icon.indexOf('/');
  return i > 0 && iconFile(icon.slice(0, i), icon.slice(i + 1)) !== null;
};

describe('notice icons as data', () => {
  it('gives the alert and notice kinds their alerts/ and notes/ icons', () => {
    const pairs: [Parameters<typeof noteIcon>[0]['kind'], string][] = [
      ['route', 'alerts/routeMissing'],
      ['underAttack', 'alerts/attack'],
      ['lost', 'alerts/cityLost'],
      ['objectiveLost', 'alerts/objectiveLost'],
      ['idle', 'alerts/idle'],
      ['lowIncome', 'alerts/lowIncome'],
      ['built', 'notes/buildingDone'],
      ['cityFounded', 'notes/cityFounded'],
      ['cityLevel', 'notes/cityLevel'],
      ['captured', 'notes/cityCaptured'],
      ['destroyed', 'notes/cityDestroyed'],
      ['breach', 'notes/buildingRazed'],
      ['defeated', 'notes/playerDefeated'],
      ['refused', 'notes/refused'],
      ['aiMessage', 'notes/aiMessage'],
      ['water', 'notes/waterCut'],
      ['patriots', 'notes/patriots'],
      ['general', 'notes/generalDied'],
      ['countdown', 'notes/countdown'],
      ['event', 'notes/eventAnnounced'],
      ['goldRush', 'notes/goldRush'],
      ['dam', 'notes/damBroken'],
      ['quest', 'notes/quest'],
      ['cityState', 'notes/bribed'],
      ['mercs', 'notes/mercenariesHired'],
      ['victory', 'victory/conquest'],
      ['army', 'markers/army'],
    ];
    for (const [kind, icon] of pairs) {
      expect(noteIcon({ kind }), kind).toBe(icon);
      expect(hasFile(icon), icon).toBe(true);
    }
    // A toast has none; a spec's own icon (even '') wins over its kind's.
    expect(noteIcon({ kind: 'toast' })).toBe('');
    expect(noteIcon({ kind: 'built', icon: '' })).toBe('');
    expect(refusedNote('No').icon).toBeUndefined();
    expect(createNote(refusedNote('No')).icon).toBe('notes/refused');
    expect(iconIsMono('markers/army')).toBe(true);
    expect(iconIsMono('notes/quest')).toBe(false);
    expect(pickIcon('techs/no_such_tech', 'notes/researchDone')).toBe('notes/researchDone');
  });

  it('uses the icon of the thing itself where the event names one', () => {
    const w = world();
    const icon = (e: Parameters<typeof ev>[0]): string => noteIcon(noteFor(w, ev(e), 0)!);
    expect(icon({ kind: 'researchDone', owner: 0, tech: 'civic_1' })).toBe('techs/civic_1');
    expect(icon({ kind: 'researchDone', owner: 0, tech: 'no_such_tech' })).toBe('notes/researchDone');
    expect(icon({ kind: 'ageUp', owner: 0, age: 3, x: 0, z: 0 })).toBe('ages/age_3');
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    expect(icon({ kind: 'unitTrained', owner: 0, squad: sq.id, building: -1 })).toBe('units/jp_yari_ashigaru');
    const o = objective(w, 'signalTower', 40, 40);
    expect(icon({ kind: 'objectiveCaptured', owner: 0, from: -1, objective: o.id, x: 40, z: 40 })).toBe('objectives/signalTower');
    expect(icon({ kind: 'objectiveLost', owner: 0, by: 1, objective: o.id, x: 40, z: 40 })).toBe('alerts/objectiveLost');
    const r = relic(w, 30, 30);
    expect(icon({ kind: 'relicTaken', owner: 0, from: -1, relic: r.id, x: 30, z: 30 })).toBe('relics/sun_disk');
    const t = trap(w, 0, 20, 20);
    expect(icon({ kind: 'trapFired', owner: 0, trap: t.id, trapType: 'spike_pit', x: 20, z: 20 })).toBe('traps/spike_pit');
    expect(icon({ kind: 'trapDisarmed', owner: 1, by: 0, trap: t.id, x: 20, z: 20 })).toBe('traps/spike_pit');
    expect(icon({ kind: 'trapDisarmed', owner: 1, by: 0, trap: 999, x: 20, z: 20 })).toBe('commands/disarm');
    expect(icon({ kind: 'wonderDone', owner: 0, building: -1, wonder: 'great_shrine' })).toBe('wonders/great_shrine');
    expect(icon({ kind: 'skillUsed', owner: 0, squad: sq.id, skill: 'rally', x: 0, z: 0 })).toBe('skills/rally');
    expect(icon({ kind: 'alert', alert: 'attack', owner: 0, region: 2, x: 1, z: 1, count: 1 })).toBe('alerts/attack');
    expect(icon({ kind: 'alert', alert: 'idle', owner: 0, region: 2, x: 1, z: 1, count: 1 })).toBe('alerts/idle');
    expect(icon({ kind: 'alert', alert: 'lowIncome', owner: 0, region: -1, x: 1, z: 1, count: 1 })).toBe('alerts/lowIncome');
    expect(icon({ kind: 'signal', owner: 0, chain: 1, x: 0, z: 0 })).toBe('objectives/signalTower');
    expect(icon({ kind: 'victory', player: 0 })).toBe('victory/conquest');
    expect(noteIcon(rareNote({ site: { id: 1, kind: 'silk', x: 0, z: 0 }, merchants: 1, free: 1 }))).toBe('rares/silk');
    for (const i of ['techs/civic_1', 'ages/age_3', 'units/jp_yari_ashigaru', 'objectives/signalTower', 'relics/sun_disk', 'traps/spike_pit', 'wonders/great_shrine', 'skills/rally', 'rares/silk']) {
      expect(hasFile(i), i).toBe(true);
    }
  });

  it('turns the announced event icon into the raiders as the card merges', () => {
    const w = world();
    const announced = noteFor(w, ev({ kind: 'eventAnnounced', target: 0, event: 1, eventKind: 'raiders', startAt: 60, x: 10, z: 10 }), 0)!;
    const note = createNote(announced);
    expect(note.icon).toBe('notes/eventAnnounced');
    mergeNote(note, noteFor(w, ev({ kind: 'eventStarted', target: 0, event: 1, eventKind: 'raiders', x: 10, z: 10 }), 0)!);
    expect(note.icon).toBe('notes/raiders');
  });
});

function notes(): { root: FakeEl; n: InstanceType<typeof Notifications> } {
  const root = new FakeEl('div');
  const n = new Notifications(asHtml(root), { world: world(), player: 0, jump: () => {}, muted: () => [] });
  return { root, n };
}

describe('notice icons on screen', () => {
  it('puts the painted file in the card slot in place of the dot', () => {
    const { root, n } = notes();
    n.add(refusedNote('Not enough food'));
    const card = root.find('rw-note')[0]!;
    const slot = card.find('rw-note-icon')[0]!;
    expect(slot.hidden).toBe(false);
    expect(slot.innerHTML).toContain('rw-picon');
    expect(slot.innerHTML).toContain('refused');
    expect(card.classList.contains('rw-note-iconed')).toBe(true);
  });

  it('keeps today\'s look on a card without an icon, and draws MONO icons as a mask', () => {
    const { root, n } = notes();
    n.add(toastNote('Game saved', 'info'));
    const card = root.find('rw-note')[0]!;
    expect(card.find('rw-note-icon')[0]!.hidden).toBe(true);
    expect(card.classList.contains('rw-note-iconed')).toBe(false);
    expect(noteIconHtml('markers/army')).toContain('rw-micon');
    expect(noteIconHtml('notes/no_such_icon')).toBe('');
    expect(noteIconHtml('')).toBe('');
  });

  it('shows each alert icon in the alert mutes', () => {
    const { root } = notes();
    const icons = root.find('rw-alertset-icon');
    expect(icons).toHaveLength(6);
    for (const kind of ['attack', 'cityLost', 'objectiveLost', 'routeMissing', 'idle', 'lowIncome']) {
      expect(icons.some((i) => i.innerHTML.includes('rw-picon') && i.innerHTML.includes(kind)), kind).toBe(true);
    }
  });
});
