import { describe, expect, it } from 'vitest';
import { applyFortCommand, fortifyEstimate, fortifyOffers, planFortify, upgradeOffer } from '../../src/sim/forts';
import { PausedProduction } from '../../src/ui/pausedProduction';
import { addCity, flat, makeWorld, rich } from './fortsHelpers';

describe('English city fortification', () => {
  it('is exclusive to England and cheaper than a Tight ring even on a bare Town Hall', () => {
    const w = makeWorld(flat());
    const city = addCity(w, 1, 100, 100);
    const jp = addCity(w, 0, 300, 300);
    rich(w, 0);
    expect(fortifyOffers(w, jp.id).map(o => o.layout)).not.toContain('squareFort');
    applyFortCommand(w, { kind: 'fortify', player: 0, city: jp.id, layout: 'squareFort' });
    expect(jp.fortLayout).toBeNull();
    for (const age of [1, 3, 5]) {
      w.player(1).age = age;
      const plan = planFortify(w, city.id, 'squareFort')!;
      expect(plan.cost).toEqual({ timber: 40, stone: 20 });
      const tight = planFortify(w, city.id, 'tight')!;
      expect(tight.buildTime).toBeGreaterThan(plan.buildTime);
      expect((tight.cost.timber ?? 0) + (tight.cost.stone ?? 0)).toBeGreaterThan(60);
    }
  });

  it('quotes the entire fort, reserves it once while paused and charges exactly that on placement', () => {
    const w = makeWorld(flat());
    const city = addCity(w, 1, 200, 200);
    rich(w, 1, 0);
    const res = w.player(1).resources;
    const cmd = { kind: 'fortify', city: city.id, player: 1, layout: 'squareFort' } as const;
    Object.assign(res, { timber: 40, stone: 19 });
    applyFortCommand(w, cmd);
    expect(city.fortLayout).toBeNull();
    expect(res.timber).toBe(40);
    res.stone++;
    const plan = planFortify(w, city.id, cmd.layout)!;
    expect(fortifyEstimate(w, city.id, cmd.layout)?.cost).toEqual(plan.cost);
    const paused = new PausedProduction(w, 1);
    paused.update([cmd]);
    expect(paused.pendingFort(city.id)).toBe(true);
    expect(paused.queues.player(1).resources).toMatchObject({ timber: 0, stone: 0 });
    expect(res).toMatchObject(plan.cost);
    applyFortCommand(w, cmd);
    paused.clear();
    expect(paused.pendingFort(city.id)).toBe(false);
    expect(res).toMatchObject({ timber: 0, stone: 0 });
    const pieces = w.buildings.filter(b => b.fort?.layout === 'squareFort');
    expect(pieces.length).toBe(plan.pieces.length);
    expect(pieces.reduce((sum, b) => sum + b.fort!.buildTime, 0)).toBeCloseTo(plan.buildTime);
    for (const r of ['timber', 'stone'] as const) {
      expect(pieces.reduce((sum, b) => sum + b.fort!.paid[r]!, 0)).toBeCloseTo(plan.cost[r]!);
    }
    w.player(1).age = 3;
    expect(upgradeOffer(w, city.id)?.cost).toEqual({ timber: 20, stone: 10 });
  });
});
