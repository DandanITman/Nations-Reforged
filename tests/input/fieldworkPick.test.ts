// Right click on enemy field works (docs/TECH.md section 30): which squads can fire on works, the pick of
// the enemy work under a ground point (footprint, pad, rotation, nearest, fog, sides, razed works), and the
// order hook that waits for the sim's command.

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import type { PlayerInfo } from '../../src/data/players';
import {
  anyShootsWorks,
  attackFieldworkCommand,
  enemyFieldworkAt,
  FIELDWORK_ORDERS,
  FIELDWORK_PICK_PAD,
  fieldworkSeen,
  shootsWorks,
} from '../../src/input/fieldworkPick';
import type { Fieldwork } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'england', color: 0x2f6fdb, isHuman: true, team: 0 },
  { id: 1, name: 'Red', nation: 'japan', color: 0xd63a2f, isHuman: false, team: 1 },
  { id: 2, name: 'Gold', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 0 },
];

function setup(): World {
  const w = new World(flatMap(200), { players: PLAYERS, seed: 5 });
  w.vision.revealAll = true;
  return w;
}

function work(w: World, kind: FieldworkKind, owner: number, x: number, z: number, rot = 0, state: Fieldwork['state'] = 'done'): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = {
    id: w.newFieldworkId(),
    kind,
    owner,
    x,
    z,
    rot,
    w: def.w,
    d: def.d,
    state,
    progress: state === 'done' ? def.buildTime : 0,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
  };
  w.addFieldwork(f);
  return f;
}

describe('squads that fire on field works', () => {
  it('are siege engines that shoot and field guns, not rams, ladders or soldiers', () => {
    const w = setup();
    const at = { x: 50, z: 50 };
    expect(shootsWorks(w.spawnSquad(0, 'en_trebuchet', at, 0))).toBe(true);
    expect(shootsWorks(w.spawnSquad(0, 'en_saker', at, 0))).toBe(true);
    expect(shootsWorks(w.spawnSquad(0, 'jp_oyumi', at, 0))).toBe(true);
    expect(shootsWorks(w.spawnSquad(0, 'en_ram', at, 0))).toBe(false);
    expect(shootsWorks(w.spawnSquad(0, 'eg_ladder_crew', at, 0))).toBe(false);
    const spears = w.spawnSquad(0, 'jp_yari_ashigaru', at, 0);
    expect(shootsWorks(spears)).toBe(false);
    expect(anyShootsWorks([spears])).toBe(false);
    expect(anyShootsWorks([spears, w.spawnSquad(0, 'en_bombard', at, 0)])).toBe(true);
    expect(anyShootsWorks([])).toBe(false);
  });
});

describe('enemyFieldworkAt', () => {
  it('picks an enemy work by its footprint grown by the pad, along its rotation', () => {
    const w = setup();
    // Stakes: 4 m wide (local x) and 1.2 m deep.
    const f = work(w, 'stakes', 1, 100, 100);
    expect(enemyFieldworkAt(w, 0, 100, 100)).toBe(f);
    expect(enemyFieldworkAt(w, 0, 101.9, 100.5)).toBe(f);
    expect(enemyFieldworkAt(w, 0, 100, 100.6 + FIELDWORK_PICK_PAD - 0.05)).toBe(f);
    expect(enemyFieldworkAt(w, 0, 100, 100.6 + FIELDWORK_PICK_PAD + 0.05)).toBeNull();
    expect(enemyFieldworkAt(w, 0, 102 + FIELDWORK_PICK_PAD + 0.05, 100)).toBeNull();
    // Turned a quarter: the long side now runs along z.
    const g = work(w, 'stakes', 1, 150, 150, Math.PI / 2);
    expect(enemyFieldworkAt(w, 0, 150, 151.9)).toBe(g);
    expect(enemyFieldworkAt(w, 0, 151.9 + FIELDWORK_PICK_PAD, 150)).toBeNull();
    expect(enemyFieldworkAt(w, 0, 150, 151.9, 0)).toBe(g);
  });

  it('takes the nearest of overlapping works, sites too, never razed ones', () => {
    const w = setup();
    // Stakes are 1.2 m deep: a covers z 99.4 to 100.6, b covers 101.6 to 102.8.
    const a = work(w, 'stakes', 1, 100, 100);
    const b = work(w, 'stakes', 1, 100, 102.2, 0, 'site');
    expect(enemyFieldworkAt(w, 0, 100, 100.8)).toBe(a);
    expect(enemyFieldworkAt(w, 0, 100, 101.3)).toBe(b);
    expect(enemyFieldworkAt(w, 0, 100, 101.9)).toBe(b);
    b.state = 'razed';
    expect(enemyFieldworkAt(w, 0, 100, 101.9)).toBe(a);
    a.state = 'razed';
    expect(enemyFieldworkAt(w, 0, 100, 100.8)).toBeNull();
  });

  it('only picks hostile works', () => {
    const w = setup();
    work(w, 'stakes', 0, 60, 60);
    work(w, 'stakes', 2, 120, 60);
    const red = work(w, 'stakes', 1, 60, 120);
    expect(enemyFieldworkAt(w, 0, 60, 60)).toBeNull();
    expect(enemyFieldworkAt(w, 0, 120, 60)).toBeNull();
    expect(enemyFieldworkAt(w, 0, 60, 120)).toBe(red);
    // Red's side sees Blue's and Gold's works as enemy ones.
    expect(enemyFieldworkAt(w, 1, 60, 60)!.owner).toBe(0);
    expect(enemyFieldworkAt(w, 1, 120, 60)!.owner).toBe(2);
  });

  it('only picks works the viewer sees', () => {
    const w = setup();
    const f = work(w, 'palisade', 1, 100, 100);
    w.vision.revealAll = false;
    // Grids are dark before the first tick: nothing of Red's is in sight.
    expect(enemyFieldworkAt(w, 0, 100, 100)).toBeNull();
    w.vision.revealAll = true;
    expect(enemyFieldworkAt(w, 0, 100, 100)).toBe(f);
  });
});

describe('fieldworkSeen', () => {
  it('counts the middle or any footprint corner in sight', () => {
    const f = { x: 100, z: 100, rot: 0, w: 4, d: 1.2 } as Fieldwork;
    const seeing = (test: (x: number, z: number) => boolean): World =>
      ({ vision: { visible: (_p: number, x: number, z: number) => test(x, z) } }) as unknown as World;
    expect(fieldworkSeen(seeing(() => false), 0, f)).toBe(false);
    expect(fieldworkSeen(seeing((x) => x > 101.5), 0, f)).toBe(true);
    expect(fieldworkSeen(seeing((_x, z) => z < 99.5), 0, f)).toBe(true);
    expect(fieldworkSeen(seeing((x) => x > 102.5), 0, f)).toBe(false);
    // Turned a quarter, the far corners lie along z.
    const g = { ...f, rot: Math.PI / 2 };
    expect(fieldworkSeen(seeing((_x, z) => z > 101.5), 0, g)).toBe(true);
    expect(fieldworkSeen(seeing((x) => x > 101.5), 0, g)).toBe(false);
  });
});

describe('the attack order hook', () => {
  it('gives orders exactly when it builds a command for the selected engines', () => {
    const cmd = attackFieldworkCommand([4, 5], 9);
    expect(FIELDWORK_ORDERS).toBe(cmd !== null);
    if (cmd !== null) {
      expect('squadIds' in cmd && cmd.squadIds).toEqual([4, 5]);
    }
  });
});
