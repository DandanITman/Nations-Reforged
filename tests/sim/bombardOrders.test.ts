import { describe, expect, it } from 'vitest';
import { applyFortCommand } from '../../src/sim/forts';
import { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

describe('Bombards on the advance', () => {
  it('checks for an immediate shot before packing for an attack move', () => {
    const w = flatWorld(16);
    const gun = w.spawnSquad(0, 'en_bombard', { x: 100, z: 30 }, 0);
    w.spawnSquad(1, 'en_billman', { x: 100, z: 88 }, Math.PI).stance = 'holdFire';
    w.issue({ kind: 'attackMove', squadIds: [gun.id], target: { x: 100, z: 200 }, facing: null, frontage: null });
    expect(ofKind(run(w, 3), 'shot').some(e => e.squad === gun.id)).toBe(true);
    expect(gun.anchor).toEqual({ x: 100, z: 30 });
  });

  it.each(['unit', 'wall'])('finds a clear lane to a distant %s behind friendly infantry', target => {
    const w = flatWorld(16);
    w.player(0).age = 4;
    const gun = w.spawnSquad(0, 'en_bombard', { x: 100, z: 30 }, 0);
    const screen = w.spawnSquad(0, 'jp_samurai', { x: 100, z: 101 }, 0);
    screen.stance = 'standGround';
    if (target === 'wall') {
      const wall = addBuilding(w, 'wall', 1, -1, 100, 139);
      w.issue({ kind: 'attackBuilding', squadIds: [gun.id], target: wall.id });
    } else {
      w.spawnSquad(1, 'en_billman', { x: 100, z: 139 }, Math.PI).stance = 'holdFire';
      w.issue({ kind: 'attackMove', squadIds: [gun.id], target: { x: 100, z: 200 }, facing: null, frontage: null });
    }
    const log = run(w, 80, () => gun.gun!.firedAt >= 0);
    expect(ofKind(log, 'shot').some(e => e.squad === gun.id)).toBe(true);
    expect(gun.anchor.z).toBeGreaterThan(30);
    expect(Math.abs(gun.anchor.x - 100)).toBeGreaterThan(2);
    expect(gun.gun!.deployed).toBe(true);
    expect(screen.hurt).toBe(0);
  });

  it.each(['player', 'AI'])('%s conquest breaches a guarded city and follows the infantry in', commander => {
    const players = FORT_PLAYERS.map(p => ({ ...p, isHuman: p.id === 0 && commander === 'player' }));
    const w = new World(flat(600), { seed: 42, players });
    w.vision.revealAll = true;
    addCity(w, 0, 40, 40);
    addCity(w, 1, 560, 560);
    const city = addCity(w, 1, 380, 300, 0, false);
    city.level = 5;
    city.patriotAge = w.player(1).age = 2;
    w.player(0).age = 4;
    rich(w, 1);
    applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
    for (const b of w.buildings) {
      if (b.city !== city.id || !b.fort) continue;
      b.state = 'done';
      b.progress = b.fort.buildTime;
      b.integrity = b.maxIntegrity;
    }
    const escort = ['jp_taisho', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru']
      .map((type, i) => w.spawnSquad(0, type, { x: 230, z: 272 + 14 * i }, Math.PI / 2));
    const guns = [279, 300, 321].map(z => w.spawnSquad(0, 'en_bombard', { x: 208, z }, Math.PI / 2));
    for (const dz of [-12, 0, 12]) {
      w.spawnSquad(1, 'en_billman', { x: city.x - 10, z: city.z + dz }, -Math.PI / 2).stance = 'standGround';
    }
    w.issue({ kind: 'createArmy', player: 0, squadIds: [...escort, ...guns].map(s => s.id) });
    w.step();
    w.issue({ kind: 'armyOrder', player: 0, army: w.armies[0]!.id, order: { kind: 'conquer', city: city.id } });
    let firedAtFort = false;
    let breached = false;
    let targetedDefenders = false;
    let firedOnDefenders = false;
    let seen = 0;
    run(w, 270, log => {
      if (firedAtFort && !breached && city.owner === 1) {
        breached = w.buildings.some(b => b.city === city.id && (b.type === 'wall' || b.type === 'gate') && b.state === 'razed');
      }
      if (breached && guns.some(sq => sq.order.kind === 'attack')) targetedDefenders = true;
      while (seen < log.length) {
        const { e } = log[seen++]!;
        if (e.kind !== 'shot') continue;
        const sq = guns.find(g => g.id === e.squad);
        if (!sq) continue;
        if (sq.order.kind === 'attackBuilding') firedAtFort = true;
        if (breached && sq.order.kind === 'attack') firedOnDefenders = true;
      }
      return city.owner === 0;
    });
    expect(firedAtFort).toBe(true);
    expect(breached).toBe(true);
    expect(targetedDefenders).toBe(true);
    // The AI's infantry may win before the next reload. The player replay
    // keeps the defenders alive long enough to verify the follow-up shot.
    if (commander === 'player') expect(firedOnDefenders).toBe(true);
    expect(guns.every(g => g.gun!.firedAt >= 0 && g.anchor.x > 300)).toBe(true);
    expect(city.owner).toBe(0);
  }, 30000);
});
