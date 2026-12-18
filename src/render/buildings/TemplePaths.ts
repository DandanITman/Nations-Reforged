import type * as THREE from 'three';
import { rectsOverlap } from '../../sim/cities/geometry';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { lin } from '../world/palette';
import { ModelBatch, NO_CLIP } from './Batch';
import { Mesher } from './kit/Mesher';
import type { BuildingMaterials } from './material';
import type { Townspeople } from './townspeople';

const HALF = 1.85;
const TREAD = .122;
const ochre = lin(0x98502d), stone = lin(0xe1b57b), gold = lin(0xffcf68);
const tile = lin(0xad2a20), ridge = lin(0xd14b27);

/** One bay of the gallery. Carry the temple's red roof, sandstone piers and
 * gilded ridge out to the next building, with a clear aisle under the eaves. */
function paving(): THREE.BufferGeometry {
  const m = new Mesher();
  for (const side of [-1,1]) {
    m.set(stone).block(.62*side,-5,0,1.23,5+TREAD,.997);
    const x=1.39*side;
    m.set(ochre).block(x,-5,0,.31,5.34,.997);
    m.set(stone).block(x,.34,0,.39,.18,.996);
    m.set(ochre).block(x,.52,0,.33,.35,.35);
    m.set(gold).block(x,.87,0,.37,.09,.38);
    m.set(stone).block(x,.96,0,.26,1.32,.26);
    m.set(ochre).frustum(x,0,2.28,2.52,.27,.27,.49,.47);
    m.set(gold).block(x,2.52,0,.43,.11,.43);
    m.set(ochre).block(x,2.63,0,.52,.19,.998);
    m.set(gold).block(side*1.72,2.81,0,.26,.105,.998);
    for (const z of [-.33,0,.33]) {
      m.set(ridge).beam([side*1.83,2.92,z],[side*.18,3.68,z],.072);
    }
  }
  m.set(tile).frustum(0,0,2.9,3.65,HALF*2,.997,.36,.997);
  m.set(ochre).block(0,3.63,0,.41,.13,.998);
  m.set(gold).block(0,3.76,0,.19,.1,.998);
  m.set(ochre).block(0,3.86,0,.28,.11,.19);
  m.set(gold).cyl(0,0,3.97,4.32,.102,.012,6);
  m.push().move(0,TREAD,0).turn(Math.PI/4);
  m.set(ochre).block(0,-.078,0,.276,.096,.276);
  m.set(gold).block(0,.018,0,.137,.022,.137);
  m.pop();
  return m.build().geometry;
}

/** Let the gallery meet the pad. Slide diagonal links back to clear its corners. */
function edge(b: Building, angle: number): number {
  const c=Math.abs(Math.cos(angle-b.rot)), s=Math.abs(Math.sin(angle-b.rot));
  return Math.min((b.d*.5+HALF*s)/c,(b.w*.5+HALF*c)/s)-.09;
}

interface Slab { x: number; z: number; rot: number; length: number }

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
      now: number, color: number, walk: boolean, fromY: number, toY: number): void {
    const dx=annex.x-temple.x, dz=annex.z-temple.z;
    const rot=Math.atan2(dx,dz), c=Math.cos(rot), s=Math.sin(rot);
    const start=edge(temple,rot), length=Math.hypot(dx,dz)-start-edge(annex,rot);
    if (length<.35) return;
    const count=Math.ceil(length/1.8), step=length/count;
    const slope=(toY-fromY)/length;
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
      const nav=w.map.nav;
      if (!nav.terrainSpeed(nav.index(nav.cellX(x),nav.cellZ(z)))) return;
      if (!nav.isWalkable(x,z) && distance>nav.cell && length-distance>nav.cell) return;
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
          walk=false;
          continue outer;
        }
      }
      this.slabs.push(tile);
      this.batch.addTilted(tile.x,fromY+slope*(i+.5)*step,tile.z,c,s,1,1,step,0,slope,1,1,1,NO_CLIP);
    }
    if (!walk || length<2.4 || visitors.visible>=95) return;
    const travel=length-.96;
    for(const side of [-1,1]) {
      const phase=(now*1.04+annex.id*2.37+(side>0?travel:0))%(travel*2);
      const distance=.48+Math.min(phase,2*travel-phase);
      const offset=.31*side;
      const y=fromY+TREAD+distance*slope;
      visitors.add(x0+s*distance+c*offset,y,z0+c*distance-s*offset,
        phase<travel?rot:rot+Math.PI,'khmer',color,annex.id*37+side,
        side<0?'walker':'basket',phase,1);
    }
  }
}
