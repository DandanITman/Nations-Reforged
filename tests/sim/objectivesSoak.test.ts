// Soak (docs/TECH.md section 26): eight minutes of a skirmish with the neutral side and every objective
// kind on a flat map, both players' economies on their governors, squads marching between the
// objectives, priests after the relics, scouts at the ruins, a raid, a quest and a gold rush. Checks
// every few seconds that the objectives, relics and events stay consistent.

import { describe, expect, it } from 'vitest';
import { RESOURCES } from '../../src/data/resources';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { MapSite } from '../../src/sim/map/types';
import { setupObjectives } from '../../src/sim/objectives';
import { objOf } from '../../src/sim/objectives/state';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const NEUTRAL = 2;
const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
const s = (kind: MapSite['kind'], x: number, z: number, nation = ''): MapSite => ({ kind, x, z, rot: 0, nation });

function check(world: World): void {
  for (const o of world.objectives) {
    expect(o.owner).toBeGreaterThanOrEqual(-1);
    expect(o.owner).toBeLessThan(world.players.length);
    expect(o.capture).toBeGreaterThanOrEqual(0);
    expect(o.capture).toBeLessThanOrEqual(1);
    expect(o.timer).toBeGreaterThanOrEqual(0);
    if (o.city >= 0) expect(world.getCity(o.city)!.owner).toBe(o.owner);
  }
  for (const r of world.relics) {
    expect(Number.isFinite(r.x) && Number.isFinite(r.z)).toBe(true);
    expect(r.carrier >= 0 && r.temple >= 0).toBe(false);
    if (r.carrier >= 0) {
      const sq = world.getSquad(r.carrier)!;
      expect(sq.destroyed).toBe(false);
      expect(r.owner).toBe(sq.owner);
    }
    if (r.temple >= 0) expect(world.getBuilding(r.temple)!.type).toBe('temple');
    if (r.carrier < 0 && r.temple < 0) expect(r.owner).toBe(-1);
  }
  for (const p of world.players) {
    const ps = world.player(p.id);
    for (const r of RESOURCES) expect(Number.isFinite(ps.resources[r]) && ps.resources[r] >= 0).toBe(true);
  }
  for (const sq of world.squads) for (const so of sq.soldiers) expect(Number.isFinite(so.pos.x) && Number.isFinite(so.pos.z)).toBe(true);
}

describe('objectives soak', () => {
  it('eight minutes with every objective kind stay consistent', () => {
    const map = flatMap(720);
    map.sites = [
      s('cityState', 540, 540, 'japan'),
      s('neutralFort', 360, 200),
      s('signalTower', 300, 300),
      s('landmark', 420, 420),
      s('ruins', 250, 420),
      s('ruins', 470, 280),
      s('goldMine', 360, 360),
      s('dam', 300, 560),
      s('mercenaryCamp', 230, 320),
      s('supplyDepot', 420, 220),
      s('sacredGrove', 480, 380),
      s('relicSite', 260, 470),
      s('relicSite', 470, 250),
      s('relicSite', 360, 430),
    ];
    map.deposits.push({ id: 90, kind: 'gold', x: 360, z: 360, radius: 9 });
    const world = new World(map, { players: WITH_NEUTRAL, seed: 21 });
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    setupObjectives(world);
    const st = objOf(world);
    st.nextRaid = 120;
    world.objectives.find((o) => o.kind === 'cityState')!.timer = 60;
    // Squads for both sides, sent toward the objectives now and then.
    const army: number[][] = [[], []];
    for (let i = 0; i < 8; i++) {
      const p = i % 2;
      const start = map.starts[p]!;
      const sq = world.spawnSquad(p, p === 0 ? 'jp_yari_ashigaru' : 'en_briton_spear', { x: start.x + 30 + i * 3, z: start.z - 30 }, 0);
      army[p]!.push(sq.id);
    }
    const priests = [world.spawnSquad(0, 'jp_priest', { x: 250, z: 460 }, 0).id, world.spawnSquad(1, 'en_priest', { x: 460, z: 260 }, 0).id];
    const scouts = [world.spawnSquad(0, 'jp_scout', { x: 240, z: 420 }, 0).id, world.spawnSquad(1, 'en_scout', { x: 470, z: 290 }, 0).id];
    const by = (k: string) => world.objectives.find((o) => o.kind === k)!;
    const targets = [by('signalTower'), by('sacredGrove'), by('landmark'), by('neutralFort'), by('mercenaryCamp'), by('supplyDepot')];
    const log: SimEvent[] = [];
    let seq = world.events.lastSeq;
    for (let sec = 0; sec < 480; sec++) {
      if (sec === 1) {
        world.issue({ kind: 'pickRelic', squadIds: [priests[0]!], relic: world.relics[0]!.id });
        world.issue({ kind: 'pickRelic', squadIds: [priests[1]!], relic: world.relics[1]!.id });
        const ruins = world.objectives.filter((o) => o.kind === 'ruins');
        world.issue({ kind: 'exploreRuin', squadIds: [scouts[0]!], objective: ruins[0]!.id });
        world.issue({ kind: 'exploreRuin', squadIds: [scouts[1]!], objective: ruins[1]!.id });
      }
      if (sec % 160 === 5) {
        // Each side runs its army to a holdable objective and stays a while.
        for (const p of [0, 1]) {
          const o = targets[((sec / 160) | 0) * 2 + p]!;
          world.issue({ kind: 'move', squadIds: army[p]!, target: { x: o.x + (p === 0 ? -6 : 6), z: o.z }, facing: null, frontage: null });
        }
      }
      for (let t = 0; t < 20; t++) world.step();
      seq = world.events.forEachSince(seq, (e) => log.push(e));
      if (sec % 5 === 0) check(world);
    }
    check(world);
    const kinds = new Set(log.map((e) => e.kind));
    expect(kinds.has('relicTaken')).toBe(true);
    expect(kinds.has('ruinExplored')).toBe(true);
    expect(kinds.has('eventAnnounced')).toBe(true);
    expect(kinds.has('eventStarted')).toBe(true);
    expect(kinds.has('objectiveCaptured')).toBe(true);
  }, 60000);
});
