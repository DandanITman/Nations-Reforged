import type * as THREE from 'three';
import { rectsOverlap } from '../../sim/cities/geometry';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { lin } from '../world/palette';
import { ModelBatch, NO_CLIP } from './Batch';
import { Mesher } from './kit/Mesher';
import type { BuildingMaterials } from './material';

const HALF = 1.85;
/** Height of its paving over the pads it joins (m). */
export const TREAD = .122;
const ochre = lin(0x98502d), stone = lin(0xe1b57b), gold = lin(0xffcf68);
const tile = lin(0xad2a20), ridge = lin(0xd14b27);

/** One bay of the causeway: an open walk between low naga rails, and one carved arch over it with the temple's
 * red roof. The arches stand apart, so the people on the walk are seen from above. */
function paving(): THREE.BufferGeometry {
  const m = new Mesher();
  for (const side of [-1,1]) {
    m.set(stone).block(.62*side,-5,0,1.23,5+TREAD,.997);
    const x=1.42*side;
    m.set(ochre).block(x,-5,0,.36,5.25,.997);
    // The naga's body is the rail, on short posts.
    for (const z of [-.41,.41]) m.set(stone).block(x,.25,z,.2,.3,.1);
    m.set(gold).block(x,.55,0,.21,.15,.998);
    m.set(stone).block(x,.25,0,.44,.26,.34);
    m.set(ochre).block(x,.51,0,.3,1.75,.2);
    m.set(gold).block(x,1.98,0,.4,.11,.27);
    m.set(gold).block(side*1.72,2.42,0,.2,.12,.36);
  }
  m.set(ochre).block(0,2.26,0,3.3,.19,.3);
  m.set(tile).frustum(0,0,2.44,3.06,HALF*2,.34,.36,.2);
  m.set(ridge).block(0,2.62,0,2.5,.09,.37);
  m.set(gold).block(0,3.05,0,.5,.1,.25);
  m.set(gold).cyl(0,0,3.14,3.52,.12,.012,6);
  m.push().move(0,TREAD,0).turn(Math.PI/4);
  m.set(ochre).block(0,-.078,0,.276,.082,.276);
  m.pop();
  return m.build().geometry;
}

/** Let the walk meet the pad. Slide diagonal links back to clear its corners. */
export function edge(b: Building, angle: number): number {
  const c=Math.abs(Math.cos(angle-b.rot)), s=Math.abs(Math.sin(angle-b.rot));
  return Math.min((b.d*.5+HALF*s)/c,(b.w*.5+HALF*c)/s)-.09;
}

interface Vec3 { x: number; y: number; z: number }
interface Slab { x: number; z: number; rot: number; length: number }

/** Decorative only, no new navigation cells. Pilgrims.ts has the people on it. */
export class TemplePaths {
  readonly batch: ModelBatch;
  private readonly slabs: Slab[] = [];
  private readonly cache = new WeakMap<Building, Slab[]>();

  constructor(parent: THREE.Group, materials: BuildingMaterials) {
    this.batch = new ModelBatch(parent,paving(),materials.main,null,'khmer-causeways',32,false);
  }

  begin(): void { this.slabs.length = 0; }
  dispose(): void { this.batch.mesh.geometry.dispose(); }

  /** Whether open ground at (x, z) is under a causeway laid in this pass: nobody walks through its rails. */
  covers(x: number, z: number): boolean {
    for (const o of this.slabs) {
      const dx=x-o.x, dz=z-o.z, s=Math.sin(o.rot), c=Math.cos(o.rot);
      if (Math.abs(dx*c-dz*s)<HALF && Math.abs(dx*s+dz*c)<o.length*.5+.2) return true;
    }
    return false;
  }

  /** The way up to temple `t` from outside, one bay from its paving at `top` to the ground at `foot`. */
  ramp(top: Vec3, foot: Vec3): void {
    const dx=foot.x-top.x, dz=foot.z-top.z, length=Math.hypot(dx,dz);
    const n=Math.max(1,Math.round(length/1.8)), slope=(foot.y-top.y)/length;
    for (let i=0;i<n;i++) {
      const k=(i+.5)/n;
      this.batch.addTilted(top.x+dx*k,top.y-TREAD+(foot.y-top.y)*k,top.z+dz*k,dz/length,dx/length,1,1,length/n,0,slope,1,1,1,NO_CLIP);
    }
  }

  /** Lay the walk from `temple` (or the court between) to `annex`. True when all of it is there to be walked on. */
  add(w: World, temple: Building, annex: Building, viewer: number, fromY: number, toY: number): boolean {
    const dx=annex.x-temple.x, dz=annex.z-temple.z;
    const rot=Math.atan2(dx,dz), c=Math.cos(rot), s=Math.sin(rot);
    const start=edge(temple,rot), length=Math.hypot(dx,dz)-start-edge(annex,rot);
    if (length<.35) return false;
    const count=Math.ceil(length/1.8), step=length/count;
    const slope=(toY-fromY)/length;
    const x0=temple.x+s*start, z0=temple.z+c*start;
    let route=this.cache.get(annex);
    if (!route) this.cache.set(annex,route=[]);
    const previous=this.slabs.length;
    let whole=true;
    for (let i=0;i<count;i++) {
      const distance=(i+.5)*step;
      const x=x0+s*distance, z=z0+c*distance;
      if (viewer>=0 && !w.vision.visible(viewer,x,z)) return false;
      // Keep the walk on land. The nav grid may also block the endpoints
      // because it conservatively includes the edges of the attached pads.
      const nav=w.map.nav;
      if (!nav.terrainSpeed(nav.index(nav.cellX(x),nav.cellZ(z)))) return false;
      if (!nav.isWalkable(x,z) && distance>nav.cell && length-distance>nav.cell) return false;
      const tile=route[i];
      if (!tile || tile.x!==x || tile.z!==z || tile.rot!==rot || tile.length!==step) {
        route[i]={x,z,rot,length:step};
      }
    }
    // Intersections use the earlier paving. Never lay a second coplanar slab.
    outer: for (let i=0;i<count;i++) {
      const tile=route[i]!;
      for (let j=0;j<previous;j++) {
        const other=this.slabs[j]!;
        if (Math.abs(tile.x-other.x)>5 || Math.abs(tile.z-other.z)>5) continue;
        if (rectsOverlap(tile.x,tile.z,HALF,step*.5,rot,other.x,other.z,HALF,other.length*.5,other.rot)) {
          whole=false;
          continue outer;
        }
      }
      this.slabs.push(tile);
      this.batch.addTilted(tile.x,fromY+slope*(i+.5)*step,tile.z,c,s,1,1,step,0,slope,1,1,1,NO_CLIP);
    }
    return whole;
  }
}
