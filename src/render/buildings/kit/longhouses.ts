import type { BuildingTypeId } from '../../../data/buildings';
import { lin } from '../../world/palette';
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
function lodge(m: Mesher, w: number, d: number, height: number, bays: number, formal=false): void {
  const rise = Math.min(w*.42,2.47);
  const y=height, crown=y+rise;
  m.body(-w/2,-d/2,w/2,d/2,crown);
  m.set(cedar).block(0,.06,0,w,y-.06,d);
  const arc = (i: number,z: number): P3 => [(.5*w+.11)*Math.cos(i*Math.PI/8),y+rise*Math.sin(i*Math.PI/8),z];
  for (let i=0;i<8;i++) {
    for (let j=0;j<bays;j++) {
      const z0=(d+.34)*(j/bays-.5),z1=z0+(d+.34)/bays;
      m.set(panels[1+(i+j)%3]!).quad(arc(i,z0),arc(i,z1),arc(i+1,z1),arc(i+1,z0),[0,1,0]);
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
  const vents=d>=6 ? 2 : 1;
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

function herbBeds(m: Mesher,x: number): void {
  for (let i=0;i<3;i++) {
    const z=i*1.87-1.6;
    m.set(bark).block(x,.08,z,1.45,.28,1.7);
    m.set(dark).block(x,.35,z,1.31,.07,1.54);
    for (let k=0;k<4;k++) {
      const px=x+.58*(k%2)-.29, pz=z+.72*Math.floor(k/2)-.36;
      m.set(leaf).cyl(px,pz,.4,.76,.19,.32,5);
      m.set(i%2?ivory:violet).cyl(px,pz,.72,.91,.16,.09,5);
    }
  }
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

function circle(m: Mesher, w: number, d: number, level: number, grand: boolean): void {
  const front=d*.28;
  m.push().move(0,0,-d*.18);
  lodge(m,w*(grand?.43:.54),d*.54,2.65+level*.19,6+level,true);
  m.pop();
  for (const side of [-1,1] as const) {
    for (let j=0;j<=level;j++) {
      const x=side*w*.39,z=d*(.12-.109*j), h=2.7+.19*j;
      m.set(bark).cyl(x,z,.07,h,.23,.18,7);
      m.player().cyl(x,z,h-.84,h-.31,.206,.204,7);
      m.set(ivory).cyl(x,z,h-.3,h-.18,.215,.215,7);
    }
    if (grand) {
      m.push().move(side*w*.352,0,-d*.23).turn(-side*Math.PI/2);
      lodge(m,d*.26,w*.21,2.42,4);
      m.pop();
    }
    standard(m,side*w*.411,d*.343,4.22+level*.42,1.69,-side as 1|-1);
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

export function woodland(m: Mesher,s: Style,t: BuildingTypeId,w: number,d: number,level: number): void {
  pad(m,w,d,earth);
  if (t==='town_hall'||t==='castra') {
    circle(m,w,d,t==='castra'?5:level,t==='castra');
    return;
  }
  if (t==='house') {
    lodge(m,w*.71,d*.81,2.06+s.era*.075,5);
    basket(m,-1.37,.08,1.39,.33,amber);
    m.set(slate).cyl(2.04,1.34,.08,.34,.34,.28,7);
    flame(m,2.04,.33,1.34,.52);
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
  const width=small?.55*w:tools?.72*w:.49*w;
  const length=tools?d*.335:small?d*.68:d*.57;
  m.push().move(small?-.84:0,0,tools?-d*.28:-d*.144);
  lodge(m,width,length,2.33+s.era*.13,small||tools?4:7,t==='university');
  m.pop();
  if (small) {
    for (let i=0;i<6;i++) {
      const x=1.22+(i%3)*.55,z=1.21,h=.31+Math.floor(i/3)*.47;
      m.set(bark).rod([x,h,-2.26],[x,h,z],.252,8);
      m.set(rope).rod([x,h,z],[x,h,z+.033],.211,8);
    }
    rack(m,1.24,2.36,false);
    basket(m,-2.2,.08,2.11,.35,amber);
    standard(m,2.54,-1.79,2.8,1.04,-1);
  } else if (tools) workyard(m,s);
  else if (healing) {
    for (const x of [-3.31,3.31]) herbBeds(m,x);
    rack(m,-2.55,3.43,true);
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
