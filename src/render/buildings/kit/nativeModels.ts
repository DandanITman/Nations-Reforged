import type { NationId } from '../../../data/nations';
import type { BuildingTypeId } from '../../../data/buildings';
import { lin } from '../../world/palette';
import { woodland } from './longhouses';
import type { Mesher } from './Mesher';
import { paddockHorse } from './military';
import { amber, basket, cedar, clay, dark, disc, fire, ivory, jade, leaf, rail, rope, slate, stall, standard, workyard } from './nativeCraft';
import { nativeField } from './nativeFields';
import { ceremonial, chamber, frieze, platform, prasat, store, wall, type CourtNation } from './nativeStone';
import { pad, patch } from './parts';
import type { Style } from './style';

const common: ReadonlySet<BuildingTypeId> = new Set([
  'town_hall','house','farm','temple','market','forge','barracks','library','university',
]);

export function hasNative(n: NationId,t: BuildingTypeId): boolean {
  switch (n) {
    case 'haudenosaunee': return common.has(t) || t==='woodcutter' || t==='castra';
    case 'inca': return common.has(t) || t==='supply_fort' || t==='castra';
    case 'khmer': return common.has(t) || t==='stable' || t==='royal_stables';
    case 'mexica': return common.has(t) || t==='stable' || t==='castra';
    default: return false;
  }
}

const clayPath=lin(0xb58556), floor=lin(0xc6ac86), elephantStone=lin(0x6c6861);
const indigo=lin(0x43306b);

/** Carved mask framing a dark entrance. The upper jaw is a canopy over the door. */
export function warriorMask(m: Mesher,y: number,z: number,eagle: boolean): void {
  m.push().move(0,y,z);
  const gold=eagle ? amber : rope;
  m.set(gold).frustum(0,0,0,1.27,2.36,1.39,2.01,1.1);
  m.set(gold).block(0,.07,.65,1.45,.62,.81);
  for (const side of [-1,1]) {
    const x=side*.72;
    m.set(dark).block(x,.43,.62,.47,.32,.18);
    m.set(jade).block(x,.49,.72,.22,.21,.07);
    m.set(clay).beam([x*.53,.72,.71],[x*1.46,.92,.71],.16);
    if (!eagle) {
      m.set(ivory).cyl(x,.91,-.61,.11,.038,.148,7);
      m.set(amber).rod([x*1.23,1.23,.12],[x*1.23,1.23,.44],.36,8);
      m.set(dark).rod([x*1.23,1.23,.44],[x*1.23,1.23,.51],.226,8);
      for (let i=0;i<3;i++) m.set(dark).block(side*(1.12-i*.075),.2+i*.35,.14,.14,.18,.23);
    }
  }
  if (eagle) {
    m.set(amber).frustum(0,1.12,-.63,.52,.13,.19,1.01,.84);
    for (let i=-3;i<=3;i++) {
      const x=i*.275;
      m.set(i%2 ? jade : clay).beam([x,1,.12],[x*1.61,2.34-Math.abs(i)*.18,.07],.26);
    }
  } else {
    m.set(dark).frustum(0,1.03,.31,.66,.44,.34,.7,.38);
    m.set(crimson).block(0,-.059,.57,1.62,.17,.51);
  }
  m.pop();
}
const crimson = lin(0xa1261c);

/** A three-dimensional guardian carved for the entrance of the elephant enclosure. */
function guardian(m: Mesher,x: number,z: number): void {
  m.push().move(x,0,z);
  m.set(slate).frustum(0,0,.07,.43,2.18,3.35,1.98,3.07);
  for (const a of [-1,1]) for (const b of [-1,1]) {
    m.set(elephantStone).cyl(a*.513,b*.83,.42,1.8,.268,.321,7);
    m.set(rope).cyl(a*.513,b*.83,.61,.71,.29,.288,7,false);
  }
  m.set(elephantStone).frustum(0,0,1.22,2.12,1.33,2.07,1.74,2.5);
  m.frustum(0,0,2.12,2.74,1.74,2.5,1.03,1.7);
  m.set(crimson).frustum(0,-.14,2.15,2.79,1.81,1.82,1.12,1.49);
  m.set(amber).block(0,2.8,-.14,1.19,.13,1.54);
  for (const side of [-1,1]) {
    m.player().block(side*.87,1.51,-.14,.13,.71,1.59);
    m.set(amber).block(side*.87,1.44,-.14,.15,.14,1.65);
    m.set(elephantStone).rod([side*.58,2.26,.79],[side*.78,2.29,1.22],.51,8);
    m.set(ivory).rod([side*.35,1.99,1.47],[side*.47,1.84,1.99],.095,5);
    m.rod([side*.47,1.84,1.99],[side*.5,2.07,2.34],.065,5);
  }
  m.set(elephantStone).cyl(0,1.36,1.87,2.55,.43,.657,9);
  m.dome(0,1.36,2.55,.657,.43,9,3);
  m.rod([0,2.48,1.71],[0,1.44,2.02],.228,7);
  m.rod([0,1.48,2.02],[0,.81,1.99],.172,7);
  m.rod([0,.85,1.99],[0,.84,2.43],.122,7);
  m.set(amber).cyl(0,1.36,2.49,2.62,.671,.681,9,false);
  for (const side of [-1,1]) m.set(dark).block(side*.31,2.29,1.84,.104,.104,.088);
  m.pop();
}

function sanctuary(m: Mesher,w: number,d: number,royal: boolean): void {
  const span=royal ? 8.49 : 6.4;
  const h=chamber(m,'khmer',0,-d*.259,span,d*.34,royal?3.82:2.85,true);
  if (royal) {
    prasat(m,0,-d*.26,h-1.66,1.5);
    for (const side of [-1,1]) {
      const x=side*w*.36;
      m.set(wall('khmer')).block(x,0,-2.67,2.07,2.76,2.09);
      prasat(m,x,-2.67,2.76,1.06);
    }
  }
  for (const side of [-1,1] as const) {
    const x=side*w*.288;
    guardian(m,x,royal?1.16: .96);
    rail(m,x,d*.414,w*.29,5);
    m.push().move(side*w*.461,0,0).turn(-side*Math.PI/2);
    rail(m,0,0,d*.74,7);
    m.pop();
    standard(m,side*w*.156,d*.39,royal?6.12:4.36,1.54,side);
    basket(m,side*1.35,.08,1.65,.53,leaf);
  }
  if (royal) {
    for (const side of [-1,1]) fire(m,side*1.92,.08,3.61,.94);
    m.set(amber).frustum(0,4.82,5.34,6.91,5.98,2.06,3.25,.33);
    for (const side of [-1,1]) m.set(crimson).block(side*2.44,0,4.82,.37,5.43,.38);
  }
}

/** Courtyard for stored tribute or stacked trade goods. The Andean version
 * uses four ventilated round granaries instead of an open market. */
function market(m: Mesher,n: CourtNation,w: number,d: number,rich: boolean): void {
  if (n==='inca') {
    for (const x of [-2.51,2.51]) for (const z of [-2.68,1.56]) {
      store(m,x,z,1.621,z<0?3.58:2.67);
    }
    for (let i=0;i<4;i++) basket(m,(i-1.5)*.86,.08,4.36,.37,i%2 ? amber : clay);
    standard(m,-4.53,3.52,4.03,1.33);
    return;
  }
  const marketHall=chamber(m,n,0,-2.54,w*.65,d*.33,3.1,rich);
  for (const side of [-1,1] as const) {
    const x=side*w*.282;
    stall(m,x,2.54,w*.367,side===1 ? frieze(n) : clay,side===1 ? jade : leaf);
    for (let i=0;i<3;i++) {
      const px=x-.49+i*.53;
      m.set(i%2 ? rope : amber).block(px,.08,.23,.48,.76+.2*(i%2),.78);
      m.set(cedar).block(px,.28,.23,.51,.104,.806);
    }
  }
  if (n==='mexica') disc(m,0,marketHall-.48,-.569,.82,jade);
  else prasat(m,0,-2.54,marketHall-1.21,.91);
  standard(m,-4.52,4.12,4.58,1.52);
}

function military(m: Mesher,n: CourtNation,w: number,d: number,elite: boolean,rich: boolean): void {
  const center=-d*.204, width=w*(elite?.485:.66);
  const top=chamber(m,n,0,center,width,d*.397,elite?4.01:3.07,rich||elite);
  if (elite) {
    if (n==='mexica') {
      warriorMask(m,3.14,.34,false);
      disc(m,0,top+.22,center,.956,jade);
      for (const sign of [-1,1]) {
        const x=sign*w*.352;
        m.push().move(x,0,center);
        const y=platform(m,n,w*.191,d*.35,3,.61,.267);
        m.set(clay).block(0,y,0,1.65,2.64,2.31);
        m.set(jade).block(0,y+2.64,0,1.95,.29,2.62);
        fire(m,0,y+2.93,0,1.03);
        m.pop();
      }
    } else {
      for (const side of [-1,1]) {
        store(m,side*5.62,center,1.46,4.03);
        store(m,side*5.62,3.26,1.46,3.27);
        m.set(wall(n)).block(side*6.42,0,.42,.54,1.92,4.37);
        m.push().move(side*6.42,1.92,0).turn(Math.PI/2);
        rail(m,0,0,3.87,5,0);
        m.pop();
      }
    }
  }
  for (const sign of [-1,1] as const) {
    const x=sign*w*.262;
    rail(m,x,d*.383,w*.252,4);
    m.set(cedar).block(x,.08,d*.273,.16,2.14,.17);
    disc(m,x,1.49,d*.285,.721,n==='inca'?indigo:frieze(n));
    standard(m,sign*w*.421,d*.39,elite?6.41:4.31,1.5,-sign as 1|-1);
  }
}

function tambo(m: Mesher): void {
  chamber(m,'inca',0,-2.12,5.28,3.76,2.57,true);
  for (const side of [-1,1]) {
    const x=side*3.47;
    store(m,x,1.8,1.127,2.22);
    m.set(wall('inca')).block(x*.85,.075,3.9,3.68,1.28,.62);
    m.set(rope).block(x*.85,1.35,3.9,3.76,.18,.66);
    for (let j=0;j<3;j++) basket(m,side*1.56,.08,.63+j*.76,.35,j%2 ? amber:leaf);
  }
  standard(m,-2.24,3.81,4.9,1.81);
}

function workshops(m: Mesher,n: CourtNation,rich: boolean): void {
  const top=chamber(m,n,0,n==='khmer' ? -2.19 : -2.27,6.29,2.5,2.81,rich);
  if (n==='mexica') warriorMask(m,top-.23,-1.24,true);
  else if (n==='khmer') prasat(m,0,-2.3,top-1.13,.97);
  else {
    for (const x of [-3.66,3.66]) {
      m.set(slate).frustum(x,-2.15,.08,3.68,1.14,1.21,.95,.97);
      m.set(amber).block(x,3.68,-2.15,1.02,.22,1.09);
    }
  }
}

function school(m: Mesher,n: CourtNation,w: number,d: number,large: boolean,rich: boolean): void {
  const h=chamber(m,n,0,-d*.239,large ? w*.57 : w*.76,d*.32,large ? 3.32 : 2.84,rich);
  if (large) {
    for (const sign of [-1,1]) {
      m.push().move(sign*w*.351,0,d*.13).turn(-sign*Math.PI/2);
      chamber(m,n,0,0,4.76,1.98,2.03,rich);
      m.pop();
    }
  }
  // A stepped reading court and carved tablet.
  m.set(toneStone).block(0,.079,1.12,3.56,.21,2.82);
  m.set(wall(n)).frustum(0,1.12,.289,1.32,1.42,.94,1.19,.58);
  m.set(ivory).block(0,1.32,1.12,1.66,.26,.99);
  for (let i=0;i<3;i++) m.set(cedar).block(-.32,1.584,1.01+i*.18,.45,.024,.05);
  for (const side of [-1,1]) m.set(cedar).block(side*.923,.08,3.14,1.54,.47,.44);
  if (large&&n==='khmer') prasat(m,0,-d*.239,h-1.21,.91);
  standard(m,-w*.368,d*.425,large ? 5.55 : 4.16,1.48);
}
const toneStone=lin(0x897061);

function corral(m: Mesher,w: number,d: number): void {
  chamber(m,'mexica',0,-d*.255,w*.6,3.36,3.31,true);
  for (const sign of [-1,1] as const) {
    rail(m,sign*3.53,d*.42,3.84,5);
    m.push().move(sign*w*.45,0,.03).turn(-sign*Math.PI/2);
    rail(m,0,0,7.35,7);
    m.pop();
    standard(m,sign*4.74,3.52,4.86,1.66,-sign as 1|-1);
    m.push().move(sign*.35,0,.55);
    paddockHorse(m,sign);
    m.pop();
    for(let i=0;i<3;i++) m.set(rope).block(sign*(2.92+i*.86),.08,.35,.814,.72+.22*(i%2),1.52);
  }
}

export function nativeModel(m: Mesher,s: Style,n: NationId,t: BuildingTypeId,w: number,d: number,variant: number): boolean {
  if (!hasNative(n,t)) return false;
  const level=variant<0?3:variant%5+1;
  if (t==='farm') nativeField(m,n,w,d,Math.max(0,variant));
  else if (n==='haudenosaunee') woodland(m,s,t,w,d,t==='town_hall'?level:Math.max(0,variant));
  else if (n==='inca'||n==='khmer'||n==='mexica') {
    const rich=s.era>=2 || variant>=5;
    pad(m,w,d,n==='mexica'?floor:clayPath);
    if (t!=='house'&&t!=='forge') patch(m,-.86,-.12,.86,d*.49,floor,.113);
    switch(t) {
      case 'town_hall':
      case 'temple': ceremonial(m,n,w,d,level,t==='temple',rich); break;
      case 'market': market(m,n,w,d,rich); break;
      case 'house':
        chamber(m,n,0,-.37,w*.74,d*.61,1.94+.138*s.era,rich);
        basket(m,1.48,.08,1.35,.33,n==='inca'?amber:leaf);
        fire(m,-1.67,.08,1.42,.48);
        break;
      case 'supply_fort': tambo(m); break;
      case 'forge':
        workshops(m,n,rich);
        workyard(m,s);
        break;
      case 'barracks':
      case 'castra': military(m,n,w,d,t==='castra',rich); break;
      case 'library':
      case 'university': school(m,n,w,d,t==='university',rich); break;
      case 'stable':
      case 'royal_stables':
        if(n==='khmer') sanctuary(m,w,d,t==='royal_stables');
        else corral(m,w,d);
        break;
    }
  }
  return true;
}
