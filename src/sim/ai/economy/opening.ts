// The AI uses its nation's start (data/starts.ts): the Mongols stop their wagon on the best ground in
// reach, the Inca open the Qullqa when the food runs out, the Byzantines pick the free shop at once.
// Through the same orders a player gives. The other gifts work through the AI's own habits.

import { amount, has, sealed } from '../../nations/easternRules';
import { campLayout, openingReach } from '../../nations/migration';
import { standingNear } from '../../economy/trees';
import type { City } from '../../types';
import type { EconCtx } from './ctx';

/** The start is over by then (s): the scans stop. */
const OPENING_END = 600;
/** It gives up this much of a spot's worth for each metre of road (every second on the wagon is lost work). */
const ROAD = 0.02;
/** Open the Qullqa below this much food, or when the town wants its Market. Not in the first minutes (s). */
const HUNGRY = 60;
const STORE_FROM = 210;
const STORE_UNTIL = 260;
/** Free shops in the order of their worth to a young town. */
const SHOP = 'by_baker';

export class Opening {
  /** Every think, even while the player has no hall. */
  run(ctx: EconCtx): void {
    if (ctx.time > OPENING_END) return;
    const { world, player } = ctx;
    const { nation } = world.players[player]!;
    if (nation === 'mongols') {
      for (const c of world.cities) if (c.owner === player && c.migration?.start?.waits) this.pitch(ctx, c);
    } else if (nation === 'inca') {
      if (ctx.time < STORE_FROM || (ctx.time < STORE_UNTIL && ctx.ps.resources.food >= HUNGRY)) return;
      const b = world.buildings.find((q) => q.owner === player && q.state === 'done' && sealed(q));
      if (b !== undefined) ctx.issue({ kind: 'districtProject', player, building: b.id, project: 'distribute' });
    } else if (nation === 'byzantines') {
      const b = world.buildings.find((q) => q.owner === player && amount(q, 'byFirstShop') > 0);
      if (b !== undefined && !has(b, SHOP)) ctx.issue({ kind: 'tradition', player, building: b.id, choice: SHOP });
    }
  }

  /** Stop the Great Tent near wood, stone and metal. */
  private pitch(ctx: EconCtx, city: City): void {
    const { world, player } = ctx;
    const j = city.migration!;
    const start = j.start!;
    const hall = j.lots[0]!.building;
    const worth = (x: number, z: number): number => {
      let v = Math.min(1, standingNear(world, x, z, 45) / 60);
      for (const kind of ['stone', 'metal'] as const) {
        let near = Infinity;
        for (const d of world.map.deposits) if (d.kind === kind) near = Math.min(near, Math.hypot(d.x - x, d.z - z));
        v += Math.max(0, 1 - near / 90);
      }
      return v;
    };
    let best = worth(start.x, start.z);
    let goal: { x: number; z: number } | undefined;
    const reach = openingReach(world, player, start);
    for (const share of [0.35, 0.7]) {
      for (let k = 0; k < 8; k++) {
        const r = reach * share;
        const p = { x: start.x + Math.sin((k * Math.PI) / 4) * r, z: start.z + Math.cos((k * Math.PI) / 4) * r };
        const v = worth(p.x, p.z) - r * ROAD;
        if (v <= best || campLayout(world, city, p, hall) === null) continue;
        best = v;
        goal = p;
      }
    }
    const squadIds = [j.cart];
    if (goal === undefined) ctx.issue({ kind: 'stop', squadIds });
    else ctx.issue({ kind: 'move', squadIds, target: goal, facing: null, frontage: null });
  }
}
