// Rare resources input (docs/TECH.md section 31): picking an explored rare site, who works a site and who the
// viewer may see working it, the merchants of a selection, the workRare order, and the rare site selection.

import { describe, expect, it, vi } from 'vitest';
import { RARE_RADIUS } from '../../src/data/rares';
import {
  anyMerchant,
  fillRareWorkers,
  isMerchant,
  onlyMerchants,
  RARE_PICK_PAD,
  RARE_UNSEEN,
  rareAt,
  rareAtWork,
  rareExplored,
  rareSite,
  raresOf,
  rareWorker,
  seenWorkerOwner,
  splitMerchants,
  TRADE_CURSOR,
  workRareCommand,
} from '../../src/input/rarePick';
import { Selection } from '../../src/input/Selection';
import type { MapData, RareSite } from '../../src/sim/map/types';
import { civOf, econOf, PHASE_WALK, PHASE_WORK } from '../../src/sim/economy/state';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** A 400 m world with three rare sites; vision answers "explored" and "in sight" everywhere until a test says otherwise. */
function rareWorld(): World {
  const map = flatMap(400);
  map.rares.push({ id: 0, kind: 'spices', x: 100, z: 100 }, { id: 1, kind: 'gems', x: 110, z: 100 }, { id: 2, kind: 'salt', x: 300, z: 300 });
  const w = new World(map, { players: PLAYERS, seed: 3 });
  vi.spyOn(w.vision, 'explored').mockReturnValue(true);
  vi.spyOn(w.vision, 'visible').mockReturnValue(true);
  vi.spyOn(w.vision, 'squadVisible').mockReturnValue(true);
  return w;
}

/** A merchant; with a site it holds that job, standing at work there unless `walking`. */
function merchant(w: World, owner: number, x: number, z: number, site = -1, walking = false): Squad {
  const sq = w.spawnSquad(owner, owner === 0 ? 'jp_merchant' : 'en_merchant', { x, z }, 0);
  if (site >= 0) {
    sq.job = { kind: 'rare', site };
    setWorking(w, sq, !walking);
  }
  sq.moving = walking;
  return sq;
}

/** Put a merchant with a rare job at work (the sim's work phase) or on its way. */
function setWorking(w: World, sq: Squad, on: boolean): void {
  civOf(econOf(w), sq).phase = on ? PHASE_WORK : PHASE_WALK;
}

const site = (w: World, id: number): RareSite => rareSite(w, id)!;

describe('rare site picking', () => {
  it('finds the nearest site within its radius plus the pad', () => {
    const w = rareWorld();
    expect(rareAt(w, 0, 100, 100)?.id).toBe(0);
    expect(rareAt(w, 0, 100, 100 + RARE_RADIUS + RARE_PICK_PAD - 0.1)?.id).toBe(0);
    expect(rareAt(w, 0, 100, 100 + RARE_RADIUS + RARE_PICK_PAD + 0.1)).toBeNull();
    // Between two sites: the nearer one.
    expect(rareAt(w, 0, 106, 100)?.id).toBe(1);
    expect(rareAt(w, 0, 104, 100)?.id).toBe(0);
    // A bigger pad (the minimap's marks) reaches further.
    expect(rareAt(w, 0, 300, 320, 20)?.id).toBe(2);
    expect(rareAt(w, 0, 300, 320)).toBeNull();
  });

  it('skips sites the viewer has not explored (a negative viewer sees all)', () => {
    const w = rareWorld();
    vi.mocked(w.vision.explored).mockImplementation((_p: number, x: number) => x > 200);
    expect(rareAt(w, 0, 100, 100)).toBeNull();
    expect(rareAt(w, 0, 300, 300)?.id).toBe(2);
    expect(rareAt(w, -1, 100, 100)?.id).toBe(0);
    expect(rareExplored(w, 0, site(w, 0))).toBe(false);
    expect(rareExplored(w, -1, site(w, 0))).toBe(true);
  });

  it('reads sites by index and copes with a map without them', () => {
    const w = rareWorld();
    expect(rareSite(w, 1)?.kind).toBe('gems');
    expect(rareSite(w, -1)).toBeUndefined();
    expect(rareSite(w, 9)).toBeUndefined();
    const bare = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    (bare.map as Partial<MapData>).rares = undefined;
    expect(raresOf(bare)).toEqual([]);
    expect(rareAt(bare, -1, 10, 10)).toBeNull();
  });
});

describe('rare site workers', () => {
  it('finds the squad whose job is the site, the one at work before one walking', () => {
    const w = rareWorld();
    expect(rareWorker(w, 0)).toBeNull();
    const walking = merchant(w, 1, 50, 50, 0, true);
    expect(rareWorker(w, 0)).toBe(walking);
    const working = merchant(w, 0, 95, 100, 0);
    expect(rareWorker(w, 0)).toBe(working);
    working.destroyed = true;
    expect(rareWorker(w, 0)).toBe(walking);
  });

  it('fills every site in one pass, reusing the array', () => {
    const w = rareWorld();
    const a = merchant(w, 0, 95, 100, 0, true);
    const b = merchant(w, 0, 96, 100, 0);
    const c = merchant(w, 1, 300, 295, 2);
    merchant(w, 1, 10, 10, 7);
    const out = [5, 5, 5, 5, 5];
    expect(fillRareWorkers(w, out)).toBe(out);
    expect(out).toEqual([b.id, -1, c.id]);
    void a;
    b.job = null;
    fillRareWorkers(w, out);
    expect(out).toEqual([a.id, -1, c.id]);
  });

  it('shows an enemy worker only where the viewer may see it', () => {
    const w = rareWorld();
    const s = site(w, 0);
    expect(seenWorkerOwner(w, s, null, 0)).toBe(-1);
    const own = merchant(w, 0, 95, 100, 0);
    expect(seenWorkerOwner(w, s, own, 0)).toBe(0);
    const enemy = merchant(w, 1, 95, 100, 0);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(1);
    // Out of sight: the viewer cannot tell.
    vi.mocked(w.vision.visible).mockReturnValue(false);
    vi.mocked(w.vision.squadVisible).mockReturnValue(false);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(RARE_UNSEEN);
    expect(seenWorkerOwner(w, s, null, 0)).toBe(RARE_UNSEEN);
    // Its own merchant shows anyway; a negative viewer sees all.
    expect(seenWorkerOwner(w, s, own, 0)).toBe(0);
    expect(seenWorkerOwner(w, s, enemy, -1)).toBe(1);
    // The site in sight: an enemy at work shows, one still walking out of sight does not.
    vi.mocked(w.vision.visible).mockReturnValue(true);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(1);
    enemy.moving = true;
    setWorking(w, enemy, false);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(-1);
    // Standing still far away (waiting for a way there) is not at work: it does not show either.
    enemy.moving = false;
    expect(rareAtWork(w, enemy)).toBe(false);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(-1);
    setWorking(w, enemy, true);
    expect(rareAtWork(w, enemy)).toBe(true);
    expect(seenWorkerOwner(w, s, enemy, 0)).toBe(1);
  });

  it('tells a merchant at work from one still on its way, whatever its moving flag says', () => {
    const w = rareWorld();
    const stuck = merchant(w, 1, 50, 50, 0, true);
    stuck.moving = false;
    expect(rareWorker(w, 0)).toBe(stuck);
    const out: number[] = [];
    expect(fillRareWorkers(w, out)[0]).toBe(stuck.id);
    // One at work wins over the stuck one.
    const working = merchant(w, 0, 95, 100, 0);
    working.moving = true;
    expect(rareWorker(w, 0)).toBe(working);
    expect(fillRareWorkers(w, out)[0]).toBe(working.id);
  });
});

describe('merchant orders', () => {
  it('splits merchants from the rest and builds the order', () => {
    const w = rareWorld();
    const m1 = merchant(w, 0, 10, 10);
    const m2 = merchant(w, 0, 12, 10);
    const cit = w.spawnSquad(0, 'jp_citizen', { x: 14, z: 10 }, 0);
    const ids = [99];
    const rest: Squad[] = [m1];
    splitMerchants([m1, cit, m2], ids, rest);
    expect(ids).toEqual([m1.id, m2.id]);
    expect(rest).toEqual([cit]);
    expect(isMerchant(m1)).toBe(true);
    expect(isMerchant(cit)).toBe(false);
    expect(anyMerchant([cit])).toBe(false);
    expect(anyMerchant([cit, m2])).toBe(true);
    expect(onlyMerchants([m1, m2])).toBe(true);
    expect(onlyMerchants([m1, cit])).toBe(false);
    expect(onlyMerchants([])).toBe(false);
    const cmd = workRareCommand(0, ids, 2);
    expect(cmd).toEqual({ kind: 'workRare', player: 0, squadIds: [m1.id, m2.id], site: 2 });
    // The order keeps its own list.
    ids.length = 0;
    expect(cmd.kind === 'workRare' && cmd.squadIds.length).toBe(2);
  });

  it('has a trade cursor with a pointer fallback', () => {
    expect(TRADE_CURSOR.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(TRADE_CURSOR.endsWith(', pointer')).toBe(true);
    expect(TRADE_CURSOR).not.toContain('<');
  });
});

describe('rare site selection', () => {
  it('is selected alone and cleared by every other pick', () => {
    const s = new Selection();
    const changed = vi.fn();
    s.onChange(changed);
    s.select([1, 2]);
    s.selectRare(3);
    expect(s.rare).toBe(3);
    expect(s.size).toBe(0);
    s.select([4]);
    expect(s.rare).toBe(-1);
    s.selectRare(3);
    s.selectBuilding(5);
    expect(s.rare).toBe(-1);
    expect(s.building).toBe(5);
    s.selectRare(3);
    expect(s.building).toBe(-1);
    s.selectTrap(6);
    expect(s.rare).toBe(-1);
    s.selectRare(3);
    expect(s.trap).toBe(-1);
    s.selectObjective(7);
    expect(s.rare).toBe(-1);
    s.selectRare(3);
    expect(s.objective).toBe(-1);
    s.toggle([8]);
    expect(s.rare).toBe(-1);
    s.selectRare(3);
    s.clear();
    expect(s.rare).toBe(-1);
    expect(changed).toHaveBeenCalledTimes(13);
  });

  it('keeps the site on an additive empty select, emits once per change, and drops a gone site', () => {
    const s = new Selection();
    s.selectRare(2);
    s.select([], true);
    expect(s.rare).toBe(2);
    const changed = vi.fn();
    s.onChange(changed);
    s.selectRare(2);
    expect(changed).not.toHaveBeenCalled();
    s.selectRare(-1);
    s.selectRare(-1);
    expect(changed).toHaveBeenCalledTimes(1);
    s.selectRare(4);
    s.pruneRare((id) => id !== 4);
    expect(s.rare).toBe(-1);
    s.selectRare(1);
    s.pruneRare(() => true);
    expect(s.rare).toBe(1);
  });

  it('leaves objective selection as it was', () => {
    const s = new Selection();
    s.selectObjective(2, 9);
    expect(s.objective).toBe(2);
    expect(s.building).toBe(9);
    expect(s.rare).toBe(-1);
    s.objective = -1;
    expect(s.objective).toBe(-1);
  });
});
