// Map preview on the skirmish setup (play-test round 11): the preview key follows the lobby, the preview map
// is the map the match plays, the cache and the loader (debounce, one build at a time, newest wins), and the
// setup screen shows the map's name and hook beside the preview and numbers the player swatches.

import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/data/maps';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { buildOptions, defaultLobby, lobbyRules, setAiCount, type LobbyState } from '../src/menu/lobby';
import {
  buildPreviewMap,
  keyString,
  PreviewCache,
  PreviewLoader,
  previewKeyOf,
  type PreviewKey,
  type PreviewMap,
  type PreviewRunner,
  type PreviewTimers,
} from '../src/menu/mapPreview';
import { asHtml, FakeEl, installFakeDom } from './ui/fakeDom';

/** Timers the test runs by hand. */
function fakeTimers(): PreviewTimers & { run(): void; count(): number } {
  let next = 1;
  const live = new Map<number, () => void>();
  return {
    set(f) {
      const id = next++;
      live.set(id, f);
      return id;
    },
    clear(h) {
      live.delete(h as number);
    },
    run() {
      const fs = [...live.values()];
      live.clear();
      for (const f of fs) f();
    },
    count: () => live.size,
  };
}

/** A runner that holds each job until the test finishes it, with a tiny stand-in map. */
function heldRunner(): PreviewRunner & { jobs: { key: PreviewKey; done: (m: PreviewMap) => void }[] } {
  const jobs: { key: PreviewKey; done: (m: PreviewMap) => void }[] = [];
  return { jobs, run: (key, done) => void jobs.push({ key, done }) };
}

const stub = (seed: number): PreviewMap => ({ seed }) as PreviewMap;

function lobby(edit: (s: LobbyState) => void = () => undefined): LobbyState {
  const s = defaultLobby(4242);
  s.size = 'small';
  edit(s);
  return s;
}

describe('preview key', () => {
  it('follows the map, size, player count and seed, with Random resolved as the match resolves it', () => {
    const s = lobby((x) => {
      x.map = 'random';
      setAiCount(x, 2);
    });
    const key = previewKeyOf(s)!;
    expect(key).toEqual({ kind: lobbyRules(s).map, size: 'small', players: 3, seed: 4242 });
    expect(keyString(key)).toBe(`${key.kind}|small|3|4242`);
  });

  it('is null while the seed field holds no valid seed', () => {
    expect(previewKeyOf(lobby((x) => (x.seed = Number.NaN)))).toBeNull();
    expect(previewKeyOf(lobby((x) => (x.seed = -1)))).toBeNull();
  });

  it('keeps an explicit zero seed in the preview and match options', () => {
    const s = lobby((x) => (x.seed = 0));
    expect(previewKeyOf(s)?.seed).toBe(0);
    expect(buildOptions(s).seed).toBe(0);
  });
});

describe('preview map', () => {
  it('is the map the match plays (terrain, starts, deposits and sites), also for a Random pick', () => {
    for (const s of [
      lobby(),
      lobby((x) => {
        x.map = 'random';
        x.seed = 777;
        setAiCount(x, 2);
      }),
    ]) {
      const preview = buildPreviewMap(previewKeyOf(s)!);
      const played = createMatch(buildOptions(s)).world.map;
      expect(preview.kind).toBe(played.kind);
      expect(preview.width).toBe(played.width);
      expect(preview.starts).toEqual(played.starts);
      expect(preview.starts.length).toBe(s.players.length);
      expect(preview.deposits).toEqual(played.deposits);
      expect(preview.sites).toEqual(played.sites);
      expect(preview.trees.length).toBe(played.trees.length);
      expect(Array.from(preview.heights)).toEqual(Array.from(played.heights));
      expect(Array.from(preview.kinds)).toEqual(Array.from(played.kinds));
    }
  });

  it('survives a structured clone (the worker posts it to the page)', () => {
    const m = buildPreviewMap(previewKeyOf(lobby())!);
    const c = structuredClone(m);
    expect(c.heights).toBeInstanceOf(Float32Array);
    expect(c.starts).toEqual(m.starts);
    expect(c.sites.length).toBe(m.sites.length);
  });
});

describe('preview cache', () => {
  it('drops the least recently used entry', () => {
    const c = new PreviewCache<number>(2);
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1);
    c.set('c', 3);
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    expect(c.get('c')).toBe(3);
    expect(c.size).toBe(2);
  });
});

describe('preview loader', () => {
  const key = (seed: number): PreviewKey => ({ kind: 'openPlains', size: 'small', players: 2, seed });

  it('waits for the last of quick changes and builds only that one', () => {
    const timers = fakeTimers();
    const runner = heldRunner();
    const got: number[] = [];
    const loader = new PreviewLoader(runner, (k) => got.push(k.seed), new PreviewCache(4), timers, 100);
    expect(loader.request(key(1))).toBeNull();
    expect(loader.request(key(2))).toBeNull();
    expect(loader.request(key(3))).toBeNull();
    expect(timers.count()).toBe(1);
    timers.run();
    expect(runner.jobs.map((j) => j.key.seed)).toEqual([3]);
    expect(loader.pending).toBe(true);
    runner.jobs[0]!.done(stub(3));
    expect(got).toEqual([3]);
    expect(loader.pending).toBe(false);
    // Built once: the next ask is answered at once from the cache.
    expect(loader.request(key(3))?.seed).toBe(3);
  });

  it('builds one map at a time and hands over only the newest', () => {
    const timers = fakeTimers();
    const runner = heldRunner();
    const got: number[] = [];
    const cache = new PreviewCache<PreviewMap>(4);
    const loader = new PreviewLoader(runner, (k) => got.push(k.seed), cache, timers, 100);
    loader.request(key(1));
    timers.run();
    loader.request(key(2));
    timers.run();
    // Seed 1 is still building: seed 2 waits for it.
    expect(runner.jobs.length).toBe(1);
    runner.jobs[0]!.done(stub(1));
    expect(got).toEqual([]);
    expect(cache.get(keyString(key(1)))?.seed).toBe(1);
    expect(runner.jobs.map((j) => j.key.seed)).toEqual([1, 2]);
    runner.jobs[1]!.done(stub(2));
    expect(got).toEqual([2]);
  });

  it('going back to a cached map cancels the wait, and dispose stops everything', () => {
    const timers = fakeTimers();
    const runner = heldRunner();
    const got: number[] = [];
    const cache = new PreviewCache<PreviewMap>(4);
    cache.set(keyString(key(1)), stub(1));
    const loader = new PreviewLoader(runner, (k) => got.push(k.seed), cache, timers, 100);
    expect(loader.request(key(2))).toBeNull();
    expect(loader.request(key(1))?.seed).toBe(1);
    expect(loader.pending).toBe(false);
    timers.run();
    expect(runner.jobs.length).toBe(0);
    loader.request(key(5));
    loader.dispose();
    timers.run();
    expect(runner.jobs.length).toBe(0);
    expect(got).toEqual([]);
  });
});

describe('setup screen', () => {
  installFakeDom();
  // The setup screen looks up child inputs by tag, and listens on the window.
  const plainQuery = FakeEl.prototype.querySelector;
  FakeEl.prototype.querySelector = function (this: FakeEl, sel: string): FakeEl | null {
    if (/^[a-z]+$/.test(sel)) return this.all().find((e) => e.tagName === sel.toUpperCase()) ?? null;
    return plainQuery.call(this, sel);
  };
  (globalThis as unknown as { window: unknown }).window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };

  it('starts with the chosen truce and neutral raid settings, independently of victory rules', async () => {
    const { SkirmishSetup } = await import('../src/menu/SkirmishSetup');
    const parent = new FakeEl('div');
    const started: GameOptions[] = [];
    const setup = new SkirmishSetup(asHtml(parent), defaultLobby(11), {
      onBack() {}, onStart(options) { started.push(options); }, debug: false,
    });
    const peace = parent.find('rw-setup-peace')[0] as FakeEl & { value: string };
    const raids = parent.find('rw-setup-raiders')[0]!;
    expect(peace.value).toBe('0');
    expect(peace.children.map(option => option.textContent)).toEqual(['Off', '5 min', '10 min', '15 min', '20 min', '30 min', '45 min', '60 min']);
    expect(raids.checked).toBe(true);
    peace.value = '20';
    peace.dispatch('change');
    raids.checked = false;
    raids.dispatch('change');
    parent.find('rw-menu-btn-primary')[0]!.dispatch('click');
    expect(started[0]?.rules).toMatchObject({ peaceMinutes: 20, raiders: false, relicVictory: false });
    expect(started[0]?.rules?.events).toBeUndefined();
    setup.dispose();
  });

  it('keeps legacy multiplayer defaults visible when the server cannot store custom rules', async () => {
    const { combatControls } = await import('../src/menu/combatRules');
    const fields = combatControls({ peaceMinutes: 45, raiders: false });
    const root = fields.root as unknown as FakeEl;
    const peace = root.find('rw-setup-peace')[0] as FakeEl & { disabled: boolean };
    const raids = root.find('rw-setup-raiders')[0] as FakeEl & { disabled: boolean };
    fields.supported(true);
    expect(fields.values()).toEqual({ peaceMinutes: 45, raiders: false });
    fields.supported(false);
    expect(peace.disabled && raids.disabled).toBe(true);
    expect(root.find('rw-setup-fixed')[0]!.hidden).toBe(false);
    expect(fields.values()).toEqual({ peaceMinutes: 0, raiders: true });
  });

  it('shows the map name, hook and facts beside the preview and follows map and size changes', async () => {
    const { SkirmishSetup } = await import('../src/menu/SkirmishSetup');
    const parent = new FakeEl('div');
    const s = defaultLobby(55);
    const setup = new SkirmishSetup(asHtml(parent), s, { onBack() {}, onStart() {}, debug: false });
    const text = (cls: string): string => parent.find(cls)[0]!.textContent;
    expect(parent.find('rw-mapprev-frame').length).toBe(1);
    expect(text('rw-mapprev-name')).toBe(MAPS[s.map as 'nileValley'].name);
    expect(text('rw-mapprev-hook')).toBe(MAPS[s.map as 'nileValley'].hook);
    expect(text('rw-mapprev-facts')).toContain('640 m, 2 players, seed 55');
    // Swatches carry the slot numbers the starts are drawn with.
    expect(parent.find('rw-swatch').map((e) => e.textContent)).toEqual(['1', '2']);

    const battlefield = parent.find('rw-setup-battlefield')[0]!;
    const maps = battlefield.find('rw-battlefield');
    const lake = maps.find(b => b.textContent === 'Lakelands')!;
    lake.dispatch('pointerenter');
    const landscape = battlefield.find('rw-landscape')[0]!;
    expect(landscape.children[0]!.src).toContain('lakelands');
    expect(landscape.textContent).toContain(MAPS.lakelands.hook);
    expect(setup.snapshot().map).toBe(s.map);
    lake.dispatch('click');
    expect(text('rw-mapprev-name')).toBe('Lakelands');
    expect(text('rw-mapprev-hook')).toBe(MAPS.lakelands.hook);

    const size = battlefield.find('rw-setup-size')[0]! as FakeEl & { value: string };
    size.value = 'large';
    size.dispatch('change');
    expect(text('rw-mapprev-facts')).toContain('800 m');
    expect(setup.snapshot().size).toBe('large');

    maps.find(b => b.textContent === 'Random map')!.dispatch('click');
    expect(text('rw-mapprev-name')).toBe(MAPS[lobbyRules(setup.snapshot()).map].name);
    expect(text('rw-mapprev-facts')).toContain('Random pick from the seed');
    setup.dispose();
  });

  it('switches presets, shows team assignments, restores custom opponents and pins a typed seed until a reroll', async () => {
    const { SkirmishSetup } = await import('../src/menu/SkirmishSetup');
    const parent = new FakeEl('div');
    const setup = new SkirmishSetup(asHtml(parent), defaultLobby(), { onBack() {}, onStart() {}, debug: false });
    const [duel, pairs, free] = parent.find('rw-setup-format');
    pairs!.dispatch('click');
    expect(setup.snapshot().players.map(p => p.team)).toEqual([1, 2, 1, 2]);
    expect(parent.find('rw-team').map(t => t.textContent)).toEqual(['Team 113', 'Team 224']);
    const name = parent.find('rw-setup-name')[3]! as FakeEl & { value: string };
    name.value = 'Custom opponent';
    name.dispatch('input');
    duel!.dispatch('click');
    expect(setup.snapshot().players).toHaveLength(2);
    free!.dispatch('click');
    expect(setup.snapshot().players.map(p => p.team)).toEqual([0, 0, 0, 0]);
    expect(setup.snapshot().players[3]!.name).toBe(name.value);
    expect(parent.find('rw-team').map(t => t.textContent)).toEqual(['Solo1234']);
    const seed = parent.find('rw-setup-seed-input')[0]! as FakeEl & { value: string };
    seed.value = '0';
    seed.dispatch('input');
    expect(setup.snapshot()).toMatchObject({ seed: 0, keepSeed: true });
    parent.find('rw-dice')[0]!.dispatch('click');
    expect(setup.snapshot().keepSeed).toBe(false);
    setup.dispose();
  });

  it('keeps Start outside the scrolling body and starts only a valid, previewed lobby after rerolling', async () => {
    const { SkirmishSetup } = await import('../src/menu/SkirmishSetup');
    const parent = new FakeEl('div');
    const s = defaultLobby(55);
    s.map = 'random';
    const started: { options: GameOptions; state: LobbyState }[] = [];
    const setup = new SkirmishSetup(asHtml(parent), s, {
      onBack() {},
      onStart: (options, state) => started.push({ options, state }),
      debug: false,
    });
    const footer = parent.find('rw-setup-footer')[0]!;
    const body = parent.find('rw-setup-cols')[0]!;
    const start = footer.find('rw-menu-btn-primary')[0]! as FakeEl & { disabled: boolean };
    expect(body.all()).not.toContain(footer);
    expect(body.all()).not.toContain(start);
    expect(start.disabled).toBe(false);

    const seed = parent.find('rw-setup-seed-input')[0]! as FakeEl & { value: string };
    seed.value = 'not a seed';
    seed.dispatch('input');
    expect(start.disabled).toBe(true);
    expect(parent.find('rw-setup-problems')[0]!.textContent).toContain('The seed must be a whole number');
    // A stale/programmatic click is also rejected by the handler itself.
    start.dispatch('click');
    expect(started).toHaveLength(0);

    const reroll = parent.find('rw-dice')[0]!;
    reroll.dispatch('click');
    expect(start.disabled).toBe(false);
    expect(seed.classList.contains('bad')).toBe(false);
    const first = setup.snapshot().seed;
    reroll.dispatch('click');
    expect(setup.snapshot().seed).not.toBe(first);

    // Two allied players cannot start without an opposing side.
    const teams = parent.find('rw-setup-team') as (FakeEl & { value: string })[];
    for (const team of teams) {
      team.value = '1';
      team.dispatch('change');
    }
    expect(start.disabled).toBe(true);
    start.dispatch('click');
    expect(started).toHaveLength(0);
    teams[1]!.value = '2';
    teams[1]!.dispatch('change');
    expect(start.disabled).toBe(false);

    const state = setup.snapshot();
    const preview = previewKeyOf(state)!;
    expect(parent.find('rw-mapprev-name')[0]!.textContent).toBe(MAPS[preview.kind].name);
    expect(parent.find('rw-mapprev-facts')[0]!.textContent).toContain(`seed ${preview.seed}`);
    start.dispatch('click');
    expect(started).toEqual([{ options: buildOptions(state), state }]);
    expect(started[0]!.options.seed).toBe(preview.seed);
    expect(started[0]!.options.rules!.map).toBe(preview.kind);
    // The setup edits its own copy, preserving the incoming lobby until Start or Back.
    expect(s.seed).toBe(55);
    expect(s.players.map(p => p.team)).toEqual([0, 0]);
    setup.dispose();
  });
});
