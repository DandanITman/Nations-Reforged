import { expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { armiesOf } from '../../src/sim/armies/state';
import { applyFortCommand } from '../../src/sim/forts';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';
import { ofKind, run } from './combatHelpers';

it('keeps a cannon on its firing point when a defender appears beside the battery', () => {
  const w = makeWorld(flat(600), 42);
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
    b.integrity = b.maxIntegrity = 50000;
  }
  const squads = ['jp_taisho', 'jp_yari_ashigaru', 'jp_samurai', 'jp_kunikuzushi'].map(
    (type, i) => w.spawnSquad(0, type, { x: 220, z: 279 + i * 14 }, Math.PI / 2),
  );
  const cannon = squads[3]!;
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map(s => s.id) });
  w.step();
  const army = w.armies[0]!;
  w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'siege', city: city.id } });
  run(w, 140, () => armiesOf(w).brains.get(army.id)?.phase === 'breach' && cannon.targetBuilding >= 0 && cannon.gun!.deployed);
  expect(cannon.gun!.deployed).toBe(true);
  expect(cannon.targetBuilding).toBeGreaterThanOrEqual(0);
  const { x, z } = cannon.gun!.pos;
  const guard = w.spawnSquad(1, 'en_billman', { x: x + 3, z: z - 12 }, Math.PI);
  guard.stance = 'standGround';
  let drift = 0;
  let recalled = false;
  const log = run(w, 45, () => {
    drift = Math.max(drift, Math.hypot(cannon.gun!.pos.x - x, cannon.gun!.pos.z - z));
    if (cannon.order.kind === 'move') recalled = true;
    return false;
  });
  expect(recalled).toBe(false);
  expect(drift).toBeLessThan(2);
  expect(ofKind(log, 'shot').some(s => s.squad === cannon.id)).toBe(true);
});

it('uses a deployed cannon’s full game range when ordered to attack a structure', () => {
  const w = makeWorld(flat(), 54);
  addCity(w, 0, 40, 40);
  const city = addCity(w, 1, 260, 200);
  const building = addBuilding(w, 'barracks', 1, city.id, 230, 200);
  const range = RANGED.cannon.range;
  const x = building.x - building.w / 2 - (range - 1);
  const sq = w.spawnSquad(0, 'jp_kunikuzushi', { x, z: building.z }, Math.PI / 2);
  w.issue({ kind: 'attackBuilding', squadIds: [sq.id], target: building.id });
  const log = run(w, 10);
  expect(sq.gun!.pos.x).toBeCloseTo(x);
  expect(ofKind(log, 'shot').some(s => s.squad === sq.id)).toBe(true);
});
