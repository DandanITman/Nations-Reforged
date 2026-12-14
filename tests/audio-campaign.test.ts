// Army, objective and countdown sounds (docs/TECH.md sections 24.7 and 26.6): event cues, the countdown
// clock, the campaign sound routing with the fog of war, the settings link and the
// character of the new sounds.

import { describe, expect, it } from 'vitest';
import { armyCue, worksBrokenCues, worksHitCues } from '../src/audio/armyCues';
import { CampaignAudio, type SoundSink } from '../src/audio/campaignAudio';
import { GameAudio } from '../src/audio/GameAudio';
import { COUNTDOWN_BEATS_FROM, COUNTDOWN_TICKS_FROM, CountdownWatch, objectiveCue } from '../src/audio/objectiveCues';
import { SOUND_INDEX, SOUND_LIST, soundSeed, type SoundId } from '../src/audio/sounds';
import { FIELDWORKS, type FieldworkKind } from '../src/data/fieldworks';
import { FogFilter } from '../src/render/effects/fog';
import { settings } from '../src/settings/settings';
import { cityDefaults } from '../src/sim/structures';
import type { City, Fieldwork, MapEvent, SimEvent, Squad, VictoryCountdown } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const ev = (e: Record<string, unknown>): SimEvent => ({ seq: 1, tick: 0, ...e }) as SimEvent;

const render = (id: SoundId, variant = 0): { a: Float32Array; sr: number } => {
  const i = SOUND_INDEX[id];
  const def = SOUND_LIST[i]!;
  const sr = def.rate > 0 ? def.rate : 44100;
  return { a: def.render(sr, soundSeed(i, variant)), sr };
};

const rms = (a: Float32Array, from: number, to: number): number => {
  let s = 0;
  const lo = Math.max(0, Math.floor(from));
  const hi = Math.min(a.length, Math.floor(to));
  for (let i = lo; i < hi; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, hi - lo));
};

/** Zero crossings per second over [from, to) seconds: a rough brightness or pitch measure. */
const crossings = (a: Float32Array, sr: number, from: number, to: number): number => {
  let n = 0;
  const lo = Math.max(1, Math.floor(from * sr));
  const hi = Math.min(a.length, Math.floor(to * sr));
  for (let i = lo; i < hi; i++) if (a[i - 1]! < 0 !== a[i]! < 0) n++;
  return n / Math.max(1e-6, (hi - lo) / sr);
};

/** Separate blows: 10 ms windows that jump above `share` of the peak level after a quiet gap. */
const onsets = (a: Float32Array, sr: number, share = 0.5): number => {
  const w = Math.round(0.01 * sr);
  let peak = 0;
  for (let i = 0; i + w <= a.length; i += w) peak = Math.max(peak, rms(a, i, i + w));
  let n = 0;
  let quiet = true;
  for (let i = 0; i + w <= a.length; i += w) {
    const r = rms(a, i, i + w);
    if (quiet && r > peak * share) {
      n++;
      quiet = false;
    } else if (r < peak * share * 0.3) {
      quiet = true;
    }
  }
  return n;
};

function city(id: number, owner: number, x: number, z: number): City {
  return { id, owner, name: 'C', x, z, level: 1, capital: false, radius: 80, townHall: -1, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
}

const countdown = (kind: 'relic' | 'wonder', player: number, endsAt: number): VictoryCountdown => ({ kind, player, endsAt, building: -1 });

describe('army cues', () => {
  const human = 0;

  it('keeps attack alerts visual for both sides', () => {
    for (const owner of [0, 1]) {
      expect(armyCue(ev({ kind: 'alert', alert: 'attack', owner, region: 2, x: 0, z: 0 }), human)).toBeNull();
    }
    expect(armyCue(ev({ kind: 'alert', alert: 'idle', owner: 0, region: 2, x: 0, z: 0 }), human)).toBeNull();
  });

  it('own bell rings and releases near; others toll in the world; others release silently', () => {
    const on = armyCue(ev({ kind: 'bell', city: 1, owner: 0, on: true }), human)!;
    expect(on.sound).toBe('bellRing');
    expect(on.mode).toBe('near');
    const off = armyCue(ev({ kind: 'bell', city: 1, owner: 0, on: false }), human)!;
    expect(off.sound).toBe('bellRelease');
    expect(off.mode).toBe('near');
    expect(off.floor).toBeGreaterThan(0);
    const seen = armyCue(ev({ kind: 'bell', city: 2, owner: 1, on: true }), human)!;
    expect(seen.sound).toBe('bellToll');
    expect(seen.mode).toBe('world');
    expect(armyCue(ev({ kind: 'bell', city: 2, owner: 1, on: false }), human)).toBeNull();
  });

  it('each general skill and a general falling have their sound', () => {
    const skill = (s: string, owner = 0): SoundId | undefined => armyCue(ev({ kind: 'skillUsed', squad: 3, owner, skill: s, x: 0, z: 0 }), human)?.sound;
    expect(skill('rally')).toBe('rallyCall');
    expect(skill('inspire')).toBe('inspire');
    expect(skill('forcedMarch')).toBe('forcedMarch');
    expect(armyCue(ev({ kind: 'skillUsed', squad: 3, owner: 1, skill: 'rally', x: 0, z: 0 }), human)?.mode).toBe('world');
    const own = armyCue(ev({ kind: 'generalDied', army: 1, owner: 0, squad: 3, x: 0, z: 0 }), human);
    expect(own?.sound).toBe('lament');
    expect(own?.mode).toBe('near');
    expect(armyCue(ev({ kind: 'generalDied', army: 1, owner: 1, squad: 3, x: 0, z: 0 }), human)?.mode).toBe('world');
    expect(armyCue(ev({ kind: 'trapDisarmed', trap: 1, owner: 1, by: 0, x: 0, z: 0 }), human)?.sound).toBe('disarm');
    expect(armyCue(ev({ kind: 'armyCreated', army: 1, owner: 0 }), human)).toBeNull();
  });

  it('works break by what they are made of', () => {
    const sounds = (k: FieldworkKind | null): SoundId[] => worksBrokenCues(k).map((c) => c.sound);
    expect(sounds('palisade')).toContain('splinter');
    expect(sounds('stakes')).toContain('splinter');
    expect(sounds('trench')).toContain('shotThud');
    expect(sounds('gabion')).toContain('crumble');
    expect(sounds('wire')).toContain('clang');
    expect(sounds(null)).toContain('splinter');
    for (const k of Object.keys(FIELDWORKS) as FieldworkKind[]) {
      for (const c of worksBrokenCues(k)) expect(SOUND_INDEX[c.sound], `${k}: ${c.sound}`).toBeDefined();
    }
  });
});

describe('objective cues', () => {
  const human = 0;

  it('relics chime, ruins sparkle, coins ring for bribes and hires; own ones carry further', () => {
    expect(objectiveCue(ev({ kind: 'relicTaken', relic: 1, owner: 0, from: -1, x: 0, z: 0 }), human)?.sound).toBe('relicChime');
    expect(objectiveCue(ev({ kind: 'relicHoused', relic: 1, owner: 0, building: 4 }), human)?.mode).toBe('near');
    expect(objectiveCue(ev({ kind: 'relicHoused', relic: 1, owner: 1, building: 4 }), human)?.mode).toBe('world');
    expect(objectiveCue(ev({ kind: 'ruinExplored', objective: 1, owner: 0, reward: 'tech', x: 0, z: 0 }), human)?.sound).toBe('discover');
    expect(objectiveCue(ev({ kind: 'bribed', objective: 1, owner: 0 }), human)?.sound).toBe('coins');
    expect(objectiveCue(ev({ kind: 'mercenariesHired', objective: 1, owner: 1, squad: 9 }), human)?.mode).toBe('world');
    expect(objectiveCue(ev({ kind: 'relicDropped', relic: 1, owner: 1, x: 0, z: 0 }), human)?.sound).toBe('thud');
  });

  it('announcements chime for everyone, raiders blow their horn at their target, the dam and wonders reach everyone', () => {
    const mine = objectiveCue(ev({ kind: 'eventAnnounced', event: 1, eventKind: 'raiders', target: 0, startAt: 40, x: 0, z: 0 }), human)!;
    const theirs = objectiveCue(ev({ kind: 'eventAnnounced', event: 2, eventKind: 'goldRush', target: 1, startAt: 40, x: 0, z: 0 }), human)!;
    expect(mine.sound).toBe('announce');
    expect(mine.mode).toBe('ui');
    expect(theirs.weight).toBeLessThan(mine.weight);
    const raid = objectiveCue(ev({ kind: 'eventStarted', event: 1, eventKind: 'raiders', target: 0, x: 0, z: 0 }), human)!;
    expect(raid.sound).toBe('warHorn');
    expect(raid.mode).toBe('near');
    expect(objectiveCue(ev({ kind: 'eventStarted', event: 1, eventKind: 'raiders', target: 1, x: 0, z: 0 }), human)?.mode).toBe('world');
    expect(objectiveCue(ev({ kind: 'eventStarted', event: 3, eventKind: 'goldRush', target: 0, x: 0, z: 0 }), human)?.sound).toBe('coinShower');
    const dam = objectiveCue(ev({ kind: 'damBroken', objective: 4, by: 1, x: 0, z: 0 }), human)!;
    expect(dam.sound).toBe('damBreak');
    expect(dam.floor).toBeGreaterThan(0);
    expect(objectiveCue(ev({ kind: 'wonderDone', building: 1, owner: 0, wonder: 'x' }), human)?.sound).toBe('wonderFanfare');
    expect(objectiveCue(ev({ kind: 'wonderDone', building: 1, owner: 1, wonder: 'x' }), human)!.weight).toBeLessThan(1);
    expect(objectiveCue(ev({ kind: 'questDone', objective: 1, owner: 0, won: true }), human)?.sound).toBe('discover');
    expect(objectiveCue(ev({ kind: 'questDone', objective: 1, owner: 0, won: false }), human)).toBeNull();
    expect(objectiveCue(ev({ kind: 'countdown', countdown: 'relic', player: 1, endsAt: 600, on: true }), human)?.mode).toBe('ui');
    expect(objectiveCue(ev({ kind: 'countdown', countdown: 'relic', player: 1, endsAt: 600, on: false }), human)).toBeNull();
    for (const id of ['announce', 'wonderFanfare', 'countTick', 'countBeat'] as SoundId[]) expect(SOUND_LIST[SOUND_INDEX[id]]!.ref).toBeGreaterThanOrEqual(1000);
  });
});

describe('countdown clock', () => {
  it('ticks once a second through the last minute, beats through the last ten seconds', () => {
    const w = new CountdownWatch();
    const list = [countdown('wonder', 1, 100)];
    let ticks = 0;
    let beats = 0;
    // 60 frames a second from 30 s before the end to the end.
    for (let t = 70; t < 100; t += 1 / 60) {
      const s = w.update(list, t);
      if (s === 'tick') ticks++;
      if (s === 'beat') beats++;
      if (s !== 'none') expect(100 - t).toBeLessThanOrEqual(COUNTDOWN_TICKS_FROM);
    }
    // The first look (30 s left) starts the clock; then every whole second down to 1 sounds once.
    expect(beats).toBe(COUNTDOWN_BEATS_FROM);
    expect(ticks).toBe(30 - 1 - COUNTDOWN_BEATS_FROM);
  });

  it('starts at a minute, stays quiet earlier, and a stopped or restarted countdown does not tick', () => {
    const w = new CountdownWatch();
    expect(w.update([countdown('relic', 0, 1000)], 0)).toBe('none');
    expect(w.update([countdown('relic', 0, 1000)], 900)).toBe('none');
    // Into the last minute: the first look only starts the clock.
    expect(w.update([countdown('relic', 0, 1000)], 945.5)).toBe('none');
    expect(w.update([countdown('relic', 0, 1000)], 946.2)).toBe('tick');
    // Stopped (gone), then started again with more time: no tick backward.
    expect(w.update([], 947)).toBe('none');
    expect(w.update([countdown('relic', 0, 1600)], 1550.5)).toBe('none');
    expect(w.update([countdown('relic', 0, 1600)], 1550.7)).toBe('none');
    expect(w.update([countdown('relic', 0, 1600)], 1551.6)).toBe('tick');
  });

  it('keeps each kind and player apart; the beat wins over a tick in the same frame', () => {
    const w = new CountdownWatch();
    const list = [countdown('relic', 2, 60), countdown('wonder', 2, 6.5)];
    w.update(list, 0.2);
    expect(w.update(list, 1.2)).toBe('beat');
    expect(w.update(list, 1.3)).toBe('none');
  });
});

/** A sink that records what was counted (`beat`: a work blow heard on its beat). */
function recorder(): SoundSink & { sounds: { sound: SoundId; x: number; z: number; floor: number; ui: boolean; beat?: boolean }[] } {
  const ids = SOUND_LIST.map((d) => d.id);
  const sounds: { sound: SoundId; x: number; z: number; floor: number; ui: boolean; beat?: boolean }[] = [];
  return {
    sounds,
    at: (sound, x, z, _w, floor) => sounds.push({ sound: ids[sound]!, x, z, floor, ui: false }),
    ui: (sound) => sounds.push({ sound: ids[sound]!, x: 0, z: 0, floor: 0, ui: true }),
    beat: (sound, x, z) => sounds.push({ sound: ids[sound]!, x, z, floor: 0, ui: false, beat: true }),
  };
}

/** A squad of `owner` at (x, z) facing `facing`, every man at work (the sim's 'work' action). */
function diggers(world: World, owner: number, x: number, z: number, facing: number): Squad {
  const sq = world.spawnSquad(owner, 'jp_yari_ashigaru', { x, z }, facing);
  for (const so of sq.soldiers) so.action = 'work';
  return sq;
}

function fieldwork(world: World, kind: FieldworkKind, owner: number, x: number, z: number): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: world.newFieldworkId(), kind, owner, x, z, rot: 0, w: def.w, d: def.d, state: 'site', progress: 0, integrity: 10, maxIntegrity: def.integrity };
  world.addFieldwork(f);
  return f;
}

describe('campaign sounds', () => {
  it('places event sounds where they happen: the bell at its city, a relic at its temple, a bribe at the city-state', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    const c = city(world.newCityId(), 0, 120, 140);
    world.addCity(c);
    const sink = recorder();
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    expect(audio.handle(ev({ kind: 'bell', city: c.id, owner: 0, on: true }))).toBe(true);
    expect(sink.sounds[0]).toMatchObject({ sound: 'bellRing', x: 120, z: 140 });
    expect(sink.sounds[0]!.floor).toBeGreaterThan(0);
    audio.handle(ev({ kind: 'alert', alert: 'attack', owner: 0, region: 1, x: 50, z: 60 }));
    expect(sink.sounds).toHaveLength(1);
    audio.handle(ev({ kind: 'eventAnnounced', event: 1, eventKind: 'raiders', target: 0, startAt: 30, x: 5, z: 5 }));
    expect(sink.sounds[1]).toMatchObject({ sound: 'announce', ui: true });
    // A housed relic whose temple is gone cannot be placed: a world sound is then dropped.
    audio.handle(ev({ kind: 'relicHoused', relic: 1, owner: 1, building: 999 }));
    expect(sink.sounds).toHaveLength(2);
    audio.handle(ev({ kind: 'fieldworkRazed', fieldwork: 77, owner: 1, x: 9, z: 9 }));
    expect(sink.sounds[2]).toMatchObject({ sound: 'splinter', x: 9, z: 9 });
    expect(audio.handle(ev({ kind: 'swing', attacker: 1, target: 2, result: 'miss' }))).toBe(false);
  });

  it('the own bell rings once when rung and gives an all clear when released, but not when the city fell', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    const c = city(world.newCityId(), 0, 120, 140);
    world.addCity(c);
    const sink = recorder();
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    audio.handle(ev({ kind: 'bell', city: c.id, owner: 0, on: true }));
    audio.handle(ev({ kind: 'bell', city: c.id, owner: 0, on: false }));
    expect(sink.sounds.map((s) => s.sound)).toEqual(['bellRing', 'bellRelease']);
    expect(sink.sounds[1]).toMatchObject({ x: 120, z: 140 });
    // The bell stopped because the city was taken: no all clear.
    c.owner = 1;
    audio.handle(ev({ kind: 'bell', city: c.id, owner: 0, on: false }));
    // Or because it lies in ruins.
    c.owner = 0;
    c.ruined = true;
    audio.handle(ev({ kind: 'bell', city: c.id, owner: 0, on: false }));
    expect(sink.sounds).toHaveLength(2);
  });

  it('keeps impacts and hooves audible without horns during repeated attacks, charges and tower signals', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const audio = new GameAudio(world);
    const inner = audio as unknown as { handle(e: SimEvent): void; buckets: { count: number }[] };
    const count = (sound: SoundId) => inner.buckets[SOUND_INDEX[sound]]!.count;
    try {
      for (let i = 0; i < 12; i++) {
        const x = 50 + i * 5;
        const z = 60;
        const riders = world.spawnSquad(0, 'jp_kofun_rider', { x, z }, 0);
        inner.handle(ev({ kind: 'alert', alert: 'attack', owner: 0, region: i, x, z, count: 1 }));
        inner.handle(ev({ kind: 'signal', owner: 0, chain: i, x, z }));
        inner.handle(ev({ kind: 'chargeImpact', squad: riders.id, target: -1, force: 6, braced: false, x, z }));
      }
      expect(count('attackHorn')).toBe(0);
      expect(count('signalHorn')).toBe(0);
      expect(count('chargeHorn')).toBe(0);
      for (const id of ['hit', 'knock', 'hooves'] as const) expect(count(id)).toBeGreaterThan(0);
      // The same horn is still used by the distinct Legion Muster power.
      inner.handle(ev({ kind: 'signaturePower', power: 'legionMuster', owner: 0, x: 50, z: 60 }));
      expect(count('chargeHorn')).toBe(1);
    } finally {
      audio.dispose();
    }
  });

  it('ticks the countdown, chinks coins over a running gold rush and hears digging by men at work near the listener', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    const sink = recorder();
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    world.countdowns.push(countdown('wonder', 1, 50));
    const rush: MapEvent = { id: 1, kind: 'goldRush', target: 0, x: 300, z: 300, announceAt: 0, startAt: 0, state: 'active' };
    world.mapEvents.push(rush);
    fieldwork(world, 'trench', 0, 105, 100);
    fieldwork(world, 'palisade', 0, 350, 100);
    const crew = diggers(world, 0, 105, 104, Math.PI);
    diggers(world, 0, 350, 104, Math.PI);
    let t = 0;
    for (let k = 0; k < 200; k++) {
      const t0 = t;
      t += 0.05;
      world.time = t;
      audio.watch(t0, t, 100, 100, 40);
    }
    const count = (id: SoundId): number => sink.sounds.filter((s) => s.sound === id).length;
    // The countdown is in its last minute (50 s left): 10 s of sim time tick about ten times.
    expect(count('countTick')).toBeGreaterThanOrEqual(9);
    expect(count('countTick')).toBeLessThanOrEqual(10);
    expect(count('coins')).toBeGreaterThanOrEqual(6);
    expect(count('dig')).toBeGreaterThanOrEqual(4);
    // Work blows go to the sink as beats (heard on time or not at all).
    expect(sink.sounds.filter((s) => s.sound === 'dig').every((s) => s.beat === true)).toBe(true);
    // The palisade is out of earshot.
    expect(count('hammer')).toBe(0);
    // The men stop work: the digging stops.
    for (const so of crew.soldiers) so.action = 'none';
    sink.sounds.length = 0;
    for (let k = 0; k < 100; k++) {
      const t0 = t;
      t += 0.05;
      world.time = t;
      audio.watch(t0, t, 100, 100, 40);
    }
    expect(count('dig')).toBe(0);
  });

  it('hears no digging at enemy sites the human cannot see', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    world.vision.visible = (_p: number, x: number): boolean => x < 50;
    const sink = recorder();
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    fieldwork(world, 'trench', 1, 105, 100);
    diggers(world, 1, 105, 104, Math.PI);
    let t = 0;
    for (let k = 0; k < 200; k++) {
      const t0 = t;
      t += 0.05;
      world.time = t;
      audio.watch(t0, t, 100, 100, 40);
    }
    expect(sink.sounds.filter((s) => s.sound === 'dig')).toHaveLength(0);
  });

  it('works struck sound by what they are made of: splinters and knocks, dull thuds, clangs', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const sink = recorder();
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    const hit = (f: Fieldwork, cause: string): SimEvent => ev({ kind: 'fieldworkHit', fieldwork: f.id, owner: 0, cause, damage: 80, x: f.x, y: 6, z: f.z });
    const kinds = (e: SimEvent): SoundId[] => {
      sink.sounds.length = 0;
      expect(audio.handle(e)).toBe(true);
      return sink.sounds.map((s) => s.sound);
    };
    const stakes = fieldwork(world, 'stakes', 0, 30, 30);
    const gabion = fieldwork(world, 'gabion', 0, 40, 30);
    const wire = fieldwork(world, 'wire', 0, 50, 30);
    expect(kinds(hit(stakes, 'stone'))).toEqual(['splinter', 'knock']);
    expect(kinds(hit(stakes, 'melee'))).toEqual(['knock']);
    expect(kinds(hit(gabion, 'roundshot'))).toEqual(['shotThud', 'thud']);
    expect(kinds(hit(gabion, 'bolt'))).toEqual(['thud']);
    expect(kinds(hit(wire, 'roundshot'))).toEqual(['clang', 'shotThud']);
    expect(kinds(hit(wire, 'bullet'))).toEqual(['tick']);
    // Placed where the work was struck.
    expect(sink.sounds[0]).toMatchObject({ x: 50, z: 30 });
    // A work already gone is timber by default.
    expect(kinds(ev({ kind: 'fieldworkHit', fieldwork: 999, owner: 0, cause: 'stone', damage: 80, x: 1, y: 0, z: 2 }))).toEqual(['splinter', 'knock']);
    expect(worksHitCues('trench', 'arrow')[0]!.weight).toBeLessThan(worksHitCues('trench', 'bolt')[0]!.weight);
  });
});

describe('game audio settings', () => {
  it('mutes by settings.muted, and by a mute the shell holds without touching the setting', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const saved = settings.muted;
    try {
      settings.muted = false;
      const audio = new GameAudio(world);
      expect(audio.muted).toBe(false);
      settings.muted = true;
      audio.update(0, 0, 0, 60, 1 / 60);
      expect(audio.muted).toBe(true);
      settings.muted = false;
      audio.update(0, 0, 0, 60, 1 / 60);
      expect(audio.muted).toBe(false);
      // A held mute (a menu, a volume at 0) leaves the setting alone.
      audio.setMuted(true);
      expect(audio.muted).toBe(true);
      expect(settings.muted).toBe(false);
      audio.setMuted(false);
      expect(audio.muted).toBe(false);
      audio.dispose();
    } finally {
      settings.muted = saved;
    }
  });
});

describe('army and objective sound character', () => {
  it('the attack horn blows three blasts, the last one held', () => {
    const { a, sr } = render('attackHorn');
    expect(onsets(a, sr, 0.4)).toBe(3);
    expect(rms(a, 0.8 * sr, 1.4 * sr)).toBeGreaterThan(0.1);
    expect(rms(a, a.length - 0.1 * sr, a.length)).toBeLessThan(0.02);
  });

  it('a bell toll rings long and low; the own bell peals ding dong ding once, and its release falls lower and darker', () => {
    const toll = render('bellToll');
    expect(rms(toll.a, 2.5 * toll.sr, 3 * toll.sr)).toBeGreaterThan(0.01);
    expect(rms(toll.a, 0, 0.5 * toll.sr)).toBeGreaterThan(rms(toll.a, 2.5 * toll.sr, 3 * toll.sr) * 2);
    const ring = render('bellRing');
    const rel = render('bellRelease');
    // Short one-shots: they ring out and stop (no loop).
    expect(ring.a.length / ring.sr).toBeLessThan(4);
    expect(rel.a.length / rel.sr).toBeLessThan(4);
    expect(rms(ring.a, ring.a.length - 0.05 * ring.sr, ring.a.length)).toBeLessThan(0.02);
    // Each of the three strokes jumps well above the 10 ms before it.
    const jumps = (a: Float32Array, sr: number, at: number): number => {
      const w = Math.round(0.01 * sr);
      const s = Math.round(at * sr);
      return rms(a, s, s + w) / rms(a, s - w, s);
    };
    expect(rms(ring.a, 0, Math.round(0.01 * ring.sr))).toBeGreaterThan(0.05);
    expect(jumps(ring.a, ring.sr, 0.38), 'stroke 1').toBeGreaterThan(1.3);
    expect(jumps(ring.a, ring.sr, 0.76), 'stroke 2').toBeGreaterThan(1.3);
    expect(jumps(rel.a, rel.sr, 0.62), 'release stroke').toBeGreaterThan(1.3);
    expect(crossings(rel.a, rel.sr, 0.7, 1.5)).toBeLessThan(crossings(ring.a, ring.sr, 0.8, 1.6) * 0.85);
  });

  it('rally stabs twice with a shout; inspire swells after it starts; forced march drums', () => {
    const rally = render('rallyCall');
    expect(onsets(rally.a, rally.sr, 0.45)).toBeGreaterThanOrEqual(2);
    const ins = render('inspire');
    expect(rms(ins.a, 0.4 * ins.sr, 0.8 * ins.sr)).toBeGreaterThan(rms(ins.a, 0, 0.1 * ins.sr));
    const march = render('forcedMarch');
    expect(onsets(march.a, march.sr, 0.4)).toBeGreaterThanOrEqual(3);
  });

  it('a general falls to a low, slow horn', () => {
    const { a, sr } = render('lament');
    expect(rms(a, 1.5 * sr, 2.5 * sr)).toBeGreaterThan(0.08);
    expect(crossings(a, sr, 1.5, 2.5)).toBeLessThan(crossings(render('attackHorn').a, render('attackHorn').sr, 0.8, 1.4));
  });

  it('field works: a spade scrapes then crunches, works break with a snap, disarming clicks', () => {
    const d = render('dig');
    expect(d.a.length / d.sr).toBeLessThan(0.7);
    const s = render('splinter');
    expect(crossings(s.a, s.sr, 0, 0.01)).toBeGreaterThan(2500);
    expect(rms(s.a, 0.1 * s.sr, 0.4 * s.sr)).toBeGreaterThan(0.02);
    const c = render('disarm');
    expect(onsets(c.a, c.sr, 0.3)).toBeGreaterThanOrEqual(3);
  });

  it('ruins and relics chime bright and ring on; the war horn is deep and rough', () => {
    const r = render('discover');
    expect(crossings(r.a, r.sr, 0.3, 0.6)).toBeGreaterThan(1200);
    const relic = render('relicChime');
    expect(rms(relic.a, 1.5 * relic.sr, 2 * relic.sr)).toBeGreaterThan(0.02);
    const horn = render('warHorn');
    expect(rms(horn.a, 0.3 * horn.sr, 1 * horn.sr)).toBeGreaterThan(0.08);
    expect(crossings(horn.a, horn.sr, 0.3, 1)).toBeLessThan(crossings(render('signalHorn').a, render('signalHorn').sr, 0.8, 1.6) * 1.6);
  });

  it('the dam cracks, rumbles, then the water rushes on for seconds', () => {
    const { a, sr } = render('damBreak');
    expect(a.length / sr).toBeGreaterThan(8);
    expect(rms(a, 4 * sr, 6 * sr)).toBeGreaterThan(0.06);
    expect(crossings(a, sr, 0, 0.01)).toBeGreaterThan(2000);
    expect(rms(a, a.length - 0.2 * sr, a.length)).toBeLessThan(rms(a, 4 * sr, 6 * sr) * 0.3);
  });

  it('the wonder fanfare rolls into a held chord; countdown ticks are short and the last ones harder', () => {
    const f = render('wonderFanfare');
    expect(rms(f.a, 2 * f.sr, 2.8 * f.sr)).toBeGreaterThan(0.08);
    const tick = render('countTick');
    const beat = render('countBeat');
    expect(tick.a.length / tick.sr).toBeLessThan(0.2);
    expect(beat.a.length / beat.sr).toBeGreaterThan(tick.a.length / tick.sr);
    // Coins pour on for a while, bright.
    const c = render('coinShower');
    expect(rms(c.a, 0.6 * c.sr, 1 * c.sr)).toBeGreaterThan(0.02);
    expect(crossings(c.a, c.sr, 0.1, 0.8)).toBeGreaterThan(3000);
  });

  it.skipIf(!process.env.PERF)('each new sound renders fast enough to warm up within a few frames', () => {
    const ids: SoundId[] = [
      'attackHorn', 'bellToll', 'rallyCall', 'inspire', 'forcedMarch', 'lament', 'dig', 'splinter', 'disarm',
      'discover', 'relicChime', 'warHorn', 'announce', 'damBreak', 'wonderFanfare', 'countTick', 'countBeat', 'coinShower',
      'bellRing', 'bellRelease',
    ];
    for (const id of ids) {
      // The first render pays for the JIT; time the second.
      render(id);
      const t0 = performance.now();
      render(id);
      const ms = performance.now() - t0;
      console.log(`${id}: ${ms.toFixed(1)} ms`);
      expect(ms, id).toBeLessThan(15);
    }
  });
});
