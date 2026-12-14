// England's Hollow Square (play-test round 10b, docs/IDEAS_round10.md section 2 England item 6): the tech
// unlocks the toggle; the squad halts and forms a hollow square in HOLLOW_SQUARE.formTime with its men
// on four faces looking outward; a formed square meets a charge at any face braced and fires from every
// face; a move order breaks it; the AI forms it against cavalry; and a recorded command run replays.

import { describe, expect, it } from 'vitest';
import { HOLLOW_SQUARE } from '../../src/data/abilities';
import type { PlayerInfo } from '../../src/data/players';
import { worldHash } from '../../src/save/hash';
import { slotOf } from '../../src/sim/abilities';
import { squareBrace, squareLive, squareOn } from '../../src/sim/abilities/hooks';
import type { Squad } from '../../src/sim/types';
import { motionOf, squareSlot } from '../../src/sim/units/motion';
import { outerRow, SQUARE_FACE_ANGLE, squareFaceOf } from '../../src/sim/units/square';
import { World, type CommandRecord } from '../../src/sim/World';
import { aliveOf, ofKind, run } from './combatHelpers';
import { flatMap } from './helpers';

/** England (player 0) against Japan (player 1); `ai` makes England the AI (auto-cast on). */
function world(seed: number, ai = false, tech = true): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'A', nation: 'england', color: 0xd63a2f, isHuman: !ai },
    { id: 1, name: 'B', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  ];
  const w = new World(flatMap(240), { players, seed });
  if (tech) w.player(0).techs.push('hollow_square');
  return w;
}

const square = (w: World, sq: Squad, mode: 'use' | 'on' | 'off' | 'auto' | 'manual' = 'on'): void =>
  w.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability: 'hollowSquare', mode });

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Mean position of the squad's living men. */
function centre(sq: Squad): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    x += so.pos.x;
    z += so.pos.z;
    n++;
  }
  return { x: x / n, z: z / n };
}

describe('Hollow Square on', () => {
  it('halts the squad and forms in about 5 s with the men on four faces looking outward', () => {
    const w = world(1);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    w.issue({ kind: 'move', squadIds: [sq.id], target: { x: 120, z: 170 }, facing: null, frontage: null });
    run(w, 1);
    square(w, sq);
    run(w, 0.5);
    expect(squareOn(sq)).toBe(true);
    expect(squareLive(sq)).toBe(false);
    expect(sq.order.kind).toBe('hold');
    const z0 = sq.anchor.z;
    run(w, HOLLOW_SQUARE.formTime - 1);
    expect(squareLive(sq)).toBe(false);
    run(w, 0.6);
    expect(squareLive(sq)).toBe(true);
    run(w, 1.5);
    expect(Math.abs(sq.anchor.z - z0)).toBeLessThan(0.5);
    expect(motionOf(sq).layoutSquare).toBe(true);

    // Each face has its men, on its own side of the centre, looking outward; the middle is empty.
    const c = centre(sq);
    const perFace = [0, 0, 0, 0];
    let outer = 0;
    for (const so of sq.soldiers) {
      if (!so.alive) continue;
      const code = squareSlot(sq, so.slot);
      expect(code).toBeGreaterThanOrEqual(0);
      const k = squareFaceOf(code);
      perFace[k]!++;
      if (outerRow(code)) outer++;
      const out = sq.facing + SQUARE_FACE_ANGLE[k]!;
      const along = (so.pos.x - c.x) * Math.sin(out) + (so.pos.z - c.z) * Math.cos(out);
      expect(along).toBeGreaterThan(0.8);
      expect(Math.abs(wrap(so.facing - out))).toBeLessThan(0.3);
      expect(Math.hypot(so.pos.x - c.x, so.pos.z - c.z)).toBeGreaterThan(1.2);
    }
    expect(perFace).toEqual([3, 3, 3, 3]);
    expect(outer).toBe(8);
  });

  /** Knights charge the back of a gun squad (with the square formed, or plain): the impact and the losses 12 s after it. */
  const charge = (seed: number, formed: boolean) => {
    const w = world(seed, false, formed);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    if (formed) square(w, guns);
    run(w, HOLLOW_SQUARE.formTime + 1);
    const knights = w.spawnSquad(1, 'en_knight', { x: 120, z: 60 }, 0);
    w.issue({ kind: 'attack', squadIds: [knights.id], target: guns.id });
    const log = run(w, 40, (l) => l.some((x) => x.e.kind === 'chargeImpact'));
    const impact = ofKind(log, 'chargeImpact')[0];
    run(w, 12, undefined, log);
    const trampled = ofKind(log, 'death').filter((d) => d.squad === guns.id && d.cause === 'charge').length;
    return { impact, gunsLost: guns.soldiers.length - aliveOf(w, guns.id), knightsLost: knights.soldiers.length - aliveOf(w, knights.id), trampled };
  };

  it('meets a charge into its back face braced: no man trampled, far fewer gunners lost, a better exchange', () => {
    const sum = { square: { guns: 0, knights: 0, trampled: 0 }, plain: { guns: 0, knights: 0, trampled: 0 } };
    for (let seed = 1; seed <= 8; seed++) {
      for (const formed of [true, false]) {
        const r = charge(seed, formed);
        expect(r.impact?.braced).toBe(formed);
        const t = formed ? sum.square : sum.plain;
        t.guns += r.gunsLost;
        t.knights += r.knightsLost;
        t.trampled += r.trampled;
      }
    }
    expect(sum.square.trampled).toBe(0);
    expect(sum.plain.trampled).toBeGreaterThan(4);
    // Fully formed ranks meet riders with bayonets on every face.
    expect(sum.square.guns).toBeLessThan(sum.plain.guns * 0.9);
    // Knights lost per gunner killed.
    expect(sum.square.knights / sum.square.guns).toBeGreaterThan((sum.plain.knights / sum.plain.guns) * 1.2);
  });

  it('braces only while formed, against a charger from any side', () => {
    const w = world(7);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    const so = sq.soldiers[0]!;
    expect(squareBrace(sq, so, so.facing, w.time)).toBe(0);
    square(w, sq);
    run(w, HOLLOW_SQUARE.formTime + 2);
    for (const m of sq.soldiers) expect(squareBrace(sq, m, m.facing + 0.5, w.time)).toBe(HOLLOW_SQUARE.brace);
  });

  it('shoots from the back face at foes behind the square, without turning the squad', () => {
    const w = world(8);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    square(w, guns);
    run(w, HOLLOW_SQUARE.formTime + 1);
    const foes = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 90 }, 0);
    w.issue({ kind: 'setStance', squadIds: [foes.id], stance: 'holdFire' });
    const facing = guns.facing;
    const log = run(w, 20);
    const shots = ofKind(log, 'shot').filter((s) => s.squad === guns.id);
    expect(shots.length).toBeGreaterThan(0);
    const faces = new Set(shots.map((s) => squareFaceOf(squareSlot(guns, w.soldier(s.shooter)!.slot))));
    expect(faces.has(2)).toBe(true);
    expect(faces.has(0)).toBe(false);
    expect(guns.facing).toBeCloseTo(facing, 6);
    expect(aliveOf(w, foes.id)).toBeLessThan(foes.soldiers.length);
  });
});

describe('Hollow Square off', () => {
  it('is refused without the tech and changes nothing', () => {
    const w = world(9, false, false);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    square(w, sq, 'use');
    const log = run(w, 2);
    expect(ofKind(log, 'refused').some((r) => r.reason.includes('Hollow Square'))).toBe(true);
    expect(slotOf(sq, 'hollowSquare')?.on ?? false).toBe(false);
    expect(squareOn(sq)).toBe(false);
    expect(motionOf(sq).layoutSquare).toBe(false);
  });

  it('breaks on a move order and takes the block again', () => {
    const w = world(10);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    square(w, sq);
    run(w, HOLLOW_SQUARE.formTime + 1);
    expect(squareLive(sq)).toBe(true);
    w.issue({ kind: 'move', squadIds: [sq.id], target: { x: 120, z: 160 }, facing: null, frontage: null });
    run(w, 1);
    expect(slotOf(sq, 'hollowSquare')!.on).toBe(false);
    expect(squareLive(sq)).toBe(false);
    expect(motionOf(sq).layoutSquare).toBe(false);
    expect(squareSlot(sq, 0)).toBe(-1);
    expect(sq.anchor.z).toBeGreaterThan(121);
  });

  it('switches off on the toggle', () => {
    const w = world(11);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    square(w, sq, 'use');
    run(w, HOLLOW_SQUARE.formTime + 1);
    expect(squareLive(sq)).toBe(true);
    square(w, sq, 'use');
    run(w, 0.5);
    expect(squareOn(sq)).toBe(false);
    expect(motionOf(sq).layoutSquare).toBe(false);
  });
});

describe('Hollow Square auto-cast', () => {
  it('the AI forms it when enemy horse comes near and breaks it when the horse is gone', () => {
    const w = world(12, true);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0);
    expect(slotOf(sq, 'hollowSquare')).toBeNull();
    run(w, 1);
    expect(slotOf(sq, 'hollowSquare')!.auto).toBe(true);
    expect(squareOn(sq)).toBe(false);
    const horse = w.spawnSquad(1, 'en_knight', { x: 120, z: 120 - HOLLOW_SQUARE.autoNear + 10 }, 0);
    w.issue({ kind: 'setStance', squadIds: [horse.id], stance: 'holdFire' });
    run(w, 1);
    expect(squareOn(sq)).toBe(true);
    run(w, HOLLOW_SQUARE.formTime);
    expect(squareLive(sq)).toBe(true);
    // The horse rides off out of range: the square breaks clearTime later.
    w.issue({ kind: 'move', squadIds: [horse.id], target: { x: 225, z: 225 }, facing: null, frontage: null });
    run(w, 30, () => Math.hypot(horse.anchor.x - 120, horse.anchor.z - 120) > HOLLOW_SQUARE.autoClear + 5);
    run(w, HOLLOW_SQUARE.clearTime + 1.5);
    expect(squareOn(sq)).toBe(false);
  });
});

describe('Hollow Square replay', () => {
  it('replays the recorded commands to the same world', () => {
    const setup = (w: World): Squad[] => [
      w.spawnSquad(0, 'en_musketeer', { x: 120, z: 120 }, 0),
      w.spawnSquad(1, 'en_knight', { x: 120, z: 50 }, 0),
      w.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 150 }, Math.PI),
    ];
    const a = world(13);
    const [guns, knights, spears] = setup(a);
    a.recorder = [];
    const script = (t: number): void => {
      if (t === 5) square(a, guns!);
      if (t === 160) a.issue({ kind: 'attack', squadIds: [knights!.id], target: guns!.id });
      if (t === 200) a.issue({ kind: 'attack', squadIds: [spears!.id], target: guns!.id });
      if (t === 500) a.issue({ kind: 'move', squadIds: [guns!.id], target: { x: 100, z: 100 }, facing: null, frontage: null });
    };
    for (let t = 0; t < 700; t++) {
      script(t);
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.some((r) => r.cmd.kind === 'ability')).toBe(true);

    const b = world(13);
    setup(b);
    let i = 0;
    for (let t = 0; t < 700; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
  });
});
