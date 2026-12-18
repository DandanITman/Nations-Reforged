import type { BuildingTypeId } from '../../../data/buildings';
import { lin } from '../../world/palette';
import { BASKET, FINISHED, MAPLE } from '../woodlandProjects';
import { flame } from './life';
import type { Mesher, P3 } from './Mesher';
import { amber, bark, basket, cedar, clay, dark, disc, ivory, leaf, rail, rope, slate, stall, standard, workyard } from './nativeCraft';
import { pad, patch } from './parts';
import type { Style } from './style';

const violet = lin(0x664388), mat = lin(0xad7745), earth = lin(0x916238);
const panels = [lin(0x96592f),lin(0xae7040),lin(0xb48151),lin(0xbb8d5c)];

/** The wampum design is visible on the front even when the roof hides the door. */
function belt(m: Mesher, w: number): void {
  m.set(violet).block(0,0,0,w,.54,.11);
  m.set(ivory).block(0,.23,.066,w,.09,.048);
  for (let i=-2;i<=2;i++) m.block(i*w*.18,.135,.092,.098*w,.28,.052);
}

/** Bent saplings span individual bark sheets. Vent covers stand clear of the
 * ribbed crown so the smoke comes from under the boards. */
export function lodge(m: Mesher, w: number, d: number, height: number, bays: number, trim: 'plain' | 'formal' | 'extended' = 'plain'): void {
  const formal=trim!=='plain', extended=trim==='extended';
  const rise = Math.min(w*.42,2.47);
  const y=height, crown=y+rise;
  m.body(-w/2,-d/2,w/2,d/2,crown);
  m.set(cedar).block(0,.06,0,w,y-.06,d);
  const arc = (i: number,z: number): P3 => [(.5*w+.11)*Math.cos(i*Math.PI/8),y+rise*Math.sin(i*Math.PI/8),z];
  for (let i=0;i<8;i++) {
    for (let j=0;j<bays;j++) {
      const z0=(d+.34)*(j/bays-.5),z1=z0+(d+.34)/bays;
      const band=extended && (j===0 || j===bays-1);
      m.set(band ? (i%3===2?ivory:violet) : panels[1+(i+j)%3]!).quad(arc(i,z0),arc(i,z1),arc(i+1,z1),arc(i+1,z0),[0,1,0]);
    }
    for (const side of [-1,1]) {
      const z=side*d*.5;
      m.set(panels[i%2]!).tri(arc(i,z),arc(i+1,z),[0,y-.04,z],[0,0,side]);
    }
  }
  for (let k=0;k<=bays;k++) {
    const z=(d+.34)*(k/bays-.5);
    for (let j=0;j<8;j++) m.set(k%3===0 ? bark : cedar).beam(arc(j,z),arc(j+1,z),.135);
  }
  for (const side of [-1,1]) {
    const x=side*(w*.5+.025);
    for (let j=0;j<bays;j++) {
      const z=d*((j+.5)/bays-.5);
      m.set(panels[j%2]!).block(x,.14,z,.09,y-.17,d/bays-.04);
    }
    for (let k=0;k<=bays;k++) {
      const z=d*(k/bays-.5);
      m.set(bark).block(x,.05,z,.23,y+.08,.15);
      for (const h of [.47,y-.47]) m.set(rope).block(x,h,z,.26,.13,.19);
    }
    for (const h of [.42,y-.53]) m.set(cedar).block(x*1.012,h,0,.22,.13,d+.27);
    for (const j of [1,2,3]) {
      const a=arc(side>0 ? j : 8-j,0);
      m.set(rope).block(a[0],a[1]+.02,0,.07,.075,d+.51);
    }
    m.push().turn(side>0 ? 0 : Math.PI).move(0,0,d*.5);
    const wide=Math.min(w*.42,1.73);
    m.set(dark).block(0,.08,.04,wide,y-.27,.12);
    for (const k of [-1,1]) {
      m.set(bark).block(k*wide*.53,.07,.105,.16,y-.08,.24);
      m.set(rope).block(k*wide*.53,y-.43,.12,.19,.12,.26);
      m.set(cedar).beam([k*(w*.5-.08),y-.02,.07],[0,crown-.03,.07],.126);
      if (formal && w>4) {
        const px=k*w*.35;
        m.player(.82).block(px,y-1.78,.09,.64,1.34,.08);
        for (const h of [y-1.46,y-1.07]) for (const s of [-1,1]) {
          m.set(ivory).beam([px,h,.15],[px+s*.23,h+.21,.15],.095);
        }
      }
    }
    m.set(bark).block(0,y-.23,.16,wide+.53,.21,.3);
    m.player().block(0,y-.36,.09,w*.96,.2,.09);
    m.move(0,y+.09,.15);
    belt(m,w*.65);
    m.pop();
  }
  const vents=d>=6 || extended ? 2 : 1;
  for (let i=0;i<vents;i++) {
    const z=(i-(vents-1)*.5)*d*.46;
    m.set(dark).block(0,crown-.16,z,.61,.26,.7);
    for (const a of [-1,1]) m.set(bark).block(a*.28,crown+.08,z,.09,.24,.58);
    m.set(mat).block(.11,crown+.28,z,.89,.13,.83);
    m.vent(-.23,crown+.42,z);
  }
  if (formal) {
    m.set(bark).block(0,crown+.025,0,.22,.17,d+.84);
    for (const sign of [-1,1]) {
      m.player().block(0,crown+.14,sign*(d/2+.1),.26,.35,.28);
      m.set(ivory).block(0,crown+.46,sign*(d/2+.1),.3,.12,.3);
    }
  }
}

/** The back wall stays put as the builders raise and then cover two new bays. */
function longhouse(m: Mesher,s: Style,stage: number): void {
  const bays=3+Math.floor(stage/2), length=bays*.8;
  const y=2.06+s.era*.075;
  m.push().move(-2+length/2,0,-.24).turn(Math.PI/2);
  lodge(m,2.59,length,y,bays,stage===FINISHED?'extended':'plain');
  if (stage===1 || stage===3) {
    const z=length/2+.8;
    for (const side of [-1,1]) {
      const x=side*1.3;
      m.set(mat).cyl(x,z,.08,y+.1,.115,.09,6);
      m.set(rope).block(x,y-.31,z,.24,.15,.24);
      m.set(cedar).beam([x,y,z],[x,y,z-.8],.14);
      m.beam([x,y,z],[x*.62,y+.84,z],.15);
      m.beam([x*.62,y+.84,z],[0,y+1.09,z],.15);
    }
    m.set(rope).beam([0,y+1.09,z],[0,y+1.09,z-.8],.12);
  }
  m.pop();
  basket(m,-1.63,.08,1.53,.33,amber);
  m.set(slate).cyl(1.72,1.53,.08,.34,.34,.28,7);
  flame(m,1.72,.33,1.53,.52);
}

function herbBeds(m: Mesher,x: number,stage: number): void {
  for (let i=0;i<3;i++) {
    const z=i*1.87-3.18;
    m.set(bark).block(x,.08,z,1.45,.28,1.7);
    m.set(dark).block(x,.35,z,1.31,.07,1.54);
    if (stage<=i+1) continue;
    for (let k=0;k<4;k++) {
      const px=x+.58*(k%2)-.29, pz=z+.72*Math.floor(k/2)-.36;
      const h=.98+.18*((i+k)%2);
      m.set(leaf).cyl(px,pz,.4,h,.19,.39,6);
      if (stage===FINISHED) {
        m.set(i%2?ivory:violet).cyl(px,pz,h-.06,h+.2,.19,.28,5);
        m.set(amber).cyl(px,pz,h+.2,h+.25,.115,.08,5);
      }
    }
  }
}

/** A tapped maple, sap bucket and a steaming kettle over the lodge fire. */
function sugarCamp(m: Mesher): void {
  const x=1.86;
  m.set(bark).cyl(x,-1.78,.08,4.18,.29,.12,7);
  for (let i=0;i<5;i++) {
    const a=i*1.57, h=i===4?4.23:3.07+.24*i;
    const cx=x+Math.cos(a)*(i===4?0:.44), cz=-1.78+Math.sin(a)*.53;
    m.set(bark).rod([x,2.03,-1.78],[cx,h,cz],.09);
    m.set(i%2?amber:clay).cyl(cx,cz,h-.54,h,.2,.65,7,false);
    m.dome(cx,cz,h,.65,.71,7,2);
  }
  m.set(rope).block(x,1.6,-1.39,.12,.12,.5);
  for (const side of [-1,1]) m.set(bark).beam([x,1.65,-1.18],[x+side*.29,1.46,-1.18],.05);
  m.set(slate).cyl(x,-1.18,.83,1.48,.24,.34,7);
  m.set(amber).cyl(x,-1.18,1.48,1.51,.27,.27,7);
  m.set(slate).cyl(x,1.14,.08,.28,.76,.62,9);
  flame(m,x,.28,1.14,.88);
  for (const side of [-1,1]) {
    m.set(bark).block(x+side*.85,.08,1.14,.14,2.31,.14);
    m.set(rope).beam([x,2.24,1.14],[x+side*.63,1.39,1.14],.07);
  }
  m.set(cedar).block(x,2.23,1.14,2.03,.15,.15);
  m.set(dark).cyl(x,1.14,.77,1.42,.4,.72,9);
  m.set(amber).cyl(x,1.14,1.42,1.45,.61,.61,9);
  m.vent(x,1.5,1.14);
}

/** Cross rails support stretched hide panels or drying bundles. */
function rack(m: Mesher,x: number,z: number, herbs: boolean): void {
  m.push().move(x,0,z);
  for (const u of [-1,1]) m.set(cedar).block(u,.08,0,.16,2.32,.16);
  m.set(bark).block(0,2.04,0,2.35,.15,.2);
  m.block(0,.61,0,2.35,.13,.2);
  for(let i=0;i<4;i++) {
    const px=i*.48-.72;
    m.set(rope).block(px,1.56,.11,.054,.63,.045);
    if (herbs) m.set(leaf).cyl(px,.16,.92,1.82,.21,.06,5);
    else m.set(i%2 ? mat : rope).frustum(px,.1,.77,1.94,.34,.13,.46,.14);
  }
  m.pop();
}

/** Open-sided guard platforms overlook the council fire. Each opening faces
 * out from the deck and releases its arrow clear of the overhanging eaves. */
function lookout(m: Mesher,x: number,z: number): void {
  m.push().move(x,0,z);
  m.body(-1.42,-1.42,1.42,1.42,6.64);
  m.set(cedar).block(0,3.42,0,2.82,.22,2.82,true);
  for (let i=0;i<4;i++) {
    m.turn(Math.PI/2);
    m.set(bark).cyl(1.11,1.11,.08,5.72,.22,.17,7);
    for (const h of [.55,3.12,5.26]) m.set(rope).cyl(1.11,1.11,h,h+.17,.23,.23,7,false);
    m.set(cedar).beam([-1.11,.71,1.11],[1.11,3.12,1.11],.22);
    m.set(bark).block(0,3.64,1.24,2.42,.89,.19);
    m.player().block(0,3.77,1.35,2.44,.34,.07);
    m.set(ivory).block(0,4.12,1.35,2.44,.09,.07);
    m.set(mat).block(0,4.52,1.23,2.62,.12,.33);
    m.arrowPort(0,5.1,1.68);
  }
  m.set(bark).block(0,5.58,0,3.21,.19,3.21,true);
  m.set(mat).frustum(0,0,5.77,6.64,3.22,3.22,.48,.48);
  m.set(cedar).block(0,6.64,0,.55,.17,.55);
  m.pop();
}

function circle(m: Mesher, w: number, d: number, level: number, grand: boolean): void {
  const front=d*.28;
  m.push().move(0,0,-d*.18);
  lodge(m,w*(grand?.43:.54),d*.54,2.65+level*.19,6+level,'formal');
  m.pop();
  for (const side of [-1,1] as const) {
    for (let j=0;j<=level;j++) {
      const x=side*w*(grand?.255:.39),z=d*(.12-.109*j), h=2.7+.19*j;
      m.set(bark).cyl(x,z,.07,h,.23,.18,7);
      m.player().cyl(x,z,h-.84,h-.31,.206,.204,7);
      m.set(ivory).cyl(x,z,h-.3,h-.18,.215,.215,7);
    }
    if (grand) {
      for (const z of [-4.9,4.9]) lookout(m,side*6,z);
      m.push().move(side*7.35,0,0).turn(Math.PI/2);
      for (let i=-7;i<=7;i++) {
        const h=2.48+.14*(i%2);
        m.set(cedar).cyl(i*.43,0,.08,h,.24,.21,6);
        m.set(mat).cyl(i*.43,0,h,h+.36,.21,.02,6);
      }
      m.set(bark).block(0,1.67,0,6.77,.24,.56);
      m.pop();
    }
    standard(m,side*w*(grand?.246:.411),d*.343,4.22+level*.42,1.69,-side as 1|-1);
  }
  // A ring of log benches around the council fire, open toward the entrance.
  m.push().move(0,0,front);
  m.set(mat).cyl(0,0,.076,.15,2.56,2.45,20);
  for (let i=0;i<10;i++) {
    m.turn(Math.PI/5);
    m.set(slate).cyl(0,.79,.14,.43,.27,.19,6);
    if (i%5===4) continue;
    m.set(cedar).rod([-.61,.49,2.11],[.61,.49,2.11],.211);
    for (const x of [-.41,.41]) m.set(bark).block(x,.13,2.1,.19,.24,.39);
  }
  for (const side of [-1,1]) m.set(bark).rod([-.55,.31,side*.49],[.55,.37,-side*.49],.15);
  flame(m,0,.33,0,grand?1.54:1.17);
  m.vent(0,1.5,0);
  m.pop();
}

export function woodland(m: Mesher,s: Style,t: BuildingTypeId,w: number,d: number,variant: number): void {
  pad(m,w,d,earth);
  if (t==='town_hall'||t==='castra') {
    circle(m,w,d,t==='castra'?5:variant,t==='castra');
    return;
  }
  if (t==='house') {
    longhouse(m,s,variant);
    return;
  }
  if (t==='market') {
    patch(m,-1.2,-4.9,1.2,4.9,mat);
    for (const side of [-1,1]) {
      m.push().move(side*2.94,0,0).turn(-side*Math.PI/2);
      stall(m,-2,0,3.61,violet,clay);
      stall(m,2,0,3.61,cedar,leaf);
      m.pop();
    }
    standard(m,-2.6,4.45,4.5,1.86);
    return;
  }
  const small=t==='woodcutter', tools=t==='forge', healing=t==='temple';
  const width=small?.52*w:tools?.72*w:.49*w;
  const length=tools?d*.335:small?d*.64:d*.57;
  m.push().move(small?-.99:0,0,tools?-d*.28:small?-.72:-d*.144);
  lodge(m,width,length,2.33+s.era*.13,small||tools?4:7,t==='university'?'formal':'plain');
  m.pop();
  if (small) {
    // Keep a smaller stack of timber at both specialized lodges.
    const start=variant===MAPLE?-.75:-2.26, z=variant===MAPLE?.16:variant===BASKET?-.36:1.21;
    for (let i=0;i<(variant?3:6);i++) {
      const x=1.22+(i%3)*.55,h=.31+Math.floor(i/3)*.47;
      m.set(bark).rod([x,h,start],[x,h,z],.252,8);
      m.set(rope).rod([x,h,z],[x,h,z+.033],.211,8);
    }
    if (variant===MAPLE) sugarCamp(m);
    else if (variant===BASKET) {
      stall(m,1.85,1.32,2.04,violet,amber);
      for (let i=0;i<2;i++) basket(m,-.04+i*.76,.08,2.4,.36,i===1?ivory:violet);
    } else rack(m,1.24,2.36,false);
    basket(m,-2.2,.08,2.11,.35,amber);
    if (variant!==MAPLE) standard(m,2.54,-1.79,2.8,1.04,-1);
  } else if (tools) workyard(m,s);
  else if (healing) {
    if (variant) for (const x of [-3.31,3.31]) herbBeds(m,x,variant);
    if (variant===FINISHED) rack(m,-2.55,3.43,true);
    m.set(slate).cyl(2.56,3.15,.09,.55,.7,.58,8);
    flame(m,2.56,.54,3.15,.79);
  } else if (t==='barracks') {
    for (const side of [-1,1]) {
      const x=side*3.83;
      rail(m,x,2.78,2.38,4);
      m.set(cedar).block(x,.08,2.6,.18,2.17,.18);
      disc(m,x,1.58,2.68,.77,violet);
      for (let i=0;i<6;i++) m.set(bark).cyl(side*5.04,i*.88-3.53,.06,2.23,.16,.11,5);
    }
  } else {
    rack(m,2.36,3.39,t==='library');
    for (const side of [-1,1]) {
      m.set(cedar).block(-2.42+side,.08,3.45,.21,.63,.81);
      m.set(mat).block(-2.42+side,.69,3.45,1.42,.19,1.05);
      basket(m,-2.42+side,.88,3.45,.36,rope);
    }
    if (t==='university') {
      for (const x of [-3.63,3.63]) {
        m.push().move(x,0,-1.12);
        lodge(m,1.92,5.17,1.72,5);
        m.pop();
      }
    }
  }
  if (!small) standard(m,w*.42,d*.32,3.36+s.era*.29,1.37,-1);
}
