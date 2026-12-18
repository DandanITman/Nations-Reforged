import { lin, type RGB } from '../../world/palette';
import type { ServiceLook } from '../serviceLooks';
import { lodge } from './longhouses';
import { Mesher } from './Mesher';
import { fire, disc, standard, basket, bark, amber, cedar, dark, ivory, jade, leaf, rope, clay, slate } from './nativeCraft';
import { nativeField } from './nativeFields';
import { warriorMask } from './nativeModels';
import { ceremonial, chamber, sun } from './nativeStone';
import { pad, PAD_Y as G } from './parts';

import type { Style } from './style';

const violet = lin(0x764696), crimson = lin(0xb72a26), evergreen = lin(0x20644c);
const sides = [-1,1] as const;

/** Wind moves each branch with the same weight as the attached needles. */
function pine(m: Mesher, x: number, z: number, h: number): void {
  m.push().move(x,0,z);
  m.set(bark).cyl(0,0,G,h*.83,.34,.126,8);
  for (let i=0; i<5; ++i) {
    m.turn(2*Math.PI/5);
    m.set(cedar).beam([0,.72,.14],[0,.12,.84],.18);
  }
  for (let i=0; i<5; ++i) m.set(i%2?ivory:violet).cyl(0,0,1.01+i*.16,1.17+i*.16,.34,.34,8,false);
  m.sway=(_,y)=>Math.max(0,y-2)*.078;
  for (let i=0; i<4; ++i) {
    const r=1.11-.143*i, y=h*(.37+i*.132);
    m.turn(.51);
    m.set(i%2?leaf:evergreen).cyl(0,0,y,y+h*.245,r,.055,9);
    for (let j=0; j<5; j++) {
      m.turn(2*Math.PI/5);
      m.cyl(0,.71*r,y-.24,y+h*.112,r*.45,.09,6,false);
    }
  }
  m.sway=null;
  m.pop();
}

/** Two open workshops joined along the front of the bark dwelling. */
function wing(m: Mesher, kind: string): void {
  const color = kind==='ha_medicine'?evergreen:kind==='ha_elders'?violet:kind==='ha_craft'?amber:crimson;
  for (const side of sides) {
    m.set(bark).block(side*.87,G,0,.122,1.69,.13);
    m.set(rope).block(side*.87,1.47,0,.16,.17,.18);
  }
  m.set(cedar).block(0,1.71,0,1.94,.126,.184);
  for (let i=-2; i<=2; ++i) {
    const h=1.96-.09*Math.abs(i);
    m.set(i===0?ivory:color).slab([(i-.5)*.41,h+.41,-1.01],[(i+.5)*.41,h+.41,-1.01],
      [(i+.5)*.41,h,.32],[(i-.5)*.41,h,.32],.069,[0,1,0]);
    m.block(i*.41,h-.18,.28,.392,.18,.082);
  }
  if (kind==='ha_family') {
    for (let i=0;i<3;i++) {
      const y=.28+.4*i;
      m.set(i===1 ? ivory : crimson).rod([-.8,y,-.22],[-.07,y,-.22],.21,8);
      m.set(rope).rod([-.52,y,-.22],[-.42,y,-.22],.235,8,false);
    }
    fire(m,.39,G,-.16,.55);
  } else if (kind==='ha_medicine') {
    m.set(slate).cyl(0,0,G,.63,.36,.62,8);
    m.set(leaf).cyl(0,0,.63,.86,.53,.35,7);
    m.set(ivory).rod([.12,.71,0],[.55,1.48,-.04],.126,7);
    for (let i=0;i<6;i++) {
      m.turn(Math.PI/3);
      m.set(i%2?violet:amber).dome(0,.364,.78,.16,.22,6,2);
    }
  } else if (kind==='ha_craft') {
    basket(m,0,G,-.11,.62,amber);
    for (const y of [.33,.52]) m.set(violet).cyl(0,-.11,y,y+.1,.61,.623,9,false);
    for (const x of [-.37,.37]) m.set(rope).cyl(x,-.1,.81,1.32,.134,.12,6);
  } else if (kind==='ha_bows') {
    for (let i=0;i<4;i++) {
      const x=-.38+i*.22;
      m.set(cedar).beam([x,.08,0],[x+.33,1.68,0],.071);
      m.set(crimson).beam([x+.26,1.39,0],[x+.32,1.66,0],.131);
    }
    const bend=(i:number)=>[-.7+i*.17,.65+.82*Math.sin(i*Math.PI/8),.27] as const;
    for (let i=0;i<8;++i) m.set(amber).beam(bend(i),bend(i+1),.092);
    m.set(ivory).beam(bend(0),bend(8),.04);
  } else if (kind==='ha_elders') {
    for (const x of [-.55,.55]) {
      m.set(cedar).block(x,G,-.23,.44,.45,.65);
      m.set(violet).block(x,.53,-.23,.46,.12,.71);
      m.set(ivory).block(x,.63,-.55,.49,.59,.15);
    }
    fire(m,0,G,.03,.48);
  } else {
    for (const s of sides) {
      m.set(bark).beam([s*.68,G,-.17],[-s*.57,1.51,-.17],.129);
      m.set(slate).beam([-s*.42,1.34,-.17],[-s*.68,1.6,-.17],.235);
    }
    disc(m,0,.72,.04,.58,crimson);
  }
}

export function westernModel(a: ServiceLook, s: Style, w: number, d: number): Mesher | undefined {
  const m = new Mesher();
  if (a.nation==='haudenosaunee' && a.type==='house') {
    pad(m,w,d,lin(0x916238));
    m.push().move(0,0,-.82).turn(Math.PI/2);
    const extended = a.base>=5;
    lodge(m,1.76,3.62+.1*Math.max(a.base,0),2.28+s.era*.08,extended?6:4,extended?'extended':'plain');
    m.pop();
    for (let i=0; i<Math.min(2,a.additions.length); ++i) {
      m.push().move(i===0?-1.09:1.09,0,1.42);
      wing(m,a.additions[i]!);
      m.pop();
    }
    if (a.additions.length<2) {
      basket(m,1.66,G,1.36,.46,amber);
      fire(m,.61,G,1.21,.68);
    }
  } else if (a.service==='in_village') {
    const rows=a.additions.includes('in_expand') ? 2 : 1;
    m.push().turn(Math.PI);
    nativeField(m,'inca',w,d,0,rows);
    // As the village grows, the next ledge goes from crops to houses.
    for (let i=2-rows; i<2; ++i) {
      const z=2.8+i*2.8, y=1.98+i*.49;
      m.push().move(0,y,z).turn(Math.PI);
      for (let j=0; j<3; ++j) {
        const x=(j-1)*3.77;
        if (j===2 && i===1 && a.additions.includes('in_weave')) {
          m.push().move(x,0,0);
          loom(m,2.71,2.24,crimson);
          m.pop();
          continue;
        }
        chamber(m,'inca',x,0,2.78,1.72,1.61+.21*i,true);
        m.vent(x+.96,2.95+.21*i,0);
        basket(m,x-.99,0,1.02,.31,j%2?amber:leaf);
      }
      m.pop();
    }
    m.pop();
  } else if (a.service==='mx_pyramid') {
    const stage = [5,4,3,2].find(v=>a.additions.includes('mx_stage'+v)) ?? 1;
    pad(m,w,d,lin(0xc6ac86));
    ceremonial(m,'mexica',w,d,stage,true,stage>=2,stage);
  } else return undefined;
  return m;
}

export function loom(m: Mesher,w: number,h: number,col: RGB): void {
  for (const sign of sides) {
    m.set(bark).block(sign*w*.5,0,0,.16,h+.36,.19);
    m.set(cedar).beam([sign*w*.5,.04,-.72],[sign*w*.5,h*.71,0],.13);
  }
  for (const y of [.42,h]) m.set(cedar).rod([-w*.57,y,0],[w*.57,y,0],.115,8);
  m.set(col).block(0,.38,0,w*.87,h-.27,.12);
  for (let i=0; i<7; ++i) {
    const x=w*.117*(i-3);
    m.set(i%2?amber:jade).block(x,.37,.053,w*.105,.21,.085);
    m.set(rope).block(x,.17,0,.074,.27,.09);
  }
  for (const side of sides) {
    m.push().turn(side>0?0:Math.PI);
    for (const sign of sides) for (const q of sides) m.set(amber).beam([0,h*.62+q*.47,.086],[sign*w*.23,h*.62,.086],.092);
    m.set(jade).block(0,h*.62-.155,.13,.296,.31,.11);
    m.pop();
  }
}

function llama(m: Mesher): void {
  for (const side of sides) for (const end of sides) {
    const x=side*.218, z=end*.51;
    m.set(rope).cyl(x,z,.14,1.11,.088,.14,6);
    m.set(dark).cyl(x,z,G,.23,.123,.108,6);
  }
  m.set(ivory).frustum(0,0,.89,1.57,.73,1.53,.85,1.62);
  m.rod([0,1.32,.59],[0,2.55,.87],.224,8);
  m.rod([0,2.54,.73],[0,2.43,1.31],.227,8);
  m.set(dark).block(0,2.31,1.31,.27,.184,.145);
  m.set(crimson).block(0,1.32,-.07,.91,.29,.86);
  for (const side of sides) {
    m.set(rope).beam([side*.13,2.66,.79],[side*.19,3.05,.65],.132);
    m.set(dark).block(side*.211,2.5,.95,.06,.07,.085);
    m.set(crimson).block(side*.47,1.05,-.07,.11,.44,.87);
    m.set(amber).block(side*.48,1.09,-.07,.14,.119,.87);
    basket(m,side*.51,1.38,-.09,.319,leaf);
  }
  m.set(jade).cyl(0,.77,1.96,2.07,.254,.263,9);
}

function society(m: Mesher, id: string): void {
  m.set(cedar).cyl(0,0,.09,5.1,.172,.098,8);
  standard(m,-.53,-.15,5.15,1.42);
  if (id==='mx_eagle'||id==='mx_jaguar') warriorMask(m,2.34,0,id==='mx_eagle');
  if (id==='mx_skull') {
    m.set(ivory).frustum(0,0,2.1,3.51,1.13,.96,1.76,1.25);
    m.dome(0,0,3.51,.88,.63,9,3);
    for (const sign of sides) {
      m.set(dark).rod([sign*.38,3.24,.43],[sign*.38,3.24,.69],.242,8);
      m.set(amber).cyl(sign*.86,0,2.88,3.33,.203,.204,9);
    }
    m.set(dark).block(0,2.33,.52,1,.22,.084);
    for (let i=0;i<4;i++) m.set(ivory).block((i-1.5)*.23,2.34,.56,.156,.18,.066);
  }
  if (id==='mx_shield') {
    disc(m,0,3.13,.19,1.16,jade);
    for (let i=-3;i<=3;i++) m.set(i%2?amber:clay).beam([i*.23,2.43,.25],[i*.27,1.37,.32],.195);
    m.set(dark).beam([-.99,1.63,0],[1.13,4.37,0],.31);
  }
}

export function westernDetails(m: Mesher, a: ServiceLook): void {
  const has=(id:string)=>a.service===id || a.additions.includes(id);
  if (has('ha_grove')) {
    for(const sign of sides) pine(m,sign*3.11,-3.1,6.53);
    pine(m,0,-3.37,8.33);
    for(let i=0;i<8;i++) {
      const t=i*Math.PI/4;
      m.push().move(0,0,3.05).turn(t);
      m.set(i%2?slate:ivory).frustum(0,1.06,G,.39,.41,.39,.33,.31);
      m.pop();
    }
    fire(m,0,G,3.05,.72);
  }
  if (a.type==='university' && has('ha_elders')) fire(m,.3,G,3.72,1.14);
  if (a.type==='market' && has('ha_craft')) {
    for(let i=0;i<3;i++) basket(m,2.52,G,3.41+i*.54,.39,i%2?amber:violet);
  }
  if (has('in_sun')) {
    if(a.type==='university') sun(m,0,5.1,-.81,1);
    else {
      for (const sign of sides) standard(m,sign*1.97,1.81,7.54,1.26,sign<0?-1:1,3.48);
      for(let i=0;i<5;i++) {
        const width=8.31-.956*i;
        for (const sign of sides) {
          const x=sign*(width*.25+.61);
          m.set(amber).block(x,.73+i*.85,width*.5-.072,width*.5-1.3,.152,.122);
        }
      }
    }
  }
  if (has('in_store')) {
    for (const sign of sides) standard(m,sign*2.51,-2.68,7.33,1.39,sign<0?1:-1,5.52);
  }
  if (has('in_share')) for(let i=0;i<5;i++) basket(m,0,G,i*.73-3.65,.38,i%2?amber:leaf);
  if (has('in_exchange')) {
    m.push().move(0,0,1.04).turn(.19); llama(m); m.pop();
  }
  if (has('in_sling')) {
    for(const sign of sides) {
      const x=sign*1.04;
      m.set(cedar).block(x,G,1.63,.17,2.32,.18);
      m.set(rope).beam([x,2.28,1.63],[0,1.04,1.63],.119);
    }
    m.set(bark).block(0,.82,1.63,.94,.35,.69);
    m.set(slate).dome(0,1.63,1.17,.38,.45,9,3);
  }
  if (has('in_stone')) {
    for(const side of sides) {
      const x=side*2.51;
      m.set(cedar).block(x,G,1.57,1.49,.87,.92);
      for(let i=-1;i<=1;i++) {
        m.set(bark).cyl(x+i*.42,1.57,.95,1.63,.086,.072,7);
        m.set(slate).frustum(x+i*.42,1.57,1.63,2.49,.316,.21,.05,.05);
        m.set(amber).block(x+i*.42,1.56,1.57,.379,.1,.177);
      }
    }
  }
  if (has('in_road')) {
    for(let i=0;i<7;i++) m.set(i%2?ivory:slate).block(0,.112,4.51-i*.57,2.08,.12+.08*i,.56);
    for(const s of sides) m.set(clay).cyl(1.32*s,3.58,.18,2.11,.22,.16,8);
  }
  if (a.nation!=='mexica') return;
  if (has('mx_annex')) for(const sign of sides) {
    fire(m,sign*2.65,1.17,4.29,1.24);
    disc(m,sign*2.65,1.92,4.72,.45,jade);
  }
  const orders=[a.service,...a.additions].filter((id):id is string=>!!id && ['mx_eagle','mx_jaguar','mx_skull','mx_shield'].includes(id));
  for (let i=0; i<orders.length; i++) {
    m.push().move((i%2===0?-1:1)*(i<2?1.46:3.84),0,1.38);
    society(m,orders[i]!);
    m.pop();
  }
  if (has('mx_tribute') || has('mx_colony')) {
    for(const side of sides) {
      m.push().move(side*2.47,a.type==='town_hall'?.89:G,a.type==='town_hall'?4.72:3.84);
      basket(m,0,0,0,.72,amber);
      for (let i=0;i<5;i++) m.set(i%2?leaf:jade).beam([0,.74,0],[(i-2)*.33,2.39-.19*Math.abs(i-2),0],.164);
      if(has('mx_colony')) standard(m,.66,0,4.61,1.29,-1,0);
      m.pop();
    }
  }
}
