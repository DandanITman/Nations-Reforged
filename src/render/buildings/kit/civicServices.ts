import { BYZANTINE_FLOOR_Y } from '../../forgeWork';
import { lin, type RGB } from '../../world/palette';
import type { ServiceLook } from '../serviceLooks';
import { Mesher } from './Mesher';
import { amber, bark, basket, cedar, dark, disc, fire, ivory, jade, leaf, rope, slate, standard } from './nativeCraft';
import { chamber, prasat, platform, opening } from './nativeStone';
import { pad, PAD_Y as G } from './parts';
import { barrel, cart, logPile, weaponRack, wheel } from './props';
import { tower, blue, copper, gable, cabin, flag } from './rusCarving';
import { flame, flutter } from './life';
import type { Style } from './style';
import { arcades } from './urban';

const red = lin(0xb63427), purple = lin(0x83387c), lavender = lin(0xb493db);
const gold = lin(0xfcc844), paper = lin(0xfff1ca), marble = lin(0xefd49c);
const sides = [-1,1] as const;

function book(m:Mesher, x:number, y:number, z:number, w:number, color:RGB):void {
  for (const offset of [0,.24]) m.set(color).block(x,y+offset,z,w,.065,w*.73);
  m.set(paper).block(x,y+.061,z,w-.06,.184,w*.68);
  m.set(color).block(x,y+.04,z+w*.34,w,.212,w*.079);
  for (const sign of sides) m.set(gold).block(x+sign*w*.36,y+.037,z+w*.38,w*.09,.231,w*.069);
}

/** A front-of-house shop replaces the ordinary balcony. The number of
 * habitable floors and the occupied footprint are unchanged. */
function shop(m:Mesher,a:ServiceLook,kind:string):void {
  const color=kind==='by_healer'?jade:kind==='by_baker'?red:kind==='by_jeweler'?blue:purple;
  const floor=Math.max(0,a.base);
  pad(m,5,4,marble);
  // Keep the shop on the street. The arcades rise behind its canopy.
  m.push().move(0,0,-.57);
  const y=floor?arcades(m,'house',4.03,2.11,floor):0;
  m.pop();
  const h = 3.33+.26*floor+y;
  m.body(-2,-1.61,2,.29,h);
  m.set(marble).block(0,y,-.71,3.93,h-y,1.79);
  for (const band of [y+.38,y+2.19,h-.26]) m.set(red).block(0,band,-.71,4.06,.128,1.91);
  for(const side of sides) {
    m.set(red).slab([side*2.21,h,.38],[0,h+1.21,.38],[0,h+1.21,-1.84],[side*2.21,h,-1.84],.122,[0,1,0]);
    m.set(amber).beam([side*2.21,h,.38],[0,h+1.21,.38],.108);
  }
  m.set(marble).tri([-2,h,.18],[2,h,.18],[0,h+1.22,.18],[0,0,1]);
  m.tri([-2,h,-1.59],[2,h,-1.59],[0,h+1.22,-1.59],[0,0,-1]);
  for (let j=-2;j<=2;j++) {
    m.set(blue).block(j*.73,y+2.5,.19,.39,.49,.13);
    m.set(ivory).block(j*.73,y+2.47,.23,.52,.093,.17);
  }
  for(const side of sides) {
    m.set(cedar).block(side*1.68,G,1.32,.166,1.96,.17);
    m.set(gold).block(side*1.68,1.62,1.32,.21,.14,.22);
  }
  for (let i=-3;i<=3;i++) {
    const x=i*.534;
    m.set(i%2?color:paper).slab([x-.267,2.43,.21],[x+.267,2.43,.21],[x+.267,2.04,1.56],[x-.267,2.04,1.56],.09,[0,1,0]);
    m.block(x,1.82,1.52,.52,.21,.116);
  }
  m.set(dark).block(0,.14,floor?.63:.21,2.94,1.83,.14);
  m.set(cedar).block(0,G,1.01,2.97,.67,.84);
  m.set(gold).block(0,.72,1.03,3.06,.095,.92);
  // A shop sign repeats its wares at the roof line, still readable from above.
  for(let i=0;i<2;i++) {
    m.push().move(0,i===0?.82:h+.48,i===0?1.15:.27);
    if(i) m.set(bark).block(0,-.12,0,2.17,.19,.48);
    if (kind==='by_books') {
      book(m,0,0,0,1.19,purple); book(m,.08,.31,0,1.05,red); book(m,-.08,.62,0,.87,blue);
    } else if (kind==='by_baker') {
      for(let j=0;j<3;j++) {
        const x=j===2?0:(j-.5)*1.01, y=j===2?.57:.19;
        m.set(amber).rod([x-.32,y,0],[x+.32,y,0],.244,8);
        for (const sign of sides) m.set(rope).rod([x+.19*sign,y,0],[x+.087*sign,y,0],.263,8,false);
      }
    } else if (kind==='by_jeweler') {
      m.set(amber).cyl(0,0,0,.24,.63,.48,9);
      m.set(red).cyl(0,0,.21,.68,.113,.568,8);
      m.set(lin(0xf1564b)).cyl(0,0,.68,.91,.568,.3,8);
    } else if (kind==='by_healer') {
      m.set(jade).cyl(0,0,0,.42,.214,.456,8);
      m.cyl(0,0,.42,.74,.456,.15,8);
      m.set(amber).cyl(0,0,.74,.89,.213,.22,9);
      m.set(bark).cyl(0,0,.89,.99,.155,.161,8);
      for(const s of sides) m.set(leaf).beam([s*.25,.17,0],[s*.84,.73,.097],.193);
    } else {
      for(let j=-1;j<=1;j++) {
        m.set(j===0?purple:lavender).rod([j*.58,.29,-.36],[j*.58,.29,.32],.26,9);
        m.set(amber).rod([j*.58,.29,.32],[j*.58,.29,.37],.21,9);
        m.set(cedar).rod([j*.58,.29,.37],[j*.58,.29,.46],.12,7);
      }
    }
    m.pop();
  }
  if (kind==='by_baker') {
    m.set(red).block(-1.29,h,-.97,.55,1.64,.58);
    m.set(rope).block(-1.29,h+1.52,-.97,.69,.21,.71);
    m.vent(-1.29,h+1.73,-.97);
  }
  m.set(gold).cyl(1.38,-.67,h+.23,h+1.94,.087,.058,6);
  flutter(m,1.38,h+1.89,-.67,.91,.69);
}

function temple(m: Mesher, a: ServiceLook, w: number, d: number): void {
  pad(m,w,d,lin(0xb0825e));
  // A stair on every side: courtyards may stand on each (render/buildings/Pilgrims.ts walks them).
  const y=platform(m,'khmer',w-.61,d-.85,4,.71,.36,[0,1,2,3]);
  m.push().move(0,y,0);
  chamber(m,'khmer',0,-.15,2.53,2.35,3.05,true);
  // The front has its door. The other three get a porch with one.
  for (const f of [1,2,3]) {
    m.push().move(0,0,-.15).turn(f*Math.PI/2).move(0,0,f%2?1.265:1.175);
    m.set(rope).block(0,0,.07,1.34,2.2,.2);
    m.set(amber).block(0,2.16,.1,1.52,.13,.33);
    m.move(0,0,.17);
    opening(m,'khmer',0,1.02,2.4,true);
    m.pop();
  }
  prasat(m,0,-.15,3.95,1.41);
  for (const side of sides) for (const back of sides) {
    const x=2.34*side,z=2.27*back;
    m.set(rope).frustum(x,z,0,1.96,1.78,1.78,1.36,1.36);
    m.set(dark).block(x,.18,z+.819,.62,1.42,.17);
    prasat(m,x,z,1.96,.806);
  }
  for (const sign of sides) {
    fire(m,sign*.896,0,2.59,.86);
    standard(m,2.87*sign,0,4.42,1.18,sign<0?1:-1,0);
  }
  m.pop();
  // A roofed gallery on each side and a rear gate close the two enclosures.
  if (a.additions.includes('kh_inner')) for(const sign of sides) {
    const x=3.82*sign;
    // Two halves, with the stair between them.
    for (const [z,l] of [[-2.62,2.36],[2.02,1.16]] as const) {
      m.set(rope).block(x,.64,z,.71,.92,l);
      for (let i=-1;i<=1;i++) if (i || l>2) m.set(amber).block(x,1.56,z+i*(l/2-.16),.22,1.14,.21);
      m.set(red).frustum(x,z,2.68,3.27,1.16,l+.34,.12,l-.1);
      m.set(amber).block(x,3.26,z,.15,.106,l);
    }
  }
  if (a.additions.includes('kh_outer')) {
    // The gateway in the middle is open.
    for (const sign of sides) m.set(rope).block(sign*2.59,G,-3.69,2.55,2.44,.84);
    m.block(0,2.3,-3.69,2.7,.24,.84);
    for(let i=-3;i<=3;i++) {
      m.set(red).block(i*1.09,2.49,-3.69,.24,1.25,.26);
      m.set(amber).block(i*1.09,3.51,-3.69,.41,.22,.44);
    }
    m.set(red).frustum(0,-3.69,3.73,4.55,8.03,1.34,7.33,.16);
    m.set(gold).block(0,4.53,-3.69,7.48,.15,.19);
    prasat(m,0,-3.69,4.11,.72);
  }
  for(const sign of sides) {
    const x=sign*3.036,z=3.44;
    const monastery=sign<0;
    if (!a.additions.includes(monastery?'kh_monastery':'kh_grain')) continue;
    m.push().move(x,1.23,z);
    m.set(rope).block(0,-.56,0,2.16,1.46,1.74);
    if (monastery) {
      for (let i=0;i<4;i++) m.set(i%2?amber:red).cyl(0,0,.91+.28*i,1.19+.28*i,.95-.112*i,.84-.112*i,10);
      m.set(ivory).dome(0,0,2.02,.59,.64,10,4);
      m.set(amber).cyl(0,0,2.61,3.67,.32,.02,9);
    } else {
      // The carriers' door, with steps down where the ground lies lower (render/buildings/Pilgrims.ts).
      m.set(dark).block(0,-1.13,.84,.92,1.78,.1);
      for (const sx of sides) m.set(red).block(sx*.55,-1.13,.86,.2,1.86,.16);
      m.set(amber).block(0,.7,.87,1.42,.16,.2);
      for (let i=0;i<4;i++) m.set(rope).block(0,-1.63-.3*i,1.2+.36*i,1.3,.3,.36);
      m.move(0,.9,0);
      chamber(m,'khmer',0,0,1.58,1.21,1.5,false);
      for (const sx of sides) basket(m,sx*.56,0,.731,.283,amber);
    }
    m.pop();
  }
}

/** Shrines have a lotus finial, urban annexes get real equipment and goods. */
export function civicModel(a: ServiceLook, w: number, d: number): Mesher | undefined {
  const m=new Mesher();
  if (a.service==='kh_temple') temple(m,a,w,d);
  else if (a.service==='kh_housing') {
    pad(m,w,d,lin(0xb68357));
    for(const sign of sides) {
      m.push().move(sign*1.16,0,-.34);
      for (const i of sides) for(const j of sides) m.set(cedar).block(i*.51,G,j*.66,.19,.91,.19);
      for(let i=0;i<4;i++) m.set(bark).block(0,G,1.67-.25*i,.78,.18+.22*i,.24);
      m.move(0,.89,0);
      chamber(m,'khmer',0,0,1.31,1.91,1.54+(sign>0?.64:0),true);
      m.pop();
    }
    standard(m,-1.98,1.39,3.32,1.05);
  } else if(a.nation==='byzantines' && a.type==='house') {
    const id=a.additions.find(k=>['by_books','by_healer','by_tailor','by_jeweler','by_baker'].includes(k));
    if (!id) return;
    shop(m,a,id);
  } else return;
  return m;
}

export function civicDetails(m:Mesher,a:ServiceLook,s:Style,w:number,d:number):void {
  if (a.service==='kh_guard') {
    for (const side of sides) {
      const x=side*4.46;
      m.set(rope).frustum(x,-2.17,G,3.82,1.72,2.86,1.45,2.24);
      prasat(m,x,-2.17,3.82,.86);
      disc(m,x,2.74,-.92,.64,red);
      for (const i of sides) {
        m.set(bark).block(x+i*.51,.13,-.65,.13,3.66,.13);
        m.set(amber).cyl(x+i*.51,-.65,3.78,4.35,.188,.02,6);
      }
    }
  }
  if (a.service==='kh_school') {
    book(m,.01,1.69,1.11,1.17,red);
    book(m,-.08,2,1.11,1.03,blue);
  }
  if (a.service==='kh_artisan') {
    m.set(slate).cyl(2.86,2.66,G,1.46,.73,.48,9);
    for (let i=0;i<9;i++) {
      m.push().move(2.86,1.33,2.66).turn(i*Math.PI/4.5);
      m.set(i%2?rope:ivory).beam([0,0,.12],[0,.67,.68],.262);
      m.pop();
    }
    m.set(gold).dome(2.86,2.66,1.49,.42,.6,8,3);
  }
  if (a.service==='kh_trade') for(const side of sides) basket(m,side*2.79,G,4.16,.62,amber);
  if (a.service==='kh_elephant') {
    for (const side of sides) m.set(amber).cyl(side*1.81,3.76,G,3.14,.146,.101,8);
    // A narrow roof: a wide one hides the elephants behind it.
    m.set(red).frustum(0,3.76,3.11,3.52,4.2,.56,3.6,.16);
    m.set(amber).block(0,3.69,3.76,3.61,.123,.26);
    disc(m,0,3.31,3.99,.46,red);
  }
  if (a.service==='kr_fair') {
    for (const sign of sides) tower(m,1.98*sign,3.74,3.05,.82,blue,true);
    m.set(bark).block(0,2.64,3.71,3.84,.27,.42);
    for(let i=-3;i<=3;i++) {
      const x=i*.448;
      m.set(i%2?blue:ivory).slab([x-.224,3.16,3.21],[x+.224,3.16,3.21],[x+.224,2.69,4.56],[x-.224,2.69,4.56],.105,[0,1,0]);
      m.block(x,2.42,4.51,.435,.24,.103);
    }
  }
  if (a.service==='kr_guild') {
    m.push().move(1.52,0,-2.12);
    cabin(m,3.29,2.96,2.34,2.24,1.3);
    const peak=gable(m,3.29,2.96,4.58,1.83,blue);
    flag(m,0,peak,.55,1.15);
    // The guild's sign fills the gable, over the windows of the upper floor.
    m.set(copper).block(0,4.5,1.86,1.17,1.25,.1);
    if(a.additions.includes('kr_guild_armorer')) disc(m,0,5.16,1.97,.48,red);
    else if(a.additions.includes('kr_guild_smith')) {
      m.set(bark).beam([-.36,4.67,1.94],[.25,5.42,1.94],.12);
      m.set(gold).beam([-.11,5.64,1.95],[.46,5.24,1.95],.29);
    } else if(a.additions.includes('kr_guild_carpenter')) {
      m.set(gold).beam([-.41,4.71,1.96],[.41,5.52,1.96],.21);
      for(let j=-2;j<=2;j++) m.set(copper).beam([.13*j,5.23+.13*j,2.04],[.13*j+.08,5.15+.13*j,2.04],.043);
    } else if(a.additions.includes('kr_guild_furrier')) {
      for (const sign of sides) m.set(rope).dome(sign*.25,1.98,5.22,.2,.3,8,3);
      m.set(rope).rod([0,5.04,1.93],[0,5.04,2.1],.39,9);
      for (const sign of sides) m.set(dark).rod([sign*.18,5.09,2.11],[sign*.18,5.09,2.14],.056,7);
      m.set(dark).rod([0,4.92,2.09],[0,4.92,2.19],.1,7);
    } else {
      m.set(gold).block(0,4.59,1.95,.07,1.1,.07);
      m.set(gold).block(0,5.42,1.95,1.07,.07,.09);
      for (const sign of sides) {
        m.set(gold).cyl(sign*.37,2,4.91,5.42,.025,.024,5);
        m.set(gold).cyl(sign*.37,2,4.79,4.93,.062,.192,8);
      }
    }
    m.pop();
  }
  if (a.additions.includes('kr_hetman')) {
    for(const side of sides) {
      const x=side*.78;
      m.set(gold).cyl(x,3.66,4.23,5.73,.12,.072,6);
      m.dome(x,3.66,5.64,.246,.41,8,3);
      flutter(m,x,5.57,3.66,1.14,.7,side);
    }
  }
  if (a.nation!=='byzantines') return;
  const y=Math.max(0,a.base)*BYZANTINE_FLOOR_Y;
  if (a.additions.includes('by_cellar')) {
    m.push();
    if(a.type==='house') m.move(w*.5-.54,0,-.54).turn(Math.PI/2);
    else m.move(0,0,d*.5-.22);
    // A recessed wine store with an arched brick lintel at street level.
    m.set(dark).block(0,G,0,1.41,1.24,.267);
    for (let i=0;i<9;i++) {
      const arc=(k:number)=>[.74*Math.cos(k*Math.PI/9),1.19+.66*Math.sin(k*Math.PI/9),.136] as const;
      m.set(i%2?red:ivory).beam(arc(i),arc(i+1),.22);
    }
    for (const side of sides) {
      m.set(marble).block(side*.72,G,.139,.21,1.11,.212);
      if(a.additions.includes('by_cellar_treasury')) {
        for(let i=0;i<4;i++) m.set(i%2?gold:amber).cyl(side*.29,.134,.09+.15*i,.24+.15*i,.276,.28,9);
      } else if(a.additions.includes('by_cellar_cistern')) {
        if (side===1) continue;
        m.set(blue).cyl(0,.1,G,.58,.56,.54,10);
        m.set(jade).cyl(0,.1,.58,.6,.48,.48,10);
      } else if(a.additions.includes('by_cellar_escape')) {
        m.set(bark).block(side*.28,.09,.138,.56,1.14,.111);
        m.set(amber).block(side*.13,.71,.216,.112,.166,.127);
      } else barrel(m,s,side*.289,.113,.25,.78);
    }
    m.pop();
  }
  if (a.service==='by_arcade') for (const side of sides) {
    m.push().move(side*2.61,y,4.15);
    for (let i=0;i<3;i++) {
      m.set(i%2?gold:purple).rod([-.67+i*.67,.4,-.63],[-.67+i*.67,.4,.54],.31,9);
      m.set(ivory).rod([-.67+i*.67,.4,.53],[-.67+i*.67,.4,.62],.21,9);
    }
    m.pop();
  }
  if (a.service==='by_industry') {
    m.push().move(0,y,0);
    m.set(slate).cyl(2.9,-2.39,2.29,6.13,.743,.55,10);
    for(const h of [4.67,5.83]) m.set(gold).cyl(2.9,-2.39,h,h+.19,.669,.668,10);
    flame(m,2.9,6.13,-2.39,.89); m.vent(2.9,6.81,-2.39);
    if (a.additions.includes('by_industry_supply')) cart(m,s,2.68,2.48,-Math.PI/2,rope);
    else if (a.additions.includes('by_industry_siege')) {
      logPile(m,s,2.34,3.24,2.32,2,.02);
      wheel(m,s,3.43,2.86,.82,Math.PI/2);
    } else if (a.additions.includes('by_industry_armour')) {
      for(let j=0;j<3;j++) disc(m,1.46+j,1,3.41,.61,j%2?red:blue);
    } else weaponRack(m,s,2.39,3.52,2.76,0);
    m.pop();
  }
}
