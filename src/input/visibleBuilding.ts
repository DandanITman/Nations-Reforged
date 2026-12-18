// Use the very same mesh and pose as the current frame. No GPU readback or per-face allocation.
import { Matrix4, Ray, Vector3 } from 'three';
import { shownBuilding } from '../render/buildings/looks';
import { siteClip } from '../render/buildings/placement';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';
import { rayBoxEntry } from './buildingPick';

const m = new Matrix4(), inverse = new Matrix4(), scale = new Vector3();
const ray = new Ray(), a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3();

/** The nearest visible triangle wins. The old footprint pick remains useful for unpainted yards and strategic blocks. */
export function visibleBuilding(world:World, o:Vector3, dir:Vector3, filter:(v:Building)=>boolean):Building | null {
  let nearest = Infinity, best:Building|null = null;
  for (const v of world.buildings) {
    if (v.state === 'razed' || !filter(v)) continue;
    const pose = shownBuilding(world,v.id);
    if (!pose?.model) continue;
    const piece = 'mat' in pose;
    const y = piece ? pose.mat[13]! : pose.y;
    const height = piece ? pose.model!.top * pose.nh / pose.model!.hgt : pose.model.height;
    if (rayBoxEntry(o.x,o.y,o.z,dir.x,dir.y,dir.z,v.x,v.z,v.rot,v.w/2+4,v.d/2+4,y-7,y+height+7)<0) continue;
    if (piece) {
      const model = pose.model!;
      m.fromArray(pose.mat).scale(scale.set(pose.nl/model.len,pose.nh/model.hgt,pose.nd/model.dep));
    } else {
      const co = Math.cos(v.rot), si = Math.sin(v.rot);
      const x = v.w / pose.model.w, z = v.d / pose.model.d;
      m.set(co*x,0,si*z,v.x, pose.gx*x,1,pose.gz*z,y, -si*x,0,co*z,v.z, 0,0,0,1);
    }
    const clip = v.state !== 'site' ? Infinity : piece
      ? .1 + (pose.model!.top - .1)*pose.progress : siteClip(height,pose.progress);
    inverse.copy(m).invert();
    ray.origin.copy(o).applyMatrix4(inverse);
    ray.direction.copy(dir).transformDirection(inverse);
    const geometry = pose.model.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!ray.intersectsBox(geometry.boundingBox!)) continue;
    const pos = geometry.getAttribute('position'), idx = geometry.index;
    const count = idx ? idx.count : pos.count;
    for (let k=0; k<count; k+=3) {
      a.fromBufferAttribute(pos,idx ? idx.getX(k) : k);
      b.fromBufferAttribute(pos,idx ? idx.getX(k+1) : k+1);
      c.fromBufferAttribute(pos,idx ? idx.getX(k+2) : k+2);
      if (!ray.intersectTriangle(a,b,c,false,point) || point.y > clip) continue;
      const d = point.applyMatrix4(m).distanceToSquared(o);
      if (d < nearest) { best = v; nearest = d; }
    }
  }
  return best;
}
