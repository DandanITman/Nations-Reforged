import type { Vec2 } from '../../core/math';

// Extend through the cursor all the way to the map rim. A live reroute
// starts at the last paid tower, so only its forward ray is used.
export function rim(p: Vec2, angle: number, width: number, depth: number): Vec2 {
  const x = Math.cos(angle), z = Math.sin(angle);
  const tx = Math.abs(x)<1e-9 ? Infinity : ((x>0 ? width : 0)-p.x)/x;
  const tz = Math.abs(z)<1e-9 ? Infinity : ((z>0 ? depth : 0)-p.z)/z;
  const t = Math.min(tx,tz);
  const snap = (a:number, max:number) => a < 1e-6 ? 0 : a > max-1e-6 ? max : a;
  return {x:snap(p.x+t*x,width), z:snap(p.z+t*z,depth)};
}

interface Node {
  p: Vec2;
  shift: number;
  cost: number;
  prev?: Node;
}
type Clear = (a: Vec2, b: Vec2, first: boolean, last: boolean) => boolean;
/** Least-cost detour through a corridor of parallel lanes. The longitudinal
 * coordinate only goes forward, so a route can never fold back and cut itself.
 * Subdivide into real tower bays: each candidate uses the same gate footprint
 * and clearance checks as commissioning. Bound the search even on blocked maps. */
export function detour(a: Vec2,b: Vec2,width:number,depth:number,live:boolean,clear:Clear): Vec2[] | null {
  const dx = b.x-a.x, dz = b.z-a.z;
  const span = Math.hypot(dx,dz);
  if (span < 30) return null;
  if (clear(a,b,true,true)) return [a,b];
  const bays = Math.max(1, Math.round(span/56));
  const nx = -dz/span, nz = dx/span;
  const pitch = 14;
  const shifts = [0];
  for (let i=1;i<=13;i++) shifts.push(i*pitch,-i*pitch);
  let last: Node[] = [];
  for (let k=0;k<=bays;k++) {
    const col: Node[] = [];
    const center = k === bays ? b : {x:a.x+dx*k/bays,z:a.z+dz*k/bays};
    for (const shift of shifts) {
      const p = {x:center.x+nx*shift,z:center.z+nz*shift};
      if (k === 0 || k === bays) {
        // Slide endpoints along their original edge. A paid anchor stays put.
        if (!k && live && shift) continue;
        if (center.x === 0 || center.x === width) p.x = center.x;
        else p.z = center.z;
      }
      if (p.x<0 || p.z<0 || p.x>width || p.z>depth) continue;
      if (k===0) {
        col.push({p,shift,cost:Math.abs(shift)});
        continue;
      }
      if (k!==bays && (p.x<9 || p.z<9 || p.x>width-9 || p.z>depth-9)) continue;
      let best: Node | undefined;
      for (const prev of last) {
        const drift = shift-prev.shift;
        if (Math.abs(drift)>56) continue;
        const dist = Math.hypot(p.x-prev.p.x,p.z-prev.p.z);
        if (dist<30 || (p.x-prev.p.x)*dx+(p.z-prev.p.z)*dz < span*24) continue;
        const turn = drift - (prev.shift-(prev.prev?.shift ?? prev.shift));
        const cost = prev.cost + dist + .44*Math.abs(shift) + .6*Math.abs(turn);
        if (best && best.cost <= cost) continue;
        if (!clear(prev.p,p,k===1,k===bays)) continue;
        best = {p,shift,cost,prev};
      }
      if (best) col.push(best);
      // Nothing can beat the first legal straight line through the cursor.
      if (best && k === bays && shift === 0 && best.cost <= span+1e-7) break;
    }
    if (!col.length) return null;
    last = col.sort((l,r) => l.cost-r.cost);
  }
  const path: Vec2[] = [];
  for (let node: Node | undefined = last[0]; node; node = node.prev) path.push(node.p);
  path.reverse();
  // Merge collinear runs only after rechecking their new gate locations.
  const result = [path[0]!];
  for (let i=0;i<path.length-1;) {
    let end = path.length-1;
    while (end>i+1 && !clear(path[i]!,path[end]!,i===0,end===path.length-1)) end--;
    result.push(path[end]!);
    i=end;
  }
  return result;
}
