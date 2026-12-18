import type * as THREE from 'three';
import { rectsOverlap } from '../../sim/cities/geometry';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { lin } from '../world/palette';
import { ModelBatch, NO_CLIP } from './Batch';
import { Mesher } from './kit/Mesher';
import type { BuildingMaterials } from './material';
import { fieldTilt, type Tilt } from './placement';
import type { Townspeople } from './townspeople';

const HALF = .8;
const TREAD = .067;
const ochre = lin(0xa85d39), stone = lin(0xe1b57b), gold = lin(0xffcf68);

/** A pair of sandstone pavers, with raised ochre edging and inlaid diamonds.
 * Mortar joints leave space for changes of grade between adjacent slabs. */
function paving(): THREE.BufferGeometry {
  const m = new Mesher();
  for (const side of [-1,1]) {
    m.set(stone).block(.323*side,-.23,0,.628,.23+TREAD,.978);
    m.set(ochre).block(.724*side,-.23,0,.15,.35,.978);
    m.set(gold).block(.724*side,.12,0,.141,.024,.21);
  }
  m.push().move(0,TREAD,0).turn(Math.PI/4);
  m.set(ochre).block(0,-.078,0,.276,.096,.276);
  m.set(gold).block(0,.018,0,.137,.022,.137);
  m.pop();
  return m.build().geometry;
}

/** Leave the complete width of the path outside the rotated building pad. */
function edge(b: Building, angle: number): number {
  const c=Math.abs(Math.cos(angle-b.rot)), s=Math.abs(Math.sin(angle-b.rot));
  return Math.min((b.d*.5+HALF*s)/c,(b.w*.5+HALF*c)/s)+.04;
}

interface Slab extends Tilt { x: number; z: number; rot: number; length: number }

/** Decorative only. No new navigation cells or simulated civilians. */
export class TemplePaths {
  readonly batch: ModelBatch;
  private readonly slabs: Slab[] = [];
  private readonly cache = new WeakMap<Building, Slab[]>();

  constructor(parent: THREE.Group, materials: BuildingMaterials) {
    this.batch = new ModelBatch(parent,paving(),materials.main,null,'khmer-causeways',32,false);
  }

  begin(): void { this.slabs.length = 0; }
  dispose(): void { this.batch.mesh.geometry.dispose(); }

  add(w: World, temple: Building, annex: Building, viewer: number, visitors: Townspeople,
      now: number, color: number, walk: boolean): void {
    const dx=annex.x-temple.x, dz=annex.z-temple.z;
    const rot=Math.atan2(dx,dz), c=Math.cos(rot), s=Math.sin(rot);
    const start=edge(temple,rot), length=Math.hypot(dx,dz)-start-edge(annex,rot);
    if (length<.35) return;
    const count=Math.ceil(length/1.15), step=length/count;
    const x0=temple.x+s*start, z0=temple.z+c*start;
    let route=this.cache.get(annex);
    if (!route) this.cache.set(annex,route=[]);
    const previous=this.slabs.length;
    for (let i=0;i<count;i++) {
      const distance=(i+.5)*step;
      const x=x0+s*distance, z=z0+c*distance;
      if (viewer>=0 && !w.vision.visible(viewer,x,z)) return;
      // Keep the walk on land. The nav grid may also block the endpoints
      // because it conservatively includes the edges of the attached pads.
      if (!w.map.nav.speedFactorAt(x,z)) return;
      if (!w.map.nav.isWalkable(x,z) && distance>w.map.nav.cell && length-distance>w.map.nav.cell) return;
      let tile=route[i];
      if (!tile || tile.x!==x || tile.z!==z || tile.rot!==rot || tile.length!==step) {
        tile=route[i]={x,z,rot,length:step,y:0,gx:0,gz:0};
        fieldTilt(w.map,x,z,rot,HALF*2,step,tile);
      }
    }
    // Intersections use the earlier paving. Never lay a second coplanar slab.
    outer: for (let i=0;i<count;i++) {
      const tile=route[i]!;
      for (let j=0;j<previous;j++) {
        const other=this.slabs[j]!;
        if (Math.abs(tile.x-other.x)>2 || Math.abs(tile.z-other.z)>2) continue;
        if (rectsOverlap(tile.x,tile.z,HALF,step*.5,rot,other.x,other.z,HALF,other.length*.5,other.rot)) {
          walk=false;
          continue outer;
        }
      }
      this.slabs.push(tile);
      this.batch.addTilted(tile.x,tile.y,tile.z,c,s,1,1,step,tile.gx,tile.gz,1,1,1,NO_CLIP);
    }
    if (!walk || length<2.4 || visitors.visible>=95) return;
    const travel=length-.96;
    for(const side of [-1,1]) {
      const phase=(now*1.04+annex.id*2.37+(side>0?travel:0))%(travel*2);
      const distance=.48+Math.min(phase,2*travel-phase);
      const tile=route[Math.floor(distance/step)]!, offset=.31*side;
      const y=tile.y+TREAD+offset*tile.gx+(distance%step-step*.5)*tile.gz;
      visitors.add(x0+s*distance+c*offset,y,z0+c*distance-s*offset,
        phase<travel?rot:rot+Math.PI,'khmer',color,annex.id*37+side,
        side<0?'walker':'basket',phase,1);
    }
  }
}
