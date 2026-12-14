import { describe, expect, it } from 'vitest';
import { refreshPlayer } from '../../src/sim/economy/players';
import { cityInfo } from '../../src/sim/armies/cityinfo';
import { inSquare } from '../../src/sim/capture/square';
import { campOf } from '../../src/sim/camps';
import { armiesOf } from '../../src/sim/armies/state';
import { applyFortCommand } from '../../src/sim/forts';
import { SIEGE_CAMP } from '../../src/data/camps';
import { addCity, flat, makeWorld, rich } from './fortsHelpers';
import { ofKind, run } from './combatHelpers';

function assault(walled: boolean, funded = true, infantry = false) {
  const w = makeWorld(flat(600), 17);
  w.vision.revealAll = true;
  addCity(w, 0, 40, 40);
  if (infantry) {
    addCity(w, 0, 40, 520);
    refreshPlayer(w, 0);
  }
  addCity(w, 1, 560, 560);
  const city = addCity(w, 1, 360, 300, 0, false);
  w.player(0).age = 4;
  w.player(1).age = 4;
  city.patriotAge = 4;
  city.level = 5;
  rich(w, 1);
  if (funded) rich(w, 0);
  else w.player(0).resources.timber = 0;
  if (walled) {
    applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
    const pieces = w.buildings.filter(b => b.city === city.id && b.fort);
    expect(pieces.length).toBeGreaterThan(3);
    for (const p of pieces) {
      p.state = 'done';
      p.progress = p.fort!.buildTime;
      p.integrity = p.maxIntegrity;
    }
  }
  const types = ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_samurai', 'jp_kunikuzushi'];
  if (infantry) types.splice(-1, 1, 'jp_samurai', 'jp_bushi_archer', 'jp_yari_ashigaru', 'jp_samurai');
  const squads = types.map((type, i) => w.spawnSquad(0, type, { x: 147 + 12 * (i % 2), z: 290 + 12 * Math.floor(i / 2) }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map(s => s.id) });
  w.step();
  const army = w.armies[0]!;
  const general = squads[0]!;
  w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'siege', city: city.id } });
  return { w, city, army, general };
}

describe('forward camp during a player siege', () => {
  for (const walled of [false, true]) {
    it(`pitches once, before the attack, and sends the army on (${walled ? 'fortified' : 'open'})`, () => {
      const { w, army, general, city } = assault(walled);
      const log = run(w, 150, () => campOf(w, general.id)?.b.state === 'done');
      const rec = campOf(w, general.id);
      expect(rec?.siegeCity, army.label).toBe(city.id);
      expect(rec?.b.state).toBe('done');
      expect(ofKind(log, 'structureHit').filter(e => w.getBuilding(e.building)?.owner === 1)).toHaveLength(0);
      expect(armiesOf(w).brains.get(army.id)?.phase).toBe('stage');
      run(w, 45, () => armiesOf(w).brains.get(army.id)?.phase !== 'stage', log);
      expect(armiesOf(w).brains.get(army.id)?.phase).not.toBe('stage');
      expect(ofKind(log, 'skillUsed').filter(e => e.skill === 'siegeCamp')).toHaveLength(1);
      // The general can lead from beyond the old packing distance.
      general.soldiers[0]!.pos.x = rec!.x + SIEGE_CAMP.leash + 2;
      general.anchor.x = general.soldiers[0]!.pos.x;
      w.step();
      expect(campOf(w, general.id)).toBe(rec);
      w.issue({ kind: 'generalSkill', player: 0, squad: general.id, skill: 'siegeCamp' });
      w.step();
      expect(campOf(w, general.id)).toBeUndefined();
    });
  }

  it('a siege with no initial engines can train reinforcements, torch a way in and capture the city', () => {
    const { w, army, general, city } = assault(true, true, true);
    const log = run(w, 150, () => campOf(w, general.id)?.b.state === 'done');
    const camp = campOf(w, general.id)!.b;
    // This tight ring has a gate on the usual approach to the square.
    // A target on the gate made the entire column hold outside indefinitely.
    const point = cityInfo(w, 0, city);
    expect(inSquare(w, city, point.sqX, point.sqZ)).toBe(true);
    w.issue({ kind: 'train', player: 0, building: camp.id, typeId: 'jp_ladder_crew', count: 1 });
    run(w, 360, () => city.owner === 0, log);
    const crew = ofKind(log, 'unitTrained').find(e => e.building === camp.id);
    expect(crew).toBeDefined();
    const torches = ofKind(log, 'structureHit').filter(e => e.cause === 'torch' && w.getBuilding(e.building)?.fort);
    expect(torches.length).toBeGreaterThan(0);
    expect(city.owner, army.label).toBe(0);
  }, 60000);

  it('does not wait for supplies when the army cannot pay for a camp', () => {
    const { w, army, general } = assault(true, false);
    const advanced = () => ['breach', 'assault', 'capture'].includes(armiesOf(w).brains.get(army.id)?.phase ?? '');
    run(w, 140, advanced);
    expect(advanced(), army.label).toBe(true);
    expect(campOf(w, general.id)).toBeUndefined();
  });
});
