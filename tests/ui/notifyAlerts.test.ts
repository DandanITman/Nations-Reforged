import { describe, expect, it } from 'vitest';
import {
  ALERT_LIFE,
  badgeText,
  clockText,
  compareNotes,
  countdownLeft,
  countdownNoteText,
  createNote,
  mergeNote,
  noteAlert,
  noteFor,
  noteMuted,
  notePriority,
  refusedNote,
  type NoteSpec,
} from '../../src/ui/notify';
import { ALERT_ORDER, withMute } from '../../src/ui/AlertSettings';
import { army, building, city, ev, objective, relic, world } from './armyFixtures';

describe('alert cards', () => {
  it('words attack, idle and low income alerts, and leaves the rest to their own events', () => {
    const w = world();
    const attack = noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 0, region: 2, x: 10, z: 20, count: 1 }), 0)!;
    expect(attack.text).toBe('Under attack: Pine Ridge');
    expect(attack.tone).toBe('bad');
    expect(noteAlert(attack)).toBe('attack');
    expect(attack.life).toBe(ALERT_LIFE);
    expect(noteFor(w, ev({ kind: 'alert', alert: 'idle', owner: 0, region: 5, x: 1, z: 2, count: 1 }), 0)!.text).toBe('Idle squads near Salt Marsh');
    expect(noteAlert(noteFor(w, ev({ kind: 'alert', alert: 'lowIncome', owner: 0, region: -1, x: 1, z: 2, count: 1 }), 0)!)).toBe('lowIncome');
    for (const alert of ['routeMissing', 'cityLost', 'objectiveLost'] as const) {
      expect(noteFor(w, ev({ kind: 'alert', alert, owner: 0, region: 2, x: 1, z: 2, count: 1 }), 0)).toBeNull();
    }
    expect(noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 1, region: 2, x: 1, z: 2, count: 1 }), 0)).toBeNull();
  });

  it('tags older cards with their alert kind', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    expect(noteAlert(noteFor(w, ev({ kind: 'routeMissing', owner: 0, route: 1, region: 2, x: 0, z: 0 }), 0)!)).toBe('routeMissing');
    expect(noteAlert(noteFor(w, ev({ kind: 'captureStart', city: c.id, owner: 0, by: 1, x: 0, z: 0 }), 0)!)).toBe('attack');
    expect(noteAlert(noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 0, to: 1, x: 0, z: 0 }), 0)!)).toBe('cityLost');
    expect(noteAlert(noteFor(w, ev({ kind: 'cityDestroyed', city: c.id, owner: 0, by: 1, x: 0, z: 0 }), 0)!)).toBe('cityLost');
    // The same event as good news for the winner is no alert.
    expect(noteAlert(noteFor(w, ev({ kind: 'cityDestroyed', city: c.id, owner: 1, by: 0, x: 0, z: 0 }), 0)!)).toBeNull();
    expect(noteAlert(refusedNote('No'))).toBeNull();
  });

  it('sort by GDD 11 priority, then other bad news, then the newest', () => {
    const w = world();
    const low = createNote(noteFor(w, ev({ kind: 'alert', alert: 'lowIncome', owner: 0, region: -1, x: 1, z: 1, count: 1 }), 0)!);
    const route = createNote(noteFor(w, ev({ kind: 'routeMissing', owner: 0, route: 1, region: 2, x: 0, z: 0 }), 0)!);
    const attack = createNote(noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 0, region: 2, x: 1, z: 1, count: 1 }), 0)!);
    const refused = createNote(refusedNote('Not enough food'));
    const built = createNote({ kind: 'built', key: 'built', tone: 'info', text: 'Barracks finished', id: 1, x: NaN, z: NaN, life: 8 });
    const sorted = [built, refused, low, route, attack].sort(compareNotes);
    expect(sorted).toEqual([attack, route, low, refused, built]);
    expect(notePriority(attack)).toBe(0);
    expect(notePriority(refused)).toBe(6);
    // Within a priority the newest goes first; a merge makes a card new again.
    const older = createNote(refusedNote('A'));
    const newer = createNote(refusedNote('B'));
    expect([older, newer].sort(compareNotes)).toEqual([newer, older]);
    mergeNote(older, refusedNote('A'));
    expect([older, newer].sort(compareNotes)).toEqual([older, newer]);
  });

  it('stack same-type alerts by place and drop muted kinds', () => {
    const w = world();
    const n = createNote(noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 0, region: 2, x: 1, z: 1, count: 1 }), 0)!);
    mergeNote(n, noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 0, region: 2, x: 2, z: 2, count: 1 }), 0)!);
    expect(n.text).toBe('Under attack: Pine Ridge');
    expect(badgeText(n)).toBe('x2');
    mergeNote(n, noteFor(w, ev({ kind: 'alert', alert: 'attack', owner: 0, region: 5, x: 9, z: 9, count: 1 }), 0)!);
    expect(n.text).toBe('Under attack in 2 places');
    expect(n.x).toBe(9);
    const spec: NoteSpec = noteFor(w, ev({ kind: 'routeMissing', owner: 0, route: 1, region: 2, x: 0, z: 0 }), 0)!;
    expect(noteMuted(spec, ['routeMissing'])).toBe(true);
    expect(noteMuted(spec, ['attack'])).toBe(false);
    expect(noteMuted(refusedNote('No'), ['attack', 'routeMissing'])).toBe(false);
  });

  it('switch mutes in priority order', () => {
    expect(ALERT_ORDER).toEqual(['attack', 'cityLost', 'objectiveLost', 'routeMissing', 'idle', 'lowIncome']);
    expect(withMute([], 'idle', true)).toEqual(['idle']);
    expect(withMute(['lowIncome', 'attack'], 'routeMissing', true)).toEqual(['attack', 'routeMissing', 'lowIncome']);
    expect(withMute(['attack', 'idle'], 'attack', false)).toEqual(['idle']);
  });
});

describe('milestone 5 cards', () => {
  it('cover armies, generals, skills, field works, the bell and disarmed traps', () => {
    const w = world();
    const s = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    const a = army(w, 0, [s]);
    const formed = noteFor(w, ev({ kind: 'armyCreated', army: a.id, owner: 0 }), 0)!;
    expect(formed.text).toBe('1st Army formed');
    expect(formed.tone).toBe('quiet');
    expect(formed.x).toBe(40);
    expect(noteFor(w, ev({ kind: 'armyCreated', army: a.id, owner: 1 }), 0)).toBeNull();
    expect(noteFor(w, ev({ kind: 'generalDied', army: a.id, owner: 0, squad: 9, x: 1, z: 1 }), 0)!.text).toBe('The general of the 1st Army has fallen');
    expect(noteFor(w, ev({ kind: 'generalDied', army: 7, owner: 1, squad: 9, x: 1, z: 1 }), 0)!.text).toBe('Enemy general slain');
    w.vision.visible = () => false;
    expect(noteFor(w, ev({ kind: 'generalDied', army: 7, owner: 1, squad: 9, x: 1, z: 1 }), 0)).toBeNull();
    const skill = noteFor(w, ev({ kind: 'skillUsed', squad: s.id, owner: 0, skill: 'rally', x: 1, z: 1 }), 0)!;
    expect(skill.text).toBe('Rally: 1st Army');
    expect(skill.tone).toBe('quiet');
    expect(noteFor(w, ev({ kind: 'fieldworkDone', fieldwork: 3, owner: 0 }), 0)!.tone).toBe('quiet');
    const c = city(w, 0, 'Edo', 60, 60, true);
    expect(noteFor(w, ev({ kind: 'bell', city: c.id, owner: 0, on: true }), 0)!.text).toBe('Town bell at Edo: citizens take shelter');
    expect(noteFor(w, ev({ kind: 'bell', city: c.id, owner: 0, on: false }), 0)!.text).toBe('Edo: citizens go back to work');
    expect(noteFor(w, ev({ kind: 'trapDisarmed', trap: 1, owner: 1, by: 0, x: 1, z: 1 }), 0)!.tone).toBe('good');
    expect(noteFor(w, ev({ kind: 'trapDisarmed', trap: 1, owner: 0, by: 1, x: 1, z: 1 }), 0)!.tone).toBe('warn');
  });
});

describe('milestone 7 cards', () => {
  it('cover objectives, ruins, city-states, quests and mercenaries', () => {
    const w = world();
    const tower = objective(w, 'signalTower', 100, 100);
    expect(noteFor(w, ev({ kind: 'objectiveCaptured', objective: tower.id, owner: 0, from: -1, x: 1, z: 1 }), 0)!.text).toBe('Took the Signal Tower');
    const lost = noteFor(w, ev({ kind: 'objectiveLost', objective: tower.id, owner: 0, by: 1, x: 1, z: 1 }), 0)!;
    expect(lost.text).toBe('Lost the Signal Tower');
    expect(noteAlert(lost)).toBe('objectiveLost');
    expect(noteFor(w, ev({ kind: 'ruinExplored', objective: 1, owner: 0, reward: 'reveal', x: 1, z: 1 }), 0)!.text).toBe(
      'Ruins explored: the land around is revealed',
    );
    const cs = city(w, 2, 'Nara', 150, 150);
    const state = objective(w, 'cityState', 150, 150, { city: cs.id });
    expect(noteFor(w, ev({ kind: 'bribed', objective: state.id, owner: 0 }), 0)!.text).toBe('Nara joins you');
    expect(noteFor(w, ev({ kind: 'bribed', objective: state.id, owner: 1 }), 0)!.text).toBe('B won over Nara');
    expect(noteFor(w, ev({ kind: 'questDone', objective: state.id, owner: 0, won: false }), 0)!.text).toBe('Quest failed: Nara');
    expect(noteFor(w, ev({ kind: 'questStarted', objective: state.id, owner: 0 }), 0)!.tone).toBe('info');
    const merc = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 30, z: 30 }, 0);
    expect(noteFor(w, ev({ kind: 'mercenariesHired', objective: 1, owner: 0, squad: merc.id }), 0)!.x).toBe(30);
  });

  it('cover relics, the dam and wonders', () => {
    const w = world();
    const r = relic(w, 10, 10);
    expect(noteFor(w, ev({ kind: 'relicTaken', relic: r.id, owner: 0, from: -1, x: 1, z: 1 }), 0)!.text).toBe('Relic taken: Sun Disk');
    expect(noteFor(w, ev({ kind: 'relicTaken', relic: r.id, owner: 1, from: 0, x: 1, z: 1 }), 0)!.text).toBe('Relic stolen: Sun Disk');
    const temple = building(w, 'temple', 0, -1, 90, 90);
    const housed = noteFor(w, ev({ kind: 'relicHoused', relic: r.id, owner: 0, building: temple.id }), 0)!;
    expect(housed.text).toMatch(/^Sun Disk housed: /);
    expect(housed.x).toBe(90);
    expect(noteFor(w, ev({ kind: 'relicDropped', relic: r.id, owner: 0, x: 1, z: 1 }), 0)!.tone).toBe('warn');
    expect(noteFor(w, ev({ kind: 'damBroken', objective: 1, by: 0, x: 1, z: 1 }), 0)!.tone).toBe('good');
    expect(noteFor(w, ev({ kind: 'damBroken', objective: 1, by: 1, x: 1, z: 1 }), 0)!.text).toBe('The dam has broken: the valley floods');
    const wonder = building(w, 'wonder', 1, -1, 200, 200);
    expect(noteFor(w, ev({ kind: 'wonderDone', building: wonder.id, owner: 1, wonder: 'westminster' }), 0)!.tone).toBe('bad');
    expect(noteFor(w, ev({ kind: 'wonderDone', building: wonder.id, owner: 1, wonder: 'stonehenge' }), 0)!.text).toBe('B finished a wonder: Stonehenge');
    expect(noteFor(w, ev({ kind: 'wonderDone', building: wonder.id, owner: 0, wonder: 'great_shrine' }), 0)!.text).toBe(
      'Great Shrine finished: +0.05 melee skill for every squad.',
    );
    // The plain "building finished" card stays quiet for a wonder: wonderDone says it better.
    const own = building(w, 'wonder', 0, -1, 220, 220);
    expect(noteFor(w, ev({ kind: 'buildingDone', building: own.id, owner: 0 }), 0)).toBeNull();
  });

  it('names the city, bearing and countdown and jumps to the settlement on both raid alerts', () => {
    const w = world();
    const home = city(w, 0, 'Edo', 80, 100, true);
    const common = { eventKind: 'raiders', target: 0, event: 4, x: 55, z: 60 } as const;
    w.mapEvents.push({
      id: common.event, kind: 'raiders', target: 0, x: common.x, z: common.z, announceAt: 0, startAt: 45,
      state: 'announced', raid: { city: home.id, fromX: 290, fromZ: 100 },
    });
    const note = createNote(noteFor(w, ev({ kind: 'eventAnnounced', ...common, startAt: 45 }), 0)!);
    expect(note).toMatchObject({ x: home.x, z: home.z });
    expect(countdownNoteText(note, 15)).toBe('Raiders from the east march on Edo in 0:30');
    w.mapEvents[0]!.state = 'active';
    mergeNote(note, noteFor(w, ev({ kind: 'eventStarted', ...common }), 0)!);
    expect(note).toMatchObject({ x: home.x, z: home.z, text: 'Raiders from the east attack Edo!' });
  });

  it('count raiders down with the place, then merge the start into the same card', () => {
    const w = world();
    const spec = noteFor(w, ev({ kind: 'eventAnnounced', event: 4, eventKind: 'raiders', target: 0, startAt: 45, x: 55, z: 60 }), 0)!;
    expect(spec.text).toBe('Raiders strike near Pine Ridge in 0:45');
    expect(noteFor(w, ev({ kind: 'eventAnnounced', event: 4, eventKind: 'raiders', target: 1, startAt: 45, x: 55, z: 60 }), 0)).toBeNull();
    const n = createNote(spec);
    expect(countdownLeft(n, 0)).toBe(45);
    expect(countdownNoteText(n, 20.5)).toBe('Raiders strike near Pine Ridge in 0:25');
    expect(countdownNoteText(n, 45)).toBe('Raiders strike near Pine Ridge');
    const started = noteFor(w, ev({ kind: 'eventStarted', event: 4, eventKind: 'raiders', target: 0, x: 55, z: 60 }), 0)!;
    expect(started.key).toBe(spec.key);
    mergeNote(n, started);
    expect(countdownLeft(n, 10)).toBe(-1);
    expect(n.text).toBe('Raiders attack near Pine Ridge!');
    expect(badgeText(n)).toBe('');
    const rush = noteFor(w, ev({ kind: 'eventAnnounced', event: 5, eventKind: 'goldRush', target: 0, startAt: 30, x: 1, z: 1 }), 0)!;
    expect(rush.tone).toBe('good');
    expect(noteFor(w, ev({ kind: 'goldRush', owner: 0, amount: 120.4, x: 1, z: 1 }), 0)!.text).toBe('Gold rush: +120 wealth');
  });

  it('show victory countdowns to everyone, worded for the viewer', () => {
    const w = world();
    const own = noteFor(w, ev({ kind: 'countdown', countdown: 'relic', player: 0, endsAt: 600, on: true }), 0)!;
    expect(own.text).toBe('Relic victory in 10:00: keep every relic');
    expect(own.tone).toBe('good');
    const theirs = noteFor(w, ev({ kind: 'countdown', countdown: 'wonder', player: 1, endsAt: 900, on: true }), 0)!;
    expect(theirs.text).toBe("B's Great Wonder stands: victory in 15:00");
    expect(theirs.tone).toBe('bad');
    expect(noteFor(w, ev({ kind: 'countdown', countdown: 'wonder', player: 1, endsAt: 0, on: false }), 0)!.tone).toBe('good');
    expect(clockText(59.2)).toBe('1:00');
    expect(clockText(0)).toBe('0:00');
  });
});
