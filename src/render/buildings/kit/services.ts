import { lin } from '../../world/palette';
import type { ServiceLook } from '../serviceLooks';
import { Mesher } from './Mesher';
import { lantern, pavilion } from './chinese';
import { civicDetails, civicModel } from './civicServices';
import { amber, bark, basket, cedar, clay, dark, fire, ivory, jade, leaf, standard } from './nativeCraft';
import { pad, PAD_Y as G } from './parts';
import { court, dome } from './persian';
import { crate, oreCart, weaponRack } from './props';
import { rus } from './rus';
import { grazingGround } from './steppe';
import type { Style } from './style';
import { horseMarket, wagonModel } from './wagonServices';
import { loom, westernDetails, westernModel } from './westernServices';

const cobalt = lin(0x194999), ruby = lin(0xbd2829), silk = lin(0xdb3771), white = lin(0xf0f6fc);
const sides = [-1,1] as const;

function silkFarm(w:number,d:number):Mesher {
  const m=new Mesher();
  pad(m,w,d,lin(0x90a960));
  m.push().move(0,G,-3.38);
  pavilion(m,5.96,3.61,3.14,jade);
  m.pop();
  // Mulberry rows enclose racks of dyed silk and baskets of pale cocoons.
  for (const side of sides) {
    const x=side*4.92;
    m.set(cedar).block(x,G,0,2.39,.19,12.42);
    for(let i=-2;i<=2;i++) {
      const z=i*2.39,h=1.51+.22*(i%2);
      m.set(bark).cyl(x,z,G,h,.21,.13,7);
      m.sway=(_,y)=>.045*y;
      for(let j=-1;j<=1;j++) {
        m.set(j?leaf:lin(0x8aad36)).dome(x+j*.57,z+j*.12,h-.28-.23*Math.abs(j),.79,j?.82:1.31,7,3);
      }
      m.sway=null;
    }
    m.push().move(1.76*side,G,.89);
    loom(m,2.64,2.16,side>0?silk:cobalt);
    for(let i=0;i<3;i++) basket(m,i-.98,0,1.36,.5,white);
    m.pop();
    for (let i=0;i<4;i++) {
      m.set(i%2?ivory:silk).rod([1.75*side,.52,3.46+i*.8],[2.94*side,.52,3.46+i*.8],.41,9);
      m.set(cedar).rod([1.58*side,.52,3.46+i*.8],[3.09*side,.52,3.46+i*.8],.18,7);
    }
  }
  return m;
}

function mint(s:Style,w:number,d:number):Mesher {
  const m=new Mesher();
  pad(m,w,d,lin(0xc89252));
  m.push().move(0,G,-1.39);
  court(m,5.21,2.66,2.89,true);
  m.move(0,3.08,0);
  dome(m,1.69,amber,true);
  m.pop();
  oreCart(m,s,-1.67,1.94,1.67,-.32,amber);
  m.set(bark).block(1.33,G,1.76,2.65,.83,1.55);
  for(let i=0;i<3;i++) {
    const x=.46+.86*i;
    for(let j=0;j<(i===1?6:3);j++) m.set(j%2?amber:lin(0xdb8928)).cyl(x,1.76,.91+.18*j,1.09+.18*j,.421,.421,10);
  }
  m.set(amber).rod([0,3.18,-.06],[0,3.18,.14],.81,12);
  m.set(ruby).rod([0,3.18,.14],[0,3.18,.21],.59,12);
  m.set(amber).dome(0,.21,3.04,.36,.49,8,3);
  return m;
}

export function serviceModel(a: ServiceLook,s: Style,w: number,d: number): Mesher | undefined {
  switch (a.nation) {
    case 'kievan_rus': {
      if (a.service!=='kr_fair') return;
      const m = new Mesher();
      rus(m,s,a.type,w,d,a.base,true);
      return m;
    }
    case 'mongols': {
      if (a.type!=='stable' || !a.additions.includes('mo_horse')) return wagonModel(a,s,w,d);
      const m = new Mesher();
      grazingGround(m,w,d,true,0,false);
      return m;
    }
    case 'chinese': return a.additions.includes('cn_silk') ? silkFarm(w,d) : undefined;
    case 'persians': return a.additions.includes('pe_mint') ? mint(s,w,d) : undefined;
    case 'byzantines':
    case 'khmer': return civicModel(a,w,d);
    case 'haudenosaunee':
    case 'mexica':
    case 'inca': return westernModel(a,s,w,d);
  }
}

function chineseDetails(m: Mesher,a: ServiceLook,s:Style):void {
  if (a.service==='cn_hall') {
    m.set(amber).cyl(2.79,3.15,G,.74,.59,.34,10);
    m.cyl(2.79,3.15,.74,1.22,.34,.77,10);
    m.set(dark).cyl(2.79,3.15,1.22,1.28,.65,.62,10);
    for(let i=-1;i<=1;i++) {
      const x=2.79+i*.53;
      m.set(ruby).beam([2.79+i*.21,1.26,3.15],[x,2.74,3.15],.098);
      m.set(amber).cyl(x,3.15,2.69,2.88,.086,.081,6);
      m.vent(x,2.88,3.15);
    }
  }
  if (a.service==='cn_arms') standard(m,-3.79,-1.15,4.23,1.06);
  if (a.service==='cn_porcelain') standard(m,-4,1.29,3.41,1.08);
  if (a.additions.includes('cn_arms')) {
    weaponRack(m,s,2.91,3.42,2.76,0);
    for (const side of sides) {
      m.set(bark).cyl(2.92+side*.95,3.42,1.21,3.19,.09,.09,6);
      m.set(white).cyl(2.92+side*.95,3.42,3.19,3.93,.17,.017,6);
    }
  }
  if (a.additions.includes('cn_paper')) {
    m.set(cedar).block(-2.98,G,3.76,1.89,.62,.95);
    for(let j=0;j<4;j++) m.set(j%2?ivory:white).block(-2.98,.7+j*.128,3.76,1.44+j*.037,.13,.83);
    for(const side of sides) m.set(ruby).block(-2.98+side*.41,.68,3.76,.13,.59,.88);
  }
  if (a.additions.includes('cn_porcelain')) {
    m.set(cobalt).cyl(0,1.36,G,.29,.74,.75,13);
    m.set(white).cyl(0,1.36,.29,1.18,.62,1,13);
    m.set(cobalt).cyl(0,1.36,1.18,1.42,1,1,13);
    m.set(white).cyl(0,1.36,1.42,2.04,1,.42,13);
    m.cyl(0,1.36,2.04,2.51,.42,.49,13);
    m.set(cobalt).cyl(0,1.36,2.51,2.65,.58,.61,13);
    m.set(dark).cyl(0,1.36,2.65,2.68,.46,.46,13);
    for(let i=0;i<10;i++) {
      m.push().move(0,0,1.36).turn(i*Math.PI/5);
      m.set(cobalt).beam([0,.47,.698],[.092,.92,.922],.128);
      m.pop();
    }
  }
  if (a.additions.includes('cn_print')) {
    m.set(cedar).block(0,G,1.14,2.36,.79,1.52);
    m.set(ivory).block(0,.87,1.14,1.9,.083,1.29);
    for(let i=-3;i<=3;i++) for (let j=-1;j<=1;j++) {
      m.set(i===3?ruby:dark).block(.221*i,.953,1.13+.348*j,.166,.061,.236);
    }
    for (const side of sides) {
      m.set(bark).block(1.12*side,.79,.54,.16,1.59,.23);
      m.set(amber).block(1.12*side,1.83,.54,.22,.16,.29);
    }
    m.set(cedar).block(0,2.23,.54,2.69,.17,.26);
    m.set(ruby).block(0,1.91,.57,1.86,.33,.21);
    m.set(white).rod([-.84,1.09,1.79],[.83,1.09,1.79],.141,8);
  }
  const offices=['war','works','farms','trade','schools'];
  for(let i=0;i<offices.length;i++) if(a.additions.includes('cn_ministry_'+offices[i])) {
    const x=(i-2)*1.08;
    m.set(bark).block(x,3.23,-.68,.14,1.73,.16);
    m.set(amber).block(x,4.79,-.42,.15,.16,.86);
    lantern(m,x,-.04,4.82);
  }
}

function persianDetails(m: Mesher,a: ServiceLook,s:Style):void {
  if (a.service==='pe_inn') {
    m.push().move(0,2.9+.19*s.era,-3.71);
    dome(m,1.23,jade,true);
    for(const side of sides) {
      m.push().move(side*2.15,0,.61);
      loom(m,1.4,1.88,side>0?ruby:cobalt);
      m.pop();
    }
    m.pop();
  }
  if (a.additions.includes('pe_spice')) {
    for (const side of sides) for(let i=0;i<5;i++) {
      const x=side*3.56,z=(i-2)*1.12,h=2.72+.19*s.era;
      basket(m,x,h,z,.54,i%2?amber:clay);
      m.set(i%2?amber:ruby).cyl(x,z,h+.54,h+1.34,.49,.09,9);
    }
  }
  if(a.additions.includes('pe_carpet')) {
    // Against the wall: the weaver kneels before it (Errands.ts).
    m.push().move(-.38,G,1.3);
    loom(m,2.81,2.34,ruby);
    m.pop();
  }
  if (a.additions.includes('pe_garden')) for (const side of sides) {
    m.push().move(2.79*side,0,-2.87);
    for(const x of sides) for(const z of sides) m.set(ivory).cyl(x*1.12,z*1.12,.12,3.84,.121,.1,7);
    m.set(amber).block(0,3.79,0,2.62,.2,2.62);
    m.move(0,3.99,0);
    dome(m,1.14,cobalt,false);
    m.pop();
  }
  if (a.additions.includes('pe_stable')) {
    for(const side of sides) standard(m,side*1.63,3.71,4.84,1.29,side>0?1:-1);
    m.set(jade).block(0,3.14,3.71,3.46,.38,.37);
    const point=(i:number)=>[Math.cos(i*Math.PI/8)*.78,3.94-Math.sin(i*Math.PI/8)*.71,3.96] as const;
    for(let i=-2;i<10;i++) m.set(amber).beam(point(i),point(i+1),.29);
    for(const side of sides) m.set(ruby).rod([side*.78,3.97,4.03],[side*.78,3.97,4.16],.095,7);
  }
  if (a.additions.includes('pe_import')) {
    crate(m,s,2.76,G,2.93,1.04,.32);
    crate(m,s,2.94,1.13,2.87,.85,-.14);
    basket(m,1.76,G,3.32,.52,jade);
  }
  if (a.additions.includes('pe_embassy')) for(const side of sides) {
    const x=4.46*side;
    standard(m,x,4.46,5.77,1.68,side>0?-1:1);
    fire(m,x,G,5.32,1.32);
  }
}

export function serviceDetails(m: Mesher,a: ServiceLook,s: Style,w: number,d: number): void {
  switch(a.nation) {
    case 'haudenosaunee':
    case 'inca':
    case 'mexica': westernDetails(m,a); break;
    case 'khmer':
    case 'kievan_rus':
    case 'byzantines': civicDetails(m,a,s,w,d); break;
    case 'chinese': chineseDetails(m,a,s); break;
    case 'persians': persianDetails(m,a,s); break;
    case 'mongols': if (a.additions.includes('mo_horse')) horseMarket(m); break;
  }
}
