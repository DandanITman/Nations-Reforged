// Trade roads on the minimap (docs/TECH.md 33, trade roads): thin light brown lines along the roads
// caravans wear (sim/economy/roads.ts), drawn above the fog and under the buildings. Only the parts the
// viewer has explored show (own roads too, as they lie in explored land anyway); a fresh trail is thinner
// and fainter than a full road, and a removed route's road fades with it. While the first caravan lays a
// road, only the laid part shows. Allocation free.

import { ROAD } from '../data/roads';
import { lineArcs, roadLaidAt, roadShown, roadWear, tradeRoads } from '../sim/economy/roads';
import type { World } from '../sim/World';

/**
 * Draw the road lines `viewer` has explored (a negative viewer: all). `toPx` maps world x or z to minimap
 * pixels; `dpr` is the canvas pixel ratio. Returns the segments drawn (tests).
 */
export function drawRoadLines(ctx: CanvasRenderingContext2D, world: World, viewer: number, toPx: (v: number) => number, dpr: number): number {
  const roads = tradeRoads(world);
  if (roads.length === 0) return 0;
  const vision = world.vision;
  let drawn = 0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ROAD.minimapColor;
  for (let i = 0; i < roads.length; i++) {
    const road = roads[i]!;
    if (!roadShown(road)) continue;
    const wear = roadWear(road);
    ctx.globalAlpha = (0.45 + 0.55 * wear) * Math.min(1, road.fade);
    ctx.lineWidth = ROAD.minimapWidth * (0.6 + 0.4 * wear) * dpr;
    const pts = road.points;
    const arcs = lineArcs(pts);
    let open = false;
    let prevSeen = viewer < 0 || vision.explored(viewer, pts[0]!.x, pts[0]!.z);
    ctx.beginPath();
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k]!;
      const seen = viewer < 0 || vision.explored(viewer, b.x, b.z);
      if (prevSeen && seen && roadLaidAt(road, (arcs[k - 1]! + arcs[k]!) / 2)) {
        if (!open) ctx.moveTo(toPx(a.x), toPx(a.z));
        ctx.lineTo(toPx(b.x), toPx(b.z));
        open = true;
        drawn++;
      } else open = false;
      prevSeen = seen;
    }
    ctx.stroke();
  }
  ctx.restore();
  return drawn;
}
