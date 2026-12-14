// Post-match summary and text (docs/TECH.md section 28.4): history to the end, players without the
// neutral side, the result for the human, the chart helpers.

import { describe, expect, it } from 'vitest';
import { NEUTRAL_COLOR, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { setupSkirmish } from '../src/game/skirmish';
import { summarize } from '../src/game/summary';
import { axisMax, METRICS, niceCeil, plotRect, sampleAt } from '../src/menu/charts';
import { gatheredTotal, resultLine, resultTitle } from '../src/menu/PostMatch';
import { defeat } from '../src/sim/capture';
import { HISTORY_PERIOD } from '../src/sim/history';
import { SIM_DT, World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const LOBBY: PlayerInfo[] = PLAYERS.map((p) => ({ ...p }));
const OPTIONS: GameOptions = { seed: 5, debug: false, mode: 'skirmish', players: LOBBY };

function skirmish(): World {
  const players = [...LOBBY, { id: 2, name: 'Neutral', nation: 'england' as const, color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
  const world = new World(flatMap(320), { players, seed: 5 });
  setupSkirmish(world);
  return world;
}

describe('summarize', () => {
  it('copies a match the human left: history to now, no neutral side', () => {
    const world = skirmish();
    for (let i = 0; i < Math.round(15 / SIM_DT); i++) world.step(SIM_DT);
    const s = summarize(world, OPTIONS, 0);
    expect(s.result).toBe('left');
    expect(s.winner).toBe(-1);
    expect(s.players.map((p) => p.info.id)).toEqual([0, 1]);
    expect(s.history[s.history.length - 1]!.time).toBeCloseTo(world.time);
    expect(s.history.map((h) => Math.round(h.time)).slice(0, 2)).toEqual([0, HISTORY_PERIOD]);
    expect(s.mapCells).toBe(world.territory.cols * world.territory.rows);
    expect(s.options).toBe(OPTIONS);
    // A copy: later changes in the world do not reach it.
    world.player(0).stats.kills = 99;
    expect(s.players[0]!.stats.kills).toBe(0);
    expect(resultTitle(s)).toBe('Match left');
    expect(resultLine(s)).toMatch(/not decided/);
  });

  it('reports a victory and a defeat by side', () => {
    const won = skirmish();
    won.step(SIM_DT);
    defeat(won, 1, 0);
    won.step(SIM_DT);
    const s = summarize(won, OPTIONS, 0);
    expect(s.result).toBe('victory');
    expect(s.winner).toBe(0);
    expect(s.players[0]!.won).toBe(true);
    expect(s.players[1]!.defeated).toBe(true);
    expect(s.time).toBeCloseTo(won.outcome!.time);
    expect(s.history[s.history.length - 1]!.time).toBeLessThanOrEqual(s.time + 1e-6);
    expect(resultTitle(s)).toBe('Victory');
    expect(resultLine(s)).toMatch(/^A wins\. Match time 00:00/);

    const lost = skirmish();
    defeat(lost, 0, 1);
    const t = summarize(lost, OPTIONS, 0);
    expect(t.result).toBe('defeat');
    expect(resultTitle(t)).toBe('Defeat');
    expect(gatheredTotal(t.players[0]!)).toBe(0);
  });
});

describe('charts', () => {
  it('rounds axis tops to nice numbers', () => {
    expect(niceCeil(0)).toBe(1);
    expect(niceCeil(1)).toBe(1);
    expect(niceCeil(3)).toBe(5);
    expect(niceCeil(22)).toBe(25);
    expect(niceCeil(180)).toBe(200);
    expect(niceCeil(501)).toBe(1000);
  });

  it('scales each chart to its data and picks the hovered sample', () => {
    const history = [
      { time: 0, players: [{ soldiers: 10, gatherRate: 0, territory: 50, age: 1, cities: 1 }] },
      { time: 10, players: [{ soldiers: 140, gatherRate: 60, territory: 75, age: 2, cities: 1 }] },
      { time: 20, players: [{ soldiers: 90, gatherRate: 80, territory: 100, age: 3, cities: 2 }] },
    ];
    const series = [{ id: 0, name: 'A', color: '#2f6fdb' }];
    const spec = (k: number) => ({ metric: METRICS[k]!, history, series, mapCells: 200, lastAge: 5 });
    expect(axisMax(spec(0))).toBe(200);
    expect(axisMax(spec(1))).toBe(100);
    // Territory is a share of the map: 100 of 200 cells is 50 percent.
    expect(METRICS[2]!.read(history[2]!.players[0]!, 200)).toBe(50);
    expect(axisMax(spec(2))).toBe(50);
    expect(axisMax(spec(3))).toBe(5);
    const r = plotRect(400, 170);
    expect(sampleAt(history, r.x, 400, 170)).toBe(0);
    expect(sampleAt(history, r.x + r.w, 400, 170)).toBe(2);
    expect(sampleAt(history, r.x + r.w * 0.45, 400, 170)).toBe(1);
    expect(sampleAt([], 10, 400, 170)).toBe(-1);
    expect(METRICS[3]!.format(4)).toBe('Gunpowder');
  });
});
