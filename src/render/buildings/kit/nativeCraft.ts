// Courtyard fittings for the expansion districts. All heights are in local metres.
import { FORGE_SPOTS } from '../../forgeWork';
import { lin, type RGB } from '../../world/palette';
import { flame, flutter } from './life';
import type { Mesher } from './Mesher';
import { PAD_Y } from './parts';
import type { Style } from './style';

export const cedar = lin(0x804729), bark = lin(0x533521), rope = lin(0xe1b879);
export const amber = lin(0xf5bb42), ivory = lin(0xffedbc), dark = lin(0x341d16);
export const leaf = lin(0x558536), jade = lin(0x169891), clay = lin(0xc75434);
export const slate = lin(0x625852);

export function standard(m: Mesher, x: number, z: number, top: number, width = 1.4, dir: 1 | -1 = 1, base = PAD_Y): void {
  m.set(cedar).cyl(x,z,base,top,.092,.06,6);
  m.set(rope).cyl(x,z,base,base+.4,.16,.13,7);
  m.set(amber).cyl(x,z,top-.14,top+.21,.145,.04,6);
  flutter(m,x,top-.22,z,width,width*.64,dir);
}

export function fire(m: Mesher, x: number, y: number, z: number, h: number): void {
  m.set(slate).cyl(x,z,y,y+h*.69,h*.46,h*.3,8);
  m.set(bark).cyl(x,z,y+h*.68,y+h,h*.32,h*.54,8);
  m.set(clay).cyl(x,z,y+h*.94,y+h*1.05,h*.56,h*.56,8);
  flame(m,x,y+h*1.03,z,h);
}

export function basket(m: Mesher, x: number, y: number, z: number, r: number, contents: RGB): void {
  m.set(cedar).cyl(x,z,y,y+1.13*r,.74*r,r,8);
  m.set(rope).cyl(x,z,y+.9*r,y+1.13*r,1.03*r,1.03*r,8,false);
  m.set(contents).cyl(x,z,y+r,y+1.38*r,.96*r,.65*r,7);
  for (const side of [-1,1]) m.set(contents).cyl(x+side*.35*r,z-.13*r,y+r*1.32,y+r*1.58,.32*r,.2*r,5);
}

export function rail(m: Mesher, x: number, z: number, width: number, posts: number, y = PAD_Y): void {
  for (let i=0; i<posts; i++) m.set(cedar).block(x+width*(i/(posts-1)-.5),y,z,.17,1.28,.17);
  for (const h of [.42,.99]) m.set(bark).block(x,y+h,z+.09,width+.22,.16,.13);
}

/** A lean-to with a striped awning, hanging valance, produce and trestle counter. */
export function stall(m: Mesher, x: number, z: number, w: number, color: RGB, goods: RGB): void {
  m.push().move(x,PAD_Y,z);
  for (const a of [-1,1]) {
    const px=a*(w/2-.17);
    m.set(bark).block(px,0,-.69,.14,2.58,.14);
    m.block(px,0,.69,.14,2.04,.14);
    m.block(px*.81,0,.22,.21,.79,.84);
    m.set(rope).block(px,1.72,.69,.18,.17,.18);
  }
  m.set(cedar).block(0,.77,.2,w-.31,.16,1.08);
  for (let i=0; i<5; i++) {
    const a=w*(i/5-.5), b=a+w/5;
    m.set(i%2 ? ivory : color);
    m.slab([a,2.69,-.96],[b,2.69,-.96],[b,2,1],[a,2,1],.07,[0,1,0]);
    m.panel([a,2,.97],[b,2,.97],[b,1.73,1],[a,1.73,1],[0,0,1]);
  }
  for (let j=-1; j<=1; j++) basket(m,j*w*.24,.93,.24,Math.min(.31,w*.105),j===0 ? amber : goods);
  m.pop();
}

/** Preserve the anvil, hearth and trough locations used by the animated artisans. */
export function workyard(m: Mesher, s: Style): void {
  const {anvil:[ax,ay,az],hearth:[hx,hy,hz],quench:[qx,qy,qz]}=FORGE_SPOTS[s.nation];
  m.set(cedar).cyl(ax,az,PAD_Y,ay-.18,.36,.31,8);
  m.set(s.metal).block(ax,ay-.2,az,.73,.2,.5);
  m.set(slate).frustum(hx,hz,PAD_Y,hy-.07,1.45,1.3,1.21,1.1);
  m.set(clay).block(hx,hy-.09,hz,.98,.06,.78);
  flame(m,hx,hy-.04,hz,.88);
  m.vent(hx,hy+.92,hz);
  m.set(bark).cyl(qx,qz,PAD_Y,qy,.38,.51,9);
  m.set(jade).cyl(qx,qz,qy,qy+.03,.41,.41,9);
  for (const h of [.19,.41]) m.set(rope).cyl(qx,qz,h,h+.065,.41+h*.26,.43+h*.26,9,false);
  for (let i=0;i<3;i++) m.set(s.stone).frustum(2.65+i*.5,2.1-i*.68,.08,.64+i*.17,.93,1,.66,.74);
}

/** A woven, ringed roundel on the front of a training hall. */
export function disc(m: Mesher, x: number, y: number, z: number, r: number, color: RGB): void {
  const ring = (d: number, size: number, tint: RGB) =>
    m.set(tint).rod([x,y,z+d-.1],[x,y,z+d],r*size,12);
  ring(.1,1,amber);
  ring(.16,.83,color);
  ring(.22,.56,ivory);
  ring(.28,.32,cedar);
}
