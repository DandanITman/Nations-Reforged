import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { horizonId } from '../../src/data/horizonUnits';
import { fromKits, type NationId } from '../../src/data/nations';
import { unitForAge } from '../../src/data/roster';
import { createArmy } from '../../src/sim/armies';
import { pitchCamp, strikeCamp } from '../../src/sim/camps';
import { setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import { applyLineUpgrade } from '../../src/sim/economy/lines';
import { World } from '../../src/sim/World';
import { trainList } from '../../src/ui/trainList';
import { ofKind, run } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

const GENERAL = fromKits<string>({
  japan: 'jp_taisho', egypt: 'eg_commander', england: 'en_general', rome: 'ro_legate',
}, (id, nation) => horizonId(nation, id));

function camp(nation: NationId) {
  const world = new World(flatMap(240), { players: [{ ...PLAYERS[0]!, nation }, PLAYERS[1]!], seed: 822 });
  setupSkirmishPlayer(world, 0);
  const player = world.player(0);
  player.age = 2;
  player.lineUnit.siege = unitForAge(nation, 'siege', 2)!;
  player.governor = 'off';
  player.resources.food = player.resources.timber = player.resources.metal = 800;
  const general = world.spawnSquad(0, GENERAL[nation], { x: 100, z: 100 }, 0);
  const army = createArmy(world, 0, [general.id])!;
  const record = pitchCamp(world, general);
  const b = record.b;
  const list = () => trainList(player, nation, BUILDINGS.siege_camp).map((e) => e.type);
  const ladder = list()[0]!;
  expect(trainProblem(world, b, ladder.id)).toBe('Not built yet');
  run(world, BUILDINGS.siege_camp.buildTime + 0.1);
  expect(b.state).toBe('done');
  return { world, player, record, b, army, list, ladder };
}

describe('siege camp production', () => {
  for (const nation of Object.keys(GENERAL) as NationId[]) {
    if (nation === 'inca' || nation === 'haudenosaunee') {
      it(nation + ' trains its single siege line at the Barracks and has no camp roster', () => {
        const world = new World(flatMap(240), { players: [{ ...PLAYERS[0]!, nation }, PLAYERS[1]!], seed: 822 });
        setupSkirmishPlayer(world, 0);
        const p = world.player(0);
        p.age = 2;
        p.lineUnit.siege = unitForAge(nation, 'siege', 2)!;
        expect(trainList(p, nation, BUILDINGS.siege_camp)).toEqual([]);
        expect(trainList(p, nation, BUILDINGS.barracks).filter(e => e.type.line === 'siege').map(e=>e.type.id))
          .toEqual([p.lineUnit.siege]);
      });
      continue;
    }
    it(`${nation} offers its own ladder, ram and current siege crew and reinforces the general`, () => {
      const { world, b, army, player, list, ladder } = camp(nation);
      expect(list().map((t) => t.gun).slice(0, 2)).toEqual(['ladder', 'ram']);
      expect(list().filter((t) => t.gun === 'ladder')).toHaveLength(1);
      expect(list().length).toBeLessThanOrEqual(3);
      for (const t of list()) {
        expect(t.nation).toBe(nation);
        expect(trainProblem(world, b, t.id)).toBe('');
      }
      for (const id of [GENERAL[nation], 'en_warwolf', 'jp_yari_ashigaru', 'en_saker', 'eg_manjaniq']) {
        expect(trainProblem(world, b, id)).not.toBe('');
      }
      const timber = player.resources.timber;
      world.issue({ kind: 'train', building: b.id, player: 0, typeId: ladder.id, count: 1 });
      run(world, 0.1);
      expect(player.resources.timber).toBe(timber - ladder.cost.timber!);
      player.age = 3;
      applyLineUpgrade(world, 0, 'siege', unitForAge(nation, 'siege', 3)!);
      expect(list()).toHaveLength(3);
      expect(b.queue[0]!.typeId).toBe(ladder.id);
      const log = run(world, ladder.trainTime + 1);
      const trained = ofKind(log, 'unitTrained');
      expect(trained).toHaveLength(1);
      const sq = world.getSquad(trained[0]!.squad)!;
      expect(sq.type.id).toBe(ladder.id);
      expect(sq.type.gun).toBe('ladder');
      expect(sq.army).toBe(army.id);
      expect(army.squads).toContain(sq.id);
    });
  }

  it('obeys a custom rally and refunds unfinished equipment when the camp packs up', () => {
    const { world, b, record, player, ladder, army } = camp('japan');
    army.reinforce = true;
    world.issue({ kind: 'setRally', player: 0, building: b.id, x: 110, z: 140 });
    world.issue({ kind: 'train', building: b.id, player: 0, typeId: ladder.id, count: 1 });
    const log = run(world, ladder.trainTime + 1);
    const sq = world.getSquad(ofKind(log, 'unitTrained')[0]!.squad)!;
    expect(sq.army).toBe(-1);
    expect(sq.order.kind).toBe('move');
    world.issue({ kind: 'setRally', player: 0, building: b.id, x: b.x, z: b.z });
    run(world, 0.1);
    expect(b.rally).toBeNull();
    const before = { ...player.resources };
    world.issue({ kind: 'train', building: b.id, player: 0, typeId: 'jp_ram', count: 2 });
    run(world, 0.1);
    expect(b.queue).toHaveLength(2);
    strikeCamp(world, record, 'moved');
    expect(b.queue).toHaveLength(0);
    expect(player.resources).toEqual(before);
  });
});
