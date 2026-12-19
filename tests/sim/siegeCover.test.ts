// Play-test round 16 (siege pass 2): mantlets, tower suppression and sapping (combat/siegeCover.ts, torches.ts).

import { describe, expect, it } from 'vitest';
import { applyFortCommand } from '../../src/sim/forts';
import { MANTLET_COVER, TOWER_ENGINE, TOWER_SUPPRESS, hasMantlets, mantletCover, setMantlets, suppressTower, towerSuppression, volleyAt } from '../../src/sim/combat/siegeCover';
import { hitStructure, structureDamage } from '../../src/sim/combat/structureHits';
import { towerCovers } from '../../src/sim/combat/structureFire';
import { run } from './combatHelpers';
import { addCity, flat, makeWorld, rich } from './fortsHelpers';

/** A town of player 1 at (300, 300) in a finished stone ring with gun towers (as scenarioSiege16's stone fort). */
function ring() {
  const w = makeWorld(flat(600), 3);
  addCity(w, 0, 40, 40);
  addCity(w, 1, 560, 560);
  const city = addCity(w, 1, 300, 300, 0, false);
  city.level = 5;
  city.patriotAge = 4;
  w.player(1).age = 4;
  rich(w, 1);
  applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: city.id });
  const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  w.step();
  return { w, city, pieces };
}

describe('siege cover (round 16 pass 2)', () => {
  it('mantlets cover a squad from the side it faces only, and lapse unless renewed', () => {
    const { w } = ring();
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 200, z: 300 }, Math.PI / 2);
    expect(mantletCover(w, sq, 260, 300, 'arrow')).toBe(0);
    setMantlets(w, sq, 300, 300);
    expect(hasMantlets(w, sq)).toBe(true);
    // From the city's side: covered; from behind: not.
    expect(mantletCover(w, sq, 260, 310, 'arrow')).toBe(MANTLET_COVER.arrow);
    expect(mantletCover(w, sq, 260, 310, 'roundshot')).toBe(MANTLET_COVER.roundshot);
    expect(mantletCover(w, sq, 150, 300, 'arrow')).toBe(0);
    expect(MANTLET_COVER.arrow).toBeGreaterThan(MANTLET_COVER.roundshot);
    run(w, 5);
    expect(hasMantlets(w, sq)).toBe(false);
    expect(mantletCover(w, sq, 260, 310, 'arrow')).toBe(0);
  });

  it('arrows and bullets striking a tower suppress it, the suppression fades in about 10 s, walls and other kinds are not suppressed', () => {
    const { w, pieces } = ring();
    const tower = pieces.find((p) => p.type === 'tower')!;
    const wall = pieces.find((p) => p.type === 'wall')!;
    for (let i = 0; i < 10; i++) hitStructure(w, tower, 0, 'arrow', 0, tower.x, 3, tower.z);
    expect(towerSuppression(w, tower)).toBeCloseTo(10 * TOWER_SUPPRESS.arrow!, 5);
    suppressTower(w, tower, 'roundshot');
    expect(towerSuppression(w, tower)).toBeCloseTo(10 * TOWER_SUPPRESS.arrow!, 5);
    for (let i = 0; i < 40; i++) hitStructure(w, tower, 0, 'bullet', 0, tower.x, 3, tower.z);
    expect(towerSuppression(w, tower)).toBe(1);
    hitStructure(w, wall, 0, 'arrow', 0, wall.x, 3, wall.z);
    expect(towerSuppression(w, wall)).toBe(0);
    // Round 16b (siege3): it fades by a share of what is left (TOWER_SUPPRESS_FADE): about half after 8 s, none
    // after a minute (was a flat 0.1 a second: none after 10 s, and one or two squads held a tower at 0).
    run(w, 8);
    expect(towerSuppression(w, tower)).toBeGreaterThan(0.4);
    expect(towerSuppression(w, tower)).toBeLessThan(0.6);
    run(w, 52);
    expect(towerSuppression(w, tower)).toBe(0);
  });

  // Round 16b (siege3): the level follows the weight of fire. Squads the brain tells to volley at a tower 30 m
  // off, for a minute; the mean of the last 30 s. One squad shows, two hold it at half or more, three near full.
  it('one bow squad volleying a tower holds it at about a quarter, two at half or more, three near full; gun squads more', () => {
    const level = (type: string, n: number): number => {
      const { w, city, pieces } = ring();
      const tower = pieces.find((p) => p.type === 'tower')!;
      const dx = tower.x - city.x;
      const dz = tower.z - city.z;
      const l = Math.hypot(dx, dz);
      const squads = [];
      for (let i = 0; i < n; i++) {
        const lat = (i - (n - 1) / 2) * 14;
        const q = w.spawnSquad(0, type, { x: tower.x + (dx / l) * 30 + (dz / l) * lat, z: tower.z + (dz / l) * 30 - (dx / l) * lat }, Math.atan2(-dx, -dz));
        w.issue({ kind: 'setStance', squadIds: [q.id], stance: 'standGround' });
        squads.push(q);
      }
      let sum = 0;
      let cnt = 0;
      for (let t = 0; t < 1200; t++) {
        if (t % 20 === 0) for (const q of squads) if (!q.destroyed) volleyAt(w, q, tower);
        w.step();
        if (t >= 600) {
          sum += towerSuppression(w, tower);
          cnt++;
        }
      }
      return sum / cnt;
    };
    const one = level('jp_yumi_archer', 1);
    const two = level('jp_yumi_archer', 2);
    const three = level('jp_yumi_archer', 3);
    expect(one).toBeGreaterThan(0.1);
    expect(one).toBeLessThan(0.5);
    expect(two).toBeGreaterThan(0.45);
    expect(three).toBeGreaterThan(0.75);
    expect(level('jp_teppo_ashigaru', 2)).toBeGreaterThan(0.5);
  }, 60_000);

  it('engine shots do TOWER_ENGINE times their damage to towers, not to walls', () => {
    const { w, pieces } = ring();
    const tower = pieces.find((p) => p.type === 'tower')!;
    const wall = pieces.find((p) => p.type === 'wall')!;
    expect(structureDamage(w, tower, 100, 'stone', 0)).toBeCloseTo(TOWER_ENGINE * structureDamage(w, wall, 100, 'stone', 0), 5);
    expect(structureDamage(w, tower, 100, 'ram', 0)).toBeCloseTo(structureDamage(w, wall, 100, 'ram', 0), 5);
  });

  it('a tower protects its own approach, without crossfire from across the town', () => {
    const { city, pieces } = ring();
    for (const t of pieces.filter(p => p.type === 'tower')) {
      const dx = t.x - city.x;
      const dz = t.z - city.z;
      expect(towerCovers(t, city, t.x + dx, t.z + dz)).toBe(true);
      expect(towerCovers(t, city, city.x - dx, city.z - dz)).toBe(false);
    }
  });

  it('two squads working under tower fire open a stone breach within a minute', () => {
    const { w, pieces } = ring();
    const wall = pieces.filter((p) => p.type === 'wall').sort((a, b) => b.w - a.w)[0]!;
    const squads = [-4, 4].map(dx => w.spawnSquad(0, 'jp_yari_ashigaru', { x: wall.x + dx, z: wall.z + 12 }, Math.PI));
    w.issue({ kind: 'attackBuilding', squadIds: squads.map(s => s.id), target: wall.id });
    const hp0 = wall.integrity;
    run(w, 10);
    expect(wall.integrity).toBeLessThan(hp0);
    expect(wall.integrity).toBeGreaterThan(0);
    run(w, 50);
    expect(wall.state).toBe('razed');
  });
});
