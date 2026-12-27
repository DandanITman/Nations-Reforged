import { lin } from '../../world/palette';
import type { Mesher } from './Mesher';
import { amber, bark, cedar, clay, dark, disc, fire, ivory, jade, rope, standard } from './nativeCraft';
import { gableRoof } from './parts';
import { tone } from './style';

export type CourtNation = 'inca'|'khmer'|'mexica';
const ashlar = lin(0x93887b), rush = lin(0xd09238), plaster = lin(0xeacfa6), sandstone = lin(0xbb8656);
const malachite = lin(0x126f68), crimson = lin(0x992718);

export const wall = (n: CourtNation) => n==='inca'?ashlar:n==='khmer'?sandstone:plaster;
export const frieze = (n: CourtNation) => n==='inca'?crimson:n==='khmer'?amber:jade;

/** Stair treads are fitted to the landings of the battered masonry platform. */
/** `flights`: the sides with a stair, in quarter turns from the front. */
export function platform(m: Mesher,n: CourtNation,w: number,d: number,steps: number,height: number,inset: number,flights: readonly number[]=[0]): number {
  const risers=Math.ceil(height/.26), tread=height/risers, depth=inset/risers;
  const stair=w*.27;
  const color=wall(n);
  m.body(-w/2,-d/2,w/2,d/2,steps*height+.08);
  for (let j=0;j<steps;j++) {
    const y=.08+j*height, a=w-2*j*inset,b=d-2*j*inset;
    m.set(tone(color,j%2 ? .84 : .95)).frustum(0,0,y,y+height-.14,a,b,a-.28,b-.28);
    m.set(color).block(0,y+height-.15,0,a-.11,.15,b-.11);
    for (const f of flights) {
      m.push().turn(f*Math.PI/2);
      for (let i=0;i<risers;i++) {
        m.set(tone(color,1+i*.05)).block(0,y-.02,(f%2?a:b)*.5-(i+.5)*depth+.15,stair,(i+1)*tread+.04,depth-.008);
      }
      m.pop();
    }
    for (let side=0;side<4;side++) {
      m.push().turn(side*Math.PI/2).move(0,0,(side%2 ? a : b)/2);
      const span=side%2 ? b : a;
      if (n==='inca') {
        const count=Math.round(span/.99);
        for (let k=0;k<count;k++) {
          const x=span*((k+.5)/count-.5);
          if (side===0&&Math.abs(x)<stair*.5+.61) continue;
          m.set(tone(color,.84+.09*((k+j)%4))).block(x,y+.025,-.084,span/count-.041,height-.2,.242);
        }
      } else {
        const lintel=n==='mexica' && j%2===1 ? clay : tone(color,.56);
        m.set(lintel).block(0,y+height-.27,-.153,span-.28,.131,.26);
        for (const sign of [-1,1]) {
          const x=sign*(span/2-.38);
          m.set(tone(color,1.14)).block(x,y,-.15,.46,height-.08,.39);
          m.set(frieze(n)).block(x,y+height*.44,.064,.29,.17,.073);
        }
      }
      m.pop();
    }
  }
  const top=.08+steps*height;
  for (const f of flights) {
    const e=(f%2?w:d)/2;
    m.push().turn(f*Math.PI/2);
    for (const side of [-1,1]) {
      const x=side*(stair*.5+.115);
      m.set(n==='mexica'?clay:color).beam([x,.19,e+.14],[x,top+.14,e-steps*inset+.14],.252);
      m.set(color).block(x,.08,e+.14,.4,.5,.41);
    }
    m.pop();
  }
  return top;
}

export function opening(m: Mesher,n: CourtNation,x: number,w: number,h: number,door: boolean): void {
  const at=door ? 0 : .34*h, top=door ? h*.78 : h*.68;
  const u=w*.5,v=n==='inca'?u*.68:u;
  const frame=n==='khmer'?crimson:dark;
  m.set(dark).quad([x-u,at,.03],[x+u,at,.03],[x+v,top,.03],[x-v,top,.03],[0,0,1]);
  for (const side of [-1,1]) {
    m.set(frame).beam([x+u*side,at,.071],[x+v*side,top,.071],.116);
    if (n==='khmer') m.set(amber).block(x+u*side,top-.32,.092,.21,.13,.18);
  }
  m.set(n==='inca'?tone(ashlar,1.42):frieze(n)).block(x,top,.088,2*v+.44,.154,.25);
  m.set(n==='inca'?ashlar:plaster).block(x,at,.06,w+.22,.12,.2);
  if (!door) m.set(cedar).block(x,at+.06,.068,.054,top-at,.062);
}

/** Angular mosaics punctuate the plaster roof comb. */
function comb(m: Mesher,w: number,d: number,h: number,rich: boolean): void {
  m.set(ochreDark).block(0,h-.17,0,w+.3,.23,d+.31);
  m.set(plaster).block(0,h+.06,0,w+.57,.21,d+.55);
  m.set(cedar).block(0,h+.27,0,w-.18,.036,d-.19);
  for (let j=0;j<4;j++) {
    const span=j%2?d:w;
    m.push().turn(j*Math.PI/2).move(0,h+.27,(j%2?w:d)*.5-.07);
    m.set(malachite).block(0,0,0,span-.05,.31,.21);
    const teeth=Math.max(2,Math.round(span/.95));
    for (let i=0;i<teeth;i++) {
      const x=span*((i+.5)/teeth-.5);
      m.set(i%2?plaster:ivory).block(x,.08,.04,.45,.46,.26);
      m.set(clay).block(x,.21,.19,.19,.18,.07);
      if (rich) m.set(amber).block(x,.54,.04,.26,.22,.17);
    }
    m.pop();
  }
}

const ochreDark=lin(0x894024);
function finials(m: Mesher,w: number,d: number,y: number): void {
  for (const a of [-1,1]) for (const b of [-1,1]) {
    const x=a*(w*.5+.21),z=b*(d*.5+.19);
    m.set(amber).beam([x*.76,y+.3,z*.7],[x,y,z],.155);
    m.beam([x,y,z],[x+a*.24,y+.53,z+b*.23],.152);
    m.cyl(x+a*.24,z+b*.23,y+.5,y+.88,.105,.012,5);
  }
}

/** Unbroken thatch slopes and projecting bindings on highland roofs. In Angkor
 * each overlapping roof has a second, narrower tile ridge and upturned terminals. */
function roof(m: Mesher,n: CourtNation,w: number,d: number,h: number,rich: boolean): number {
  if (n==='mexica') {
    comb(m,w,d,h,rich);
    return h+(rich ? 1.03 : .81);
  }
  const rise=Math.min(2.31,d*(n==='inca'?.55:.38));
  if (n==='inca') {
    gableRoof(m,0,0,w,d,h,rise,.26,true,rush,ochreDark,ashlar,.19,8,'thatch');
    for (let i=-1;i<=1;i++) {
      const x=i*(w*.5-.15);
      for (const sign of [-1,1]) {
        m.set(bark).beam([x,h+rise+.16,0],[x,h+.051,sign*(d*.5+.28)],.123);
        m.set(rope).beam([x,h+rise+.31,0],[x,h+rise+.08,sign*.47],.13);
      }
    }
    m.set(cedar).block(0,h+rise+.12,0,w+.87,.22,.23);
  } else {
    gableRoof(m,0,0,w,d,h,rise,.31,true,clay,crimson,sandstone,.19,Math.ceil(w*2.1),'tile');
    finials(m,w,d,h-.01);
    const upper=rich ? .43 : .24;
    gableRoof(m,0,0,w*.71,d*.68,h+rise*.46,rise*.54+upper,.19,true,crimson,amber,clay,.17,Math.ceil(w*1.75),'tile');
    m.set(amber).block(0,h+rise+upper+.04,0,w*.71+.58,.17,.2);
    for (const sign of [-1,1]) m.set(amber).beam([sign*w*.355,h+rise+upper+.12,0],[sign*(w*.355+.39),h+rise+upper+.57,0],.17);
    return h+rise+upper+.2;
  }
  return h+rise+.24;
}

/** A chamber with true side and rear openings, framed doors and a national roof. */
export function chamber(m: Mesher,n: CourtNation,x: number,z: number,w: number,d: number,h: number,rich: boolean): number {
  m.push().move(x,0,z);
  const material=wall(n);
  m.body(-w/2,-d/2,w/2,d/2,h);
  m.set(tone(material,.63)).block(0,0,0,w+.22,.31,d+.22);
  m.set(material).block(0,.3,0,w,h-.3,d);
  m.player(.88).block(0,h-.4,0,w+.07,.2,d+.07);
  m.set(frieze(n)).block(0,h-.53,0,w+.06,.093,d+.06);
  for (let i=0;i<4;i++) {
    m.push().turn(i*Math.PI/2).move(0,0,(i%2 ? w : d)/2);
    const span=i%2?d:w,bays=span>4.35 ? 3 : i===0 ? 1 : span>2.6 ? 2 : 1;
    for(let j=0;j<bays;j++) {
      const door=i===0&&j===Math.floor(bays/2);
      opening(m,n,span*((j+.5)/bays-.5),Math.min(span/bays*.57,door?1.53:.72),h,door);
    }
    for (const side of [-1,1]) {
      const u=side*(span/2-.179);
      m.set(n==='inca'?tone(ashlar,.8):n==='mexica'?clay:crimson).block(u,.27,.028,.26,h-.55,.147);
      if (rich) {
        m.set(amber).block(u,.29,.04,.33,.15,.17);
        m.set(ivory).block(u,h-.65,.04,.32,.14,.17);
      }
    }
    m.pop();
  }
  const peak=roof(m,n,w,d,h,rich);
  m.pop();
  return peak;
}

/** The four main faces of a corbelled sandstone sanctuary repeat at every step. */
export function prasat(m: Mesher, x: number, z: number, base: number, r: number): void {
  m.push().move(x,base,z);
  const colors=[sandstone,ochreDark,sandstone,rope];
  for (let j=0;j<4;j++) {
    const y=j*r*.69,b=r*(1-.164*j);
    m.set(colors[j]!).frustum(0,0,y,y+r*.67,b*2,b*2,b*1.52,b*1.52);
    m.set(tone(sandstone,1.2)).block(0,y+r*.54,0,b*1.91,r*.17,b*1.91);
    for (let i=0;i<4;i++) {
      m.turn(Math.PI/2);
      m.set(amber).frustum(0,b*.93,y,y+r*.42,b*.72,r*.32,b*.26,.14);
      m.set(ochreDark).block(0,y+.03,b*1.062,b*.21,r*.23,.11);
      m.set(amber).cyl(b*.81,b*.81,y+r*.43,y+.88*r,b*.126,.036,5);
    }
  }
  m.set(amber).cyl(0,0,r*2.72,r*3.24,r*.41,r*.21,8);
  m.cyl(0,0,r*3.24,r*3.91,r*.21,.018,8);
  m.pop();
}

export function sun(m: Mesher,x: number,y: number,z: number,r: number): void {
  disc(m,x,y,z,r,amber);
  for (let i=0;i<12;i++) {
    const a=i*Math.PI/6;
    m.set(amber).beam([x+r*.97*Math.sin(a),y+r*.97*Math.cos(a),z+.04],
      [x+r*1.42*Math.sin(a),y+r*1.42*Math.cos(a),z+.04],.147);
  }
}

/** Raised stores stand on a dark stone drum. Door stones, shallow steps and the
 * thatch collar break up the conical roof. */
export function store(m: Mesher,x: number,z: number,r: number,h: number): void {
  m.push().move(x,0,z);
  m.body(-r,-r,r,r,h);
  m.set(ashlar).cyl(0,0,0,h,r,.9*r,12);
  m.set(tone(ashlar,.69)).cyl(0,0,0,.36,1.05*r,1.04*r,12);
  m.player().cyl(0,0,h-.58,h-.27,.945*r,.942*r,12,false);
  for (let i=0;i<12;i++) {
    m.push().turn(i*Math.PI/6);
    m.set(bark).block(0,h-.85,r*.898,.168,.91,.15);
    if (i%3===1) m.set(dark).block(0,h-1.37,r*.906,.29,.41,.1);
    m.pop();
  }
  m.set(ochreDark).cyl(0,0,h,h+.22,1.16*r,1.09*r,12);
  for (let i=0;i<4;i++) {
    const a=(1.16-i*.257)*r;
    m.set(tone(rush,.86+.12*(i%2))).cyl(0,0,h+.18+i*r*.247,h+.18+(i+1)*r*.247,a,a-.318*r,12,false);
  }
  m.set(bark).cyl(0,0,h+r*1.103,h+r*1.36,.135*r,.094*r,7);
  m.move(0,.43,r*.99);
  opening(m,'inca',0,r*.68,h*.77,true);
  for (let i=0;i<2;i++) m.set(ashlar).block(0,.19*i-.39,.38-.23*i,.93-.08*i,.216,.27);
  m.pop();
}

export function ceremonial(m: Mesher, n: CourtNation,w: number,d: number,level: number,temple: boolean,rich: boolean, stage=0): void {
  const count=stage ? 2+stage : temple?5:2+Math.floor(level/2);
  const dy=stage ? .68+.102*stage : temple ? .85 : n==='inca' ? .45 : .59;
  const inset=stage ? 2.44/count : temple ? .478 : .48;
  const top=platform(m,n,w-.59,d-.81,count,dy,inset);
  const span=w-.59-2*inset*(count-1);
  m.push().move(0,top,-.45);
  if (temple && n==='mexica') {
    for (const side of [-1,1] as const) {
      const x=side*1.11;
      const h=chamber(m,n,x,0,1.55,2.33,2.39,rich);
      m.set(side<0?jade:clay).block(x,h-.14,0,1.81,.7,1.54);
      m.set(ivory).block(x,h+.56,0,2.02,.19,1.77);
      if (!stage || stage >= 2) fire(m,x,0,1.82,.64);
      if (stage>=3) {
        m.set(amber).block(x,h+.75,0,1.84,.15,1.65);
        for (const u of [-.62,0,.62]) m.set(side<0?jade:clay).block(x+u,h+.9,0,.4,.4,.91);
      }
      if (stage>=4) {
        m.set(amber).cyl(x,0,h+1.2,h+1.88,.19,.09,7);
        fire(m,x,h+1.8,0,.61);
      }
      if (stage===5) sun(m,x,h+.84,.97,.536);
    }
  } else if (temple && n==='khmer') {
    const h=chamber(m,n,0,-.37,3.35,2.61,2.28,rich);
    prasat(m,0,-.37,h-1.12,1.04);
    for (const sign of [-1,1]) {
      m.set(sandstone).block(sign*1.45,0,1.51,.94,1.54,.93);
      prasat(m,sign*1.45,1.51,1.54,.46);
    }
  } else {
    const dw=temple ? 2.59 : 4.24;
    const h=chamber(m,n,0,-.43,span*.628,dw,temple?2.62:2.64+level*.251,rich);
    if (n==='inca') {
      sun(m,0,h+.46,-.43,temple ? .71 : 1.04);
      if (temple) {
        for(const side of [-1,1]) fire(m,side*1.42,0,1.37,.78);
      } else {
        for(const side of [-1,1]) {
          store(m,side*(span*.5-.96),1.85,.78,1.85+level*.18);
        }
      }
    } else if (n==='mexica') {
      for(const side of [-1,1]) {
        const x=side*span*.19;
        m.set(clay).block(x,h-.51,-.43,1.41,.97,1.46);
        m.set(jade).block(x,h+.46,-.43,1.69,.21,1.79);
        fire(m,x,h+.67,-.43,.74);
      }
      disc(m,0,h-.47,1.95,.75,malachite);
    } else {
      prasat(m,0,-.43,h-1.65,1.21);
      for (const a of [-1,1]) {
        const x=a*(span*.5-.9);
        m.set(sandstone).block(x,0,1.31,1.29,2.48,1.32);
        prasat(m,x,1.31,2.48,.65);
      }
    }
    if (!temple) {
      // Projecting entrance gallery and a maintained ceremonial approach.
      const x=span*.275;
      for (const a of [-1,1]) for (const b of [.46,1]) {
        const px=a*b*x;
        m.set(n==='inca' ? bark : wall(n)).cyl(px,2.63,0,2.31,.169,.147,8);
        m.set(frieze(n)).block(px,2.14,2.63,.42,.25,.43);
      }
      m.set(frieze(n)).block(0,2.39,2.32,x*2+.48,.18,1.36);
      const pitch=(x*2+.28)/9;
      for (let i=0;i<9;i++) {
        const pigment=n==='inca'?crimson:n==='mexica'?jade:clay;
        m.set(i%2?amber:pigment).block((i-4)*pitch,2.57,2.32,pitch-.005,.105,1.26);
      }
    }
  }
  m.pop();
  for (const sign of [-1,1] as const) {
    // Carved threshold markers at the foot of the stairs.
    const end=sign*((w-.59)*.135+.115);
    m.push().move(end,.54,(d-.81)/2+.08);
    if (n==='mexica') {
      m.set(jade).block(0,0,0,.55,.41,.58);
      m.set(ivory).block(0,.16,.29,.49,.18,.061);
      for(const side of [-1,1]) m.set(dark).block(side*.15,.21,.33,.086,.095,.06);
      m.set(clay).frustum(0,0,.4,.65,.62,.53,.43,.25);
    } else if (n==='inca') {
      m.set(ashlar).frustum(0,0,0,.61,.59,.59,.48,.44);
      m.set(crimson).block(0,.58,0,.63,.16,.54);
      m.set(amber).block(0,.74,0,.38,.17,.31);
    } else {
      m.set(sandstone).cyl(0,0,0,.49,.33,.19,7);
      m.set(amber).cyl(0,0,.47,.71,.185,.29,7);
      m.set(amber).cyl(0,0,.71,1.23,.29,.028,7);
    }
    m.pop();
    const x=sign*(w/2-.87);
    if (sign===-1||rich) standard(m,x,d*.358,top+3.02+level*.29,temple?1.16:1.82,-sign as 1|-1);
    else fire(m,x,dy+.08,d*.358,.84);
  }
}
