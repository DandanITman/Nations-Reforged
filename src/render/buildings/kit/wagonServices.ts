import { lin, type RGB } from '../../world/palette';
import type { ServiceLook } from '../serviceLooks';
import { Mesher } from './Mesher';
import { flame } from './life';
import { amber, bark, basket, cedar, clay, dark, disc, fire, ivory, jade, leaf, rope, slate, standard, workyard } from './nativeCraft';
import { pad, PAD_Y as G } from './parts';
import { weaponRack } from './props';
import { ger, herdAnimal } from './steppe';
import type { Style } from './style';

const blue = lin(0x2161a8), scarlet = lin(0xc13227), steel = lin(0x738e9f);
const sides = [-1,1] as const;

function chassis(m: Mesher): void {
  m.body(-2.31,-1.52,2.31,1.52,3.42);
  m.set(bark).block(0,.86,0,4.56,.36,3.02,true);
  m.set(cedar).block(0,1.22,0,4.72,.21,3.18,true);
  for (const side of sides) {
    m.set(amber).block(0,1.02,side*1.51,4.63,.105,.081);
    m.set(cedar).rod([2.13,.98,.62*side],[4.09,.23,.57*side],.117,6);
    const x = 1.48*side;
    m.set(dark).rod([x,.84,-1.99],[x,.84,1.99],.13,7);
    for (const end of sides) {
      const z=1.68*end;
      for(let i=0;i<12;i++) {
        const t=i*Math.PI/6, u=t+Math.PI/6;
        const a=[x+Math.sin(t)*.744,.84+Math.cos(t)*.744,z] as const;
        const b=[x+Math.sin(u)*.744,.84+Math.cos(u)*.744,z] as const;
        m.set(bark).beam(a,b,.17);
        m.set(rope).beam([x,.84,z],a,.09);
      }
      m.set(amber).rod([x,.84,z-.17],[x,.84,z+.17],.204,9);
    }
  }
  m.set(rope).rod([4.08,.23,-.76],[4.08,.23,.76],.131,7);
}

function canopy(m: Mesher, tint: RGB): void {
  for (const side of sides) for (const end of sides)
    m.set(cedar).cyl(side*2.02,end*1.29,0,2.37,.11,.093,7);
  for(let i=-4;i<=4;i++) {
    const x=i*.54;
    for(const side of sides) {
      const z=side*1.83;
      m.set(i%2?ivory:tint).slab([x-.27,2.31,z],[x+.27,2.31,z],[x+.27,3.22,0],[x-.27,3.22,0],.11,[0,1,0]);
      m.block(x,2.01,z,.52,.32,.106);
      m.set(amber).cyl(x,z,1.84,2.04,.08,.049,6);
    }
  }
  m.set(bark).rod([-2.62,3.23,0],[2.62,3.23,0],.106,8);
}

function armor(m: Mesher): void {
  m.set(bark).cyl(0,0,0,2.56,.26,.21,8);
  for (let i=0;i<4;i++) {
    const y=.22+.44*i, w=1.26+Math.abs(i-1.5)*.37;
    m.set(i===1?scarlet:steel).frustum(0,0,y,y+.45,w+.08,.92,w,.88);
    m.set(amber).block(0,y,.49,w+.12,.101,.104);
    for(const side of sides) m.set(ivory).block(side*.5,y+.2,.46,.09,.09,.09);
  }
  for(const side of sides) {
    m.set(steel).dome(side*.87,0,1.57,.46,.42,8,3);
    m.set(amber).cyl(side*.87,0,1.49,1.59,.49,.47,8);
    disc(m,side*1.62,.73,.91,.61,blue);
  }
  m.set(dark).cyl(0,0,1.99,2.53,.456,.48,10);
  m.set(amber).cyl(0,0,2.42,2.54,.61,.59,10);
  m.set(steel).dome(0,0,2.51,.59,.67,10,4);
  m.set(scarlet).rod([0,3.12,0],[.25,3.6,0],.19,7);
  m.rod([.24,3.58,0],[.66,3.32,0],.19,7);
}

export function wagonModel(a: ServiceLook, s: Style, w: number, d: number): Mesher | undefined {
  const kind = a.service;
  if (!kind) return;
  const m = new Mesher();
  pad(m,w,d,lin(0xc0a168));
  m.push().move(-.22,0,kind==='mo_smith'?-2.05:-1.47);
  chassis(m);
  m.move(0,1.43,0);
  if (kind==='mo_smith') {
    m.set(slate).frustum(0,0,0,1.64,3.86,2.47,3.19,2.11);
    m.set(dark).block(0,.13,1.2,1.96,1.21,.23);
    m.set(clay).frustum(0,0,1.64,2.46,3.32,2.23,1.47,1.31);
    m.set(slate).cyl(0,0,2.41,4.14,.86,.59,9);
    for (const y of [2.46,3.81]) m.set(amber).cyl(0,0,y,y+.22,y<3?.9:.72,y<3?.86:.7,9);
    flame(m,0,.17,1.38,1.26);
    flame(m,0,4.14,0,1.04);
    m.vent(0,4.67,0);
  } else if (kind==='mo_merchant') {
    canopy(m,scarlet);
    for (let i=-2;i<=2;i++) {
      m.set(i%2?jade:scarlet).rod([i*.71,.39,-1.24],[i*.71,.39,.59],.362,10);
      basket(m,i*.79,0,.98,.39,i%2?leaf:amber);
      basket(m,i*.79,.72,.06,.39,i%2?amber:clay);
    }
  } else if (kind==='mo_scholar') {
    canopy(m,blue);
    m.set(cedar).block(0,0,-.36,3.69,1.92,.81);
    for (let i=-3;i<=3;i++) for (let j=0;j<3;j++) {
      const x=i*.49,y=.32+j*.58;
      m.set((i+j)%2?ivory:rope).rod([x,y,0],[x,y,.21],.224,9);
      m.set(bark).rod([x,y,.21],[x,y,.28],.087,7);
    }
    m.set(bark).block(0,0,1.02,3.64,.68,.81);
    m.set(ivory).block(0,.68,1.02,2.23,.05,.78);
    for (const side of sides) m.rod([side*1.13,.84,.45],[side*1.13,.84,1.59],.19,8);
    for(let i=-3;i<=3;i++) m.set(dark).block(i*.24,.73,1.02,.084,.03,i%2?.49:.28);
  } else if(kind==='mo_armorer') armor(m);
  else ger(m,0,0,1.63,true);
  m.pop();

  if(kind==='mo_smith') workyard(m,s);
  if(kind==='mo_armorer') {
    weaponRack(m,s,-2.43,2.66,2.97,-.32);
    for (let j=0;j<3;j++) disc(m,1.03+j*1.12,.72,2.06+j*.25,.66,j%2?clay:blue);
  }
  if (kind==='mo_merchant' || kind==='mo_scholar') {
    const market=kind==='mo_merchant';
    if (market) herdAnimal(m,-2.73,2.25,.96,true);
    m.set(market?scarlet:blue).block(.51,G,2.28,2.72,.068,3.51);
    for(const side of sides) m.set(amber).block(.51+side*1.14,G+.068,2.28,.084,.034,3.42);
    for(let j=0;j<3;j++) {
      m.set(market?(j%2?jade:scarlet):ivory).rod([2.67,.43,1.18+j*.85],[3.78,.43,1.18+j*.85],.39,9);
      m.set(bark).rod([2.56,.43,1.18+j*.85],[3.89,.43,1.18+j*.85],.22,8);
    }
    if(!market) for(let i=0;i<3;i++) m.set(cedar).block(-2.37,G,1.06+i,2.15,.53,.54);
  }
  if(kind==='mo_ritual') {
    fire(m,0,G,2.02,1.59);
    for (const side of sides) {
      standard(m,side*2.59,1.76,4.3,1.51,side<0?1:-1);
      if (a.additions.includes('mo_council')) {
        ger(m,side*2.71,3.12,.98,false);
        for (const x of [1,2,3]) m.set(rope).cyl(side*(1.92+.49*x),1.21,G,.49,.23,.23,8);
      }
    }
  } else standard(m,-3.62,-1.36,4.27,1.13,1);
  return m;
}

export function horseMarket(m:Mesher):void {
  herdAnimal(m,-2.45,2.44,.75,true);
  for(const side of sides) standard(m,1.89*side,3.74,3.49,1.12,side>0?-1:1);
  m.set(cedar).block(0,2.08,3.74,3.79,.25,.22);
  disc(m,0,2.24,3.87,.56,jade);
}
