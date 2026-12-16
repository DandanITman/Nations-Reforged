// Rare resources HUD (docs/TECH.md section 31): the site card's texts (who shares a site, how many, what one
// more merchant would earn) and its Send a merchant reason, the minimap marks, the idle merchant card and its
// once-a-minute limit, and the merchant's train button note.

import { describe, expect, it, vi } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { MERCHANTS_PER_RARE, RARE_RADIUS, RARE_WEALTH, RARES } from '../../src/data/rares';
import { getUnitType } from '../../src/data/units';
import { RARE_UNSEEN, rareAtWork, rareSite, rareWorker, rareWorkersAt, seenWorkerOwner, workRareCommand } from '../../src/input/rarePick';
import { civilTypeId, setupSkirmishPlayer } from '../../src/sim/economy';
import { spawnFor } from '../../src/sim/economy/players';
import { civOf, econOf, PHASE_WALK, PHASE_WORK } from '../../src/sim/economy/state';
import type { RareSite } from '../../src/sim/map/types';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { unitRoleText } from '../../src/ui/unitRoleText';
import { noteAlert, noteMuted } from '../../src/ui/noteCore';
import { collectRareMarks, rareMarkPad, RARE_MARK_PICK_PX, type RareMark } from '../../src/ui/rares/minimapRares';
import {
  idleMerchantChance,
  RARE_CHECK_PERIOD,
  RARE_NOTICE_PERIOD,
  rareNote,
  rareNoticeText,
  RareWatch,
  RateLimit,
} from '../../src/ui/rares/rareNotice';
import {
  holdsKind,
  RARE_COLORS,
  RARE_RULE,
  rareBonusText,
  rareCrewText,
  rareIcon,
  RARE_ICON,
  SEND_MERCHANT_ICON,
  rareJoinText,
  rareLandText,
  rareName,
  rareRoomText,
  rareWealthText,
  rareWorkerText,
  sendMerchantReason,
} from '../../src/ui/rares/rareText';
import type { NoteSpec } from '../../src/ui/noteCore';
import { trainList } from '../../src/ui/trainList';
import { flatMap, PLAYERS } from '../sim/helpers';

const RARE_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Red', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Gold', nation: 'egypt', color: 0xe0b81f, isHuman: false },
];

/**
 * A 400 m world with three rare sites (`teams` sets lobby teams per player id); vision answers "explored"
 * and "in sight" everywhere until a test says otherwise. Nobody holds land until claim().
 */
function rareWorld(teams?: (number | undefined)[]): World {
  const map = flatMap(400);
  map.rares.push({ id: 0, kind: 'spices', x: 100, z: 100 }, { id: 1, kind: 'gems', x: 140, z: 100 }, { id: 2, kind: 'salt', x: 300, z: 300 });
  const players = RARE_PLAYERS.map((p) => ({ ...p, team: teams?.[p.id] }));
  const w = new World(map, { players, seed: 3 });
  w.territory.owner.fill(-1);
  vi.spyOn(w.vision, 'explored').mockReturnValue(true);
  vi.spyOn(w.vision, 'visible').mockReturnValue(true);
  vi.spyOn(w.vision, 'squadVisible').mockReturnValue(true);
  return w;
}

/** Give `player` the territory cells within `r` m of (x, z). */
function claim(w: World, player: number, x: number, z: number, r: number): void {
  const t = w.territory;
  for (let cz = 0; cz < t.rows; cz++) {
    for (let cx = 0; cx < t.cols; cx++) {
      const dx = (cx + 0.5) * t.cell - x;
      const dz = (cz + 0.5) * t.cell - z;
      if (dx * dx + dz * dz <= r * r) t.owner[cz * t.cols + cx] = player;
    }
  }
}

/** A merchant; with a site it holds that job, standing at work there unless `walking`. */
function merchant(w: World, owner: number, x: number, z: number, site = -1, walking = false): Squad {
  const type = owner === 0 ? 'jp_merchant' : owner === 1 ? 'en_merchant' : 'eg_merchant';
  const sq = w.spawnSquad(owner, type, { x, z }, 0);
  if (site >= 0) {
    sq.job = { kind: 'rare', site };
    civOf(econOf(w), sq).phase = walking ? PHASE_WALK : PHASE_WORK;
  }
  sq.moving = walking;
  return sq;
}

const site = (w: World, id: number): RareSite => rareSite(w, id)!;

describe('rare site card texts', () => {
  it('names the kind, its bonus and the wealth', () => {
    expect(rareName('horses')).toBe('Wild Horses');
    expect(rareBonusText('spices')).toBe(RARES.spices.help);
    // Per merchant at work: alone, split among several, halved on enemy land.
    expect(rareWealthText()).toBe(`${RARE_WEALTH} Wealth per minute`);
    expect(rareWealthText(2)).toBe('45 Wealth per minute');
    expect(rareWealthText(4)).toBe('31.5 Wealth per minute');
    expect(rareWealthText(1, true)).toBe('36 Wealth per minute');
    expect(RARE_RULE).toContain(`${MERCHANTS_PER_RARE} merchants per site.`);
    expect(RARE_RULE).toContain('share a site');
    expect(RARE_RULE).toContain('On enemy land a merchant earns half.');
    expect(RARE_RULE).not.toContain('not in enemy land');
    // Every kind has its own colour.
    const colors = Object.values(RARE_COLORS);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('says whose land the site lies in', () => {
    const w = rareWorld([1, undefined, 1]);
    const s = site(w, 0);
    expect(rareLandText(w, s, 0)).toBe("No one's land");
    claim(w, 0, 100, 100, 20);
    expect(rareLandText(w, s, 0)).toBe('Your land');
    expect(rareLandText(w, s, 1)).toBe("Blue's land");
    claim(w, 2, 100, 100, 20);
    expect(rareLandText(w, s, 0)).toBe("Gold's land (ally)");
  });

  it('says who works it as the viewer sees it', () => {
    const w = rareWorld([1, undefined, 1]);
    expect(rareWorkerText(w, RARE_UNSEEN, 0, false)).toBe('Not in sight');
    expect(rareWorkerText(w, -1, 0, false)).toBe('Nobody');
    expect(rareWorkerText(w, 0, 0, false)).toBe('Your merchant');
    expect(rareWorkerText(w, 0, 0, true)).toBe('Your merchant (on the way)');
    expect(rareWorkerText(w, 1, 0, false)).toBe('Red');
    expect(rareWorkerText(w, 2, 0, true)).toBe('Gold (ally) (on the way)');
  });

  it('greys Send a merchant only for a full site or no idle merchant', () => {
    const w = rareWorld([1, undefined, 1]);
    const m = merchant(w, 0, 90, 90);
    // Any land, and merchants of anyone already there (own ones too), while there is room.
    for (let seen = 0; seen < MERCHANTS_PER_RARE; seen++) expect(sendMerchantReason(0, seen, m)).toBe('');
    expect(sendMerchantReason(0, MERCHANTS_PER_RARE, m)).toBe('Site full (4 merchants)');
    expect(sendMerchantReason(0, 0, null)).toBe('No idle merchant. Train one at a Market');
    expect(sendMerchantReason(0, MERCHANTS_PER_RARE, null)).toBe('Site full (4 merchants)');
    expect(sendMerchantReason(-1, 0, m)).not.toBe('');
  });

  it('says who shares a site, how many and what one more would earn', () => {
    const w = rareWorld([1, undefined, 1]);
    expect(rareCrewText(w, [], 0, false, false)).toBe('Nobody');
    expect(rareCrewText(w, [], 0, false, true)).toBe('Not in sight');
    expect(rareCrewText(w, [0], 0, true, false)).toBe('Your merchant (on the way)');
    expect(rareCrewText(w, [1], 0, false, false)).toBe('Red');
    expect(rareCrewText(w, [1, 0], 0, false, false)).toBe('You and Red');
    expect(rareCrewText(w, [1, 0, 2, 0], 0, false, false)).toBe('You (2), Red and Gold (ally)');
    expect(rareRoomText(0)).toBe('0 of 4');
    expect(rareRoomText(3)).toBe('3 of 4');
    expect(rareRoomText(4)).toBe('Full (4 of 4)');
    expect(rareJoinText(0, false)).toBe('72 Wealth per minute for its merchant (within the wealth cap).');
    expect(rareJoinText(1, false)).toBe('One more merchant: 45 Wealth per minute for it, 2 share the site.');
    expect(rareJoinText(3, true)).toBe('One more merchant: 15.8 Wealth per minute for it (half: enemy land), 4 share the site.');
    expect(rareJoinText(4, false)).toBe('Full: 4 merchants share it.');
  });

  it('lists every merchant on a shared site, those at work first', () => {
    const w = rareWorld();
    const walking = merchant(w, 1, 90, 90, 0, true);
    const own = merchant(w, 0, 95, 100, 0);
    merchant(w, 2, 135, 100, 1);
    const crew = rareWorkersAt(w, 0, []);
    expect(crew).toEqual([own, walking]);
    expect(rareWorkersAt(w, 2, crew)).toEqual([]);
  });

});

/** Step the sim `seconds` (20 ticks a second). */
function run(w: World, seconds: number): void {
  for (let t = 0; t < seconds * 20; t++) w.step();
}

/** Step until `done` holds (at most `seconds`); true when it did. */
function runUntil(w: World, done: () => boolean, seconds: number): boolean {
  for (let t = 0; t < seconds * 20; t++) {
    if (done()) return true;
    w.step();
  }
  return done();
}

describe('rare site UI against the sim', () => {
  it('follows a merchant the UI order sends: on its way, at work, the bonus on, no idle card', () => {
    // Player 0's capital stands at (120, 360) on a 480 m map: the spices lie in its first land.
    const map = flatMap(480);
    map.rares.push({ id: 0, kind: 'spices', x: 80, z: 380 }, { id: 1, kind: 'wine', x: 240, z: 240 });
    const w = new World(map, { players: PLAYERS, seed: 1 });
    setupSkirmishPlayer(w, 0);
    setupSkirmishPlayer(w, 1);
    const home = w.squads.find((sq) => sq.owner === 0 && sq.type.role === 'citizen')!.anchor;
    const m = spawnFor(w, 0, civilTypeId('japan', 'merchant'), home.x + 2, home.z + 2, 0);
    run(w, 1);
    const s = site(w, 0);
    expect(rareLandText(w, s, 0)).toBe('Your land');
    expect(rareLandText(w, site(w, 1), 0)).toBe("No one's land");
    // An idle merchant and a free site in the land: the idle merchant card offers it.
    const chance = idleMerchantChance(w, 0);
    expect(chance?.site.id).toBe(0);
    expect(chance?.merchants).toBe(1);
    expect(sendMerchantReason(0, rareWorkersAt(w, 0, []).length, m)).toBe('');

    w.issue(workRareCommand(0, [m.id], 0));
    run(w, 0.1);
    expect(rareWorker(w, 0)).toBe(m);
    expect(rareAtWork(w, m)).toBe(false);
    expect(seenWorkerOwner(w, s, m, 0)).toBe(0);
    expect(rareWorkerText(w, 0, 0, !rareAtWork(w, m))).toBe('Your merchant (on the way)');
    expect(holdsKind(w, 0, 'spices')).toBe(false);

    expect(runUntil(w, () => rareAtWork(w, m), 90)).toBe(true);
    expect(rareWorkerText(w, 0, 0, !rareAtWork(w, m))).toBe('Your merchant');
    // Its own merchant there does not grey the button; no idle merchant does.
    expect(sendMerchantReason(0, rareWorkersAt(w, 0, []).length, null)).toBe('No idle merchant. Train one at a Market');
    // The sim works the bonuses out once a second.
    run(w, 1.1);
    expect(holdsKind(w, 0, 'spices')).toBe(true);
    expect(holdsKind(w, 0, 'wine')).toBe(false);
    expect(holdsKind(w, 1, 'spices')).toBe(false);
    expect(holdsKind(w, -1, 'spices')).toBe(false);
    // Nothing left to offer: the merchant works the only free site in the land.
    expect(idleMerchantChance(w, 0)).toBeNull();
    // A second merchant: the site its own merchant works is not offered to it.
    spawnFor(w, 0, civilTypeId('japan', 'merchant'), home.x + 4, home.z + 2, 0);
    run(w, 0.1);
    expect(idleMerchantChance(w, 0)).toBeNull();
  });
});

describe('painted rare icons (icon round)', () => {
  it('gives each kind its own painted icon and keeps RARE_ICON as the fallback', () => {
    for (const kind of Object.keys(RARES) as (keyof typeof RARES)[]) {
      expect(rareIcon(kind)).toContain('rw-picon');
      expect(rareIcon(kind)).toContain(`${kind}.webp`);
    }
    expect(RARE_ICON).toContain('<svg');
    expect(SEND_MERCHANT_ICON).toContain('sendMerchant.webp');
  });
});

describe('rare minimap marks', () => {
  it('marks explored sites, rings seen workers and flags the selected site', () => {
    const w = rareWorld();
    vi.mocked(w.vision.explored).mockImplementation((_p: number, x: number) => x < 200);
    const own = merchant(w, 0, 95, 100, 0);
    const enemy = merchant(w, 1, 135, 100, 1);
    const out: RareMark[] = [];
    const workers: number[] = [];
    let n = collectRareMarks(w, 0, out, workers, 1);
    expect(n).toBe(2);
    expect(out.slice(0, n).map((m) => [m.site, m.kind, m.worker, m.selected])).toEqual([
      [0, 'spices', 0, false],
      [1, 'gems', 1, true],
    ]);
    // The enemy merchant out of sight: no ring; the pool is reused.
    vi.mocked(w.vision.visible).mockReturnValue(false);
    vi.mocked(w.vision.squadVisible).mockImplementation((_p: number, sq: Squad) => sq.owner === 0);
    const first = out[0];
    n = collectRareMarks(w, 0, out, workers);
    expect(out[0]).toBe(first);
    expect(out.slice(0, n).map((m) => m.worker)).toEqual([0, -1]);
    void own;
    void enemy;
    // Everything for a negative viewer.
    expect(collectRareMarks(w, -1, out, workers)).toBe(3);
  });

  it('grows the right click pad with the minimap scale', () => {
    expect(rareMarkPad(0.1)).toBe(0);
    expect(rareMarkPad(4)).toBeCloseTo(RARE_MARK_PICK_PX * 4 - RARE_RADIUS);
  });
});

describe('idle merchant card', () => {
  it('lets a thing happen at most once per period', () => {
    const r = new RateLimit(60);
    expect(r.ready(0)).toBe(true);
    expect(r.take(0)).toBe(true);
    expect(r.take(1)).toBe(false);
    expect(r.ready(59.9)).toBe(false);
    expect(r.take(60)).toBe(true);
    expect(r.take(100)).toBe(false);
    r.reset();
    expect(r.take(100)).toBe(true);
  });

  it('needs an idle merchant and a free explored site in the land', () => {
    const w = rareWorld();
    expect(idleMerchantChance(w, 0)).toBeNull();
    const m = merchant(w, 0, 150, 150);
    // No land yet.
    expect(idleMerchantChance(w, 0)).toBeNull();
    claim(w, 0, 100, 100, 60);
    const c = idleMerchantChance(w, 0)!;
    expect(c.merchants).toBe(1);
    expect(c.free).toBe(2);
    // Nearest the merchant: the gems at (140, 100).
    expect(c.site.id).toBe(1);
    // A site another player's merchant works still has room (shared), but a free one goes first; a busy
    // merchant is not idle.
    const other = merchant(w, 1, 135, 100, 1);
    expect(idleMerchantChance(w, 0)).toMatchObject({ free: 1, shared: 1 });
    expect(idleMerchantChance(w, 0)!.site.id).toBe(0);
    // Only the shared one left: it is offered.
    const own = merchant(w, 0, 95, 100, 0);
    expect(idleMerchantChance(w, 0)).toMatchObject({ free: 0, shared: 1 });
    expect(idleMerchantChance(w, 0)!.site.id).toBe(1);
    // Full: not offered.
    for (let i = 0; i < MERCHANTS_PER_RARE - 1; i++) merchant(w, 1, 136, 100 + i, 1);
    expect(idleMerchantChance(w, 0)).toBeNull();
    for (const sq of w.squads) if (sq.owner === 1 && sq !== other) sq.destroyed = true;
    own.destroyed = true;
    m.job = { kind: 'rare', site: 0 };
    expect(idleMerchantChance(w, 0)).toBeNull();
    m.job = null;
    m.moving = true;
    expect(idleMerchantChance(w, 0)).toBeNull();
    m.moving = false;
    // An unexplored site is not offered.
    vi.mocked(w.vision.explored).mockReturnValue(false);
    expect(idleMerchantChance(w, 0)).toBeNull();
    expect(idleMerchantChance(w, -1)).toBeNull();
  });

  it('reads well for one or many', () => {
    const s: RareSite = { id: 4, kind: 'silk', x: 1, z: 2 };
    expect(rareNoticeText({ site: s, merchants: 1, free: 1 })).toBe('Idle merchant: free Silk in your land');
    expect(rareNoticeText({ site: s, merchants: 2, free: 3 })).toBe('2 idle merchants: 3 free rare resources in your land');
    expect(rareNoticeText({ site: s, merchants: 1, free: 0, shared: 1 })).toBe('Idle merchant: Silk with room in your land');
    expect(rareNoticeText({ site: s, merchants: 2, free: 1, shared: 2 })).toBe('2 idle merchants: 3 rare resources with room in your land');
    const spec = rareNote({ site: s, merchants: 1, free: 1 });
    expect(spec.kind).toBe('rare');
    expect([spec.x, spec.z, spec.id]).toEqual([1, 2, 4]);
    // It belongs to the idle units alert: its priority and its mute.
    expect(noteAlert(spec)).toBe('idle');
    expect(noteMuted(spec, ['idle'])).toBe(true);
    expect(noteMuted(spec, ['attack'])).toBe(false);
  });

  it('raises at most one card a minute of game time', () => {
    const w = rareWorld();
    claim(w, 0, 100, 100, 60);
    merchant(w, 0, 150, 150);
    const add = vi.fn<(spec: NoteSpec) => void>();
    const watch = new RareWatch(w, 0, add);
    expect(watch.refresh()).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![0].text).toBe('Idle merchant: 2 free rare resources in your land');
    // Polled at 10 Hz for most of a minute: no second card.
    for (let t = 0; t < RARE_NOTICE_PERIOD - RARE_CHECK_PERIOD; t += 0.1) {
      w.time = t;
      watch.refresh();
    }
    expect(add).toHaveBeenCalledTimes(1);
    w.time = RARE_NOTICE_PERIOD + RARE_CHECK_PERIOD;
    expect(watch.refresh()).toBe(true);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('stays quiet without a chance, and once the match is over', () => {
    const w = rareWorld();
    const add = vi.fn();
    const watch = new RareWatch(w, 0, add);
    expect(watch.refresh()).toBe(false);
    claim(w, 0, 100, 100, 60);
    merchant(w, 0, 150, 150);
    // Not looked at again before RARE_CHECK_PERIOD.
    expect(watch.refresh()).toBe(false);
    w.time = RARE_CHECK_PERIOD;
    w.outcome = { winner: 1, time: w.time };
    expect(watch.refresh()).toBe(false);
    w.outcome = null;
    w.time = 2 * RARE_CHECK_PERIOD;
    expect(watch.refresh()).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe('merchant train button', () => {
  it('shows the data cost (no wealth) and says what merchants do', () => {
    const w = rareWorld();
    const entries = trainList(w.player(0), 'japan', BUILDINGS.market);
    const m = entries.find((e) => e.type.role === 'merchant');
    expect(m).toBeDefined();
    expect(m!.type.cost).toEqual(getUnitType('jp_merchant').cost);
    expect(m!.type.cost.wealth ?? 0).toBe(0);
    expect(unitRoleText(m!.type)).toContain('rare resource');
    expect(unitRoleText(getUnitType('jp_citizen'))).toContain('Gathers resources');
  });
});
