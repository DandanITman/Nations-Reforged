// Play-test round 16b (guard), the lead's finding: "Conquer City against an unwalled town with a defending
// army still gets the player's army killed piecemeal." The lead's case as it ran in the game: a skirmish on
// Open Plains (map seed 1337, 2 players, age 4), player 0 Japan (human) with an army of a general, 3 samurai,
// 2 pike, 2 teppo, heavy riders and a field gun about 200 m from the AI's capital (only a Town Hall, no walls,
// no towers), player 1 Egypt (AI, Normal) with an army of 3 mamluk foot, 2 pike, 2 gun squads and riders by its
// hall. Player 0 orders Conquer City; the AI answers with Defend City and sallies.
// Per run: the labels over time, how far the army was strung out at first contact and whether it formed a
// line before it, where the general stood, losses of both sides (melee, shooters, riders apart), who did the
// killing, and the outcome (town taken, fell back, wiped).
// CONQFIELD_OUT=<file> writes one line per run, CONQFIELD_SEEDS=1,2,... picks the world seeds (the map seed
// stays 1337), CONQFIELD_TRACE=1 adds the label changes with the men of both sides.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { senseOf } from '../../src/sim/armies/caution';
import { armiesOf } from '../../src/sim/armies/state';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';

const OUT = process.env.CONQFIELD_OUT;
const TRACE = process.env.CONQFIELD_TRACE === '1';
const TRACE2 = process.env.CONQFIELD_TRACE === '2';
const TRACE3 = process.env.CONQFIELD_TRACE === '3';
const T0 = Number(process.env.CONQFIELD_T0 ?? 0);
const T1 = Number(process.env.CONQFIELD_T1 ?? 1e9);
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};
const SEEDS = (process.env.CONQFIELD_SEEDS ?? '1337,2,3').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));

const OWN = ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_nagae_pike', 'jp_nagae_pike', 'jp_teppo_ashigaru', 'jp_teppo_ashigaru', 'jp_akazonae', 'jp_kunikuzushi'];
/** The same army with four more squads: clearly the stronger side. */
const BIG = [...OWN, 'jp_samurai', 'jp_samurai', 'jp_nagae_pike', 'jp_teppo_ashigaru'];
const FOE = ['eg_mamluk_foot', 'eg_mamluk_foot', 'eg_mamluk_foot', 'eg_azab_pike', 'eg_azab_pike', 'eg_tufekci', 'eg_tufekci', 'eg_burji_mamluk'];

const alive = (q: Squad): number => (q.destroyed ? 0 : q.soldiers.filter((s) => s.alive).length);
const men = (list: readonly Squad[]): number => list.reduce((n, q) => n + alive(q), 0);
const isGeneral = (q: Squad): boolean => q.type.special === 'general';
const isEngine = (q: Squad): boolean => q.type.gun !== null;
const isRider = (q: Squad): boolean => q.type.mount === 'horse' && !isGeneral(q);
const isShooter = (q: Squad): boolean => q.type.ranged !== null && !isEngine(q);
const isFoot = (q: Squad): boolean => !isGeneral(q) && !isEngine(q) && !isRider(q) && !isShooter(q);

export interface FieldRun {
  seed: number;
  /** 'taken', 'fellBack', 'wiped' (no fighting squad left), or 'open' (the cap came). */
  outcome: string;
  time: number;
  /** Share of the army's men lost, and of its hand-to-hand foot and riders. */
  lost: number;
  meleeLost: number;
  /** Hand-to-hand squads (foot and riders) dead of those it had. */
  meleeDead: number;
  meleeSquads: number;
  generalDead: boolean;
  gunDead: boolean;
  /** Share of the defenders' men lost. */
  foeLost: number;
  /** At the first melee: the farthest fighting squad from the army's centre (m), the general's place along the way to the enemy relative to the foot's centre (m, over 0: ahead of it), and whether a line label showed before it. */
  spread: number;
  generalAhead: number;
  lined: boolean;
  gathered: boolean;
  /** Own men lost when the break-off came (NaN: none), and the labels seen in order. */
  lostAtBreak: number;
  labels: string[];
  /** The Town Hall's distance from the army's centre when the line first formed (NaN: never). */
  formedAt: number;
}

/** Squads of `types` in rows of 4, 14 m apart, round (x, z), facing `f`. */
function block(w: World, player: number, types: readonly string[], x: number, z: number, f: number): Squad[] {
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  return types.map((t, i) => {
    const across = ((i % 4) - 1.5) * 14;
    const back = Math.floor(i / 4) * 14;
    return w.spawnSquad(player, t, { x: x + rx * across - fx * back, z: z + rz * across - fz * back }, f);
  });
}

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies.filter((a) => a.owner === player).pop()!;
}

/** The lead's case on world seed `seed`. `cap` seconds at most. */
export function conquerFieldRun(seed: number, cap = 600, types: readonly string[] = OWN, tag = ''): FieldRun {
  const players: PlayerInfo[] = [
    { id: 0, name: 'Human', nation: 'japan', color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'AI', nation: 'egypt', color: 0xd63a2f, isHuman: false, difficulty: 'normal' },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const rules = { ...DEFAULT_RULES, map: 'openPlains' as const, size: 'normal' as const, startAge: 4, events: false };
  const side = MAP_SIDE.normal;
  const map = generateMap(1337, { width: side, depth: side, kind: 'openPlains', players: 2 });
  const w = new World(map, { players, seed, rules });
  setupSkirmish(w);
  setupObjectives(w);
  const city = w.getCity(w.player(1).capital)!;
  const hall = w.getBuilding(city.townHall)!;
  const home = w.getBuilding(w.getCity(w.player(0).capital)!.townHall)!;
  // The army 255 m from the enemy hall on the way from home (the lead: about (330, 330) for a hall at (512, 128)), the defenders 45 m from their hall toward it.
  const l = Math.hypot(home.x - hall.x, home.z - hall.z);
  const ux = (home.x - hall.x) / l;
  const uz = (home.z - hall.z) / l;
  const f = Math.atan2(-ux, -uz);
  const own = block(w, 0, types, hall.x + ux * 270, hall.z + uz * 270, f);
  const foes = block(w, 1, FOE, hall.x + ux * 45, hall.z + uz * 45, f + Math.PI);
  const army = makeArmy(w, 0, own);
  const foeArmy = makeArmy(w, 1, foes);
  w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'conquer', city: city.id } });
  const own0 = men(own);
  const foe0 = men(foes);
  const melee = own.filter((q) => isFoot(q) || isRider(q));
  const melee0 = men(melee);
  const general = own.find(isGeneral)!;
  const gun = own.find(isEngine)!;
  const labels: string[] = [];
  const r: FieldRun = {
    seed,
    outcome: 'open',
    time: cap,
    lost: 0,
    meleeLost: 0,
    meleeDead: 0,
    meleeSquads: melee.length,
    generalDead: false,
    gunDead: false,
    foeLost: 0,
    spread: Number.NaN,
    generalAhead: Number.NaN,
    lined: false,
    gathered: false,
    lostAtBreak: Number.NaN,
    labels,
    formedAt: Number.NaN,
  };
  let contact = false;
  let fellAt = -1;
  let seq = w.events.lastSeq;
  const shots = new Map<number, number>();
  const causes = new Map<string, number>();
  const ownIds = new Set(own.map((q) => q.id));
  const foeIds = new Set(foes.map((q) => q.id));
  for (let t = 0; t < cap * 20; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind === 'shot' && ownIds.has(e.squad)) shots.set(e.squad, (shots.get(e.squad) ?? 0) + 1);
      else if (e.kind === 'death' && (ownIds.has(e.squad) || foeIds.has(e.squad))) {
        const k = `${ownIds.has(e.squad) ? 'own' : 'foe'} ${e.cause}`;
        causes.set(k, (causes.get(k) ?? 0) + 1);
      }
    });
    const label = army.label;
    const short = label.replace(/\d+( s|%)/, 'n$1');
    if (labels[labels.length - 1] !== short) {
      labels.push(short);
      if (TRACE) say(`    ${(t / 20).toFixed(0)} s [${label}] foe [${foeArmy.label}] own ${own.map(alive).join(',')} foe ${foes.map(alive).join(',')}`);
    }
    if (TRACE3 && t % 60 === 0 && own.some((q) => q.engaged)) {
      const br = armiesOf(w).brains.get(army.id);
      say(`    ${(t / 20).toFixed(0)} ratio ${br !== undefined ? senseOf(br)?.ratio.toFixed(2) : '?'} own ${men(own)} foe ${men(foes)}`);
    }
    if (TRACE2 && t % 100 === 0 && t / 20 >= T0 && t / 20 <= T1) {
      const d = (q: Squad): string => `${q.type.id.slice(3, 9)}:${alive(q)}${q.engaged ? 'E' : ''}:${q.order.kind === 'attack' ? `a${foes.findIndex((f2) => f2.id === (q.order as { target: number }).target)}` : q.order.kind[0]}@${Math.hypot(q.anchor.x - hall.x, q.anchor.z - hall.z).toFixed(0)}/${((Math.atan2(q.anchor.x - hall.x, q.anchor.z - hall.z) * 180) / Math.PI).toFixed(0)}`;
      say(`    ${(t / 20).toFixed(0)} [${label}] own ${own.filter((q) => alive(q) > 0).map(d).join(' ')} | foe ${foes.filter((q) => alive(q) > 0).map(d).join(' ')}`);
    }
    if (!contact) {
      if (/line/i.test(label)) {
        if (!r.lined) {
          const live = own.filter((q) => alive(q) > 0 && !isGeneral(q));
          r.formedAt = Math.hypot(live.reduce((n, q) => n + q.anchor.x, 0) / live.length - hall.x, live.reduce((n, q) => n + q.anchor.z, 0) / live.length - hall.z);
        }
        r.lined = true;
      }
      if (/Gathering/.test(label)) r.gathered = true;
      if (own.some((q) => q.engaged)) {
        contact = true;
        const fight = own.filter((q) => alive(q) > 0 && !isGeneral(q));
        const cx = fight.reduce((n, q) => n + q.anchor.x, 0) / fight.length;
        const cz = fight.reduce((n, q) => n + q.anchor.z, 0) / fight.length;
        r.spread = Math.max(...fight.map((q) => Math.hypot(q.anchor.x - cx, q.anchor.z - cz)));
        const foot = own.filter((q) => alive(q) > 0 && isFoot(q));
        const live = foes.filter((q) => alive(q) > 0);
        if (foot.length > 0 && live.length > 0) {
          const fx = foot.reduce((n, q) => n + q.anchor.x, 0) / foot.length;
          const fz = foot.reduce((n, q) => n + q.anchor.z, 0) / foot.length;
          const ex = live.reduce((n, q) => n + q.anchor.x, 0) / live.length;
          const ez = live.reduce((n, q) => n + q.anchor.z, 0) / live.length;
          const d = Math.max(1e-6, Math.hypot(ex - fx, ez - fz));
          r.generalAhead = ((general.anchor.x - fx) * (ex - fx) + (general.anchor.z - fz) * (ez - fz)) / d;
        }
        if (TRACE) say(`    ${(t / 20).toFixed(0)} s first melee: spread ${r.spread.toFixed(0)} m, general ${r.generalAhead.toFixed(0)} m ahead of the foot, own at ${own.map((q) => `${q.anchor.x.toFixed(0)},${q.anchor.z.toFixed(0)}`).join(' ')}`);
      }
    }
    if (fellAt < 0 && /^(Falling|Fell) back/.test(label)) {
      fellAt = t;
      r.lostAtBreak = 1 - men(own) / own0;
    }
    const done = city.owner === 0 ? 'taken' : melee.every((q) => alive(q) === 0) && own.filter(isShooter).every((q) => alive(q) === 0) ? 'wiped' : fellAt >= 0 && t - fellAt > 60 * 20 ? 'fellBack' : '';
    if (done !== '') {
      r.outcome = done;
      r.time = t / 20;
      break;
    }
  }
  r.lost = 1 - men(own) / own0;
  r.meleeLost = 1 - men(melee) / melee0;
  r.meleeDead = melee.filter((q) => alive(q) === 0).length;
  r.generalDead = alive(general) === 0;
  r.gunDead = alive(gun) === 0;
  r.foeLost = 1 - men(foes) / foe0;
  const pc = (x: number): string => (x === x ? `${Math.round(x * 100)}%` : 'n/a');
  say(
    `${tag}seed ${seed}: ${r.outcome} at ${r.time.toFixed(0)} s, lost ${pc(r.lost)} (melee ${pc(r.meleeLost)}, ${r.meleeDead} of ${r.meleeSquads} melee squads dead), general ${r.generalDead ? 'dead' : 'alive'}, gun ${r.gunDead ? 'dead' : 'alive'}, ` +
      `enemy lost ${pc(r.foeLost)}, at first melee spread ${r.spread.toFixed(0)} m, general ${r.generalAhead.toFixed(0)} m ahead of the foot, line before contact ${r.lined ? `yes (${r.formedAt.toFixed(0)} m from the hall)` : 'no'}, gathered ${r.gathered ? 'yes' : 'no'}, ` +
      `lost at the break-off ${pc(r.lostAtBreak)}, own ${own.map(alive).join(',')}, foe ${foes.map(alive).join(',')}, shots ${own.filter((q) => isShooter(q) || isEngine(q)).map((q) => `${q.type.id.slice(3, 8)} ${shots.get(q.id) ?? 0}`).join(', ')}, deaths ${[...causes].map(([k, n]) => `${k} ${n}`).join(', ')} | ${labels.join(' > ')}`,
  );
  return r;
}

describe('round 16b (guard): Conquer City against an unwalled town with a defending army', () => {
  it('a clearly stronger army goes in together and takes the town', () => {
    const runs = SEEDS.map((seed) => conquerFieldRun(seed, 600, BIG, 'big '));
    for (const r of runs) {
      expect(r.lined).toBe(true);
      expect(r.generalDead).toBe(false);
      expect(r.meleeDead).toBeLessThan(r.meleeSquads);
    }
    expect(runs.filter((r) => r.outcome === 'taken').length).toBeGreaterThanOrEqual(Math.ceil(runs.length * 0.6));
  }, 600_000);

  it('the army forms out of reach, then fights to capture or defeat without recalling the line', () => {
    // Every run first (so a measuring run writes all its lines), then the checks.
    const runs = SEEDS.map((seed) => conquerFieldRun(seed));
    for (const r of runs) {
      // Form up together with the general behind the foot. A committed attack
      // can cost every fighting squad, but it must end in a decision.
      expect(r.lined).toBe(true);
      expect(r.formedAt).toBeGreaterThan(90);
      expect(r.spread).toBeLessThan(60);
      expect(r.generalAhead).toBeLessThan(-10);
      expect(['taken', 'wiped']).toContain(r.outcome);
      expect(r.generalDead).toBe(false);
      expect(r.labels.some((l) => l.startsWith('Standing to') || l.startsWith('A fair fight'))).toBe(false);
      expect(r.labels.some((l) => /Falling back|Fell back|Waiting for/.test(l))).toBe(false);
      expect(r.foeLost).toBeGreaterThan(0.5);
    }
  }, 600_000);
});
