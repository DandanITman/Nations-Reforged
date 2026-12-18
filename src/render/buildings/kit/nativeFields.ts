import { lin } from '../../world/palette';
import { FINISHED } from '../woodlandProjects';
import type { Mesher } from './Mesher';
import { amber, bark, basket, cedar, leaf, rail, rope, standard } from './nativeCraft';

const soil = lin(0x70402b), earthen = lin(0x97633a), squash = lin(0xea8323);
const stone = [lin(0x8b8074),lin(0x796b61),lin(0x9a8c78)];
const green = [lin(0x799b32), leaf, lin(0xb5bb49)];

/** Broad squash leaves below the beans, corn stalks topped by a wind-blown tassel. */
function garden(m: Mesher, variant: number): void {
  m.set(earthen).cyl(0,0,-.4,.18,6.96,6.91,36);
  m.set(soil).cyl(0,0,.16,.22,6.64,6.64,36);
  for (let i=0;i<24;i++) {
    m.push().turn(i*Math.PI/12);
    m.set(cedar).cyl(0,6.76,.14,.68,.095,.066,5);
    m.set(rope).beam([0,.47,6.76],[1.75,.47,6.53],.082);
    m.pop();
  }
  // Twelve mounds per 120-degree sector plus one in the centre. Prepare
  // the whole new sector, then plant it in sweeps without moving old stalks.
  const sections=1+Math.floor(variant/FINISHED);
  const stage=variant%FINISHED;
  const planted=sections+Math.max(0,stage-1)/(FINISHED-1);
  for (let ring=0;ring<=3;ring++) {
    const count=[1,6,12,18][ring]!;
    for (let i=0;i<count;i++) {
      const a=2*Math.PI*i/count+ring*.25;
      const sector=a*3/(2*Math.PI)%3;
      if (sector>=sections+(stage?1:0)) continue;
      const x=Math.cos(a)*ring*1.84, z=Math.sin(a)*ring*1.84;
      const top=1.81+.11*((i+ring)%4);
      m.push().move(x,0,z).turn(i*2.37+a);
      m.set(earthen).cyl(0,0,.2,.49,.87,.57,7);
      if (sector>=planted) {
        m.pop();
        continue;
      }
      m.sway=(_,y)=>Math.max(0,y-.5)*.15;
      m.set(green[0]!).cyl(0,0,.4,top,.08,.046,5);
      m.set(amber).cyl(0,0,top,top+.26,.084,.013,4);
      m.cyl(.11,0,1.08,1.49,.136,.08,6);
      for (let k=0;k<5;k++) {
        m.push().turn(k*2.4);
        const h=.66+k*.184;
        m.set(green[k%3]!);
        m.panel([0,h,0],[-.14,h+.4,.45],[0,h+.21,.81],[.14,h+.4,.45],[0,1,0]);
        m.pop();
      }
      m.sway=null;
      for (let k=0;k<3;k++) {
        m.push().turn(k*2.094);
        m.set(leaf).cyl(.45,0,.39,.62,.28,.38,6);
        m.pop();
      }
      m.set(squash).dome(-.3,.54,.42,.235,.29,7,2);
      m.set(leaf).block(-.32,.68,.54,.07,.09,.07);
      m.pop();
    }
  }
}

/** The Mexica beds are divided by raised walking paths. Khmer fields have narrow
 * planted rows, a harvesting shelter and bundles of rice. Terraces climb in steps. */
export function nativeField(m: Mesher, nation: string, w: number, d: number, variant: number, housingRows=0): void {
  if (nation==='haudenosaunee') return garden(m,variant);
  const terraced=nation==='inca', rice=nation==='khmer';
  const step=d/5;
  m.set(soil).block(0,-.55,0,w,.67,d);
  for (let i=0;i<5;i++) {
    const z=(i-2)*step, h=terraced ? .38+i*.49 : .26;
    m.set(terraced ? stone[0]! : earthen).block(0,.08,z,w-.04,h-.08,step-.02);
    m.set(green[(i+1)%2]!).block(-.47,h,z,w-1.51,.13,step-.4);
    if (terraced) {
      for (let k=0;k<11;k++) m.set(stone[(i+k)%3]!).block((k-5)*w/11,h-.49,z-step*.5,w/11-.042,.53,.29);
      for (let j=0;j<3;j++) m.set(stone[(j+1)%3]!).block(w*.5-.64,h-.42+j*.16,z-.91+j*.8,.96,.48,.78);
    } else {
      m.set(rope).block(0,h-.03,z+step*.45,w-.2,.15,.15);
      if (i===4) rail(m,0,z+.9,w-1,7,h);
    }
    if (i >= 5 - housingRows) continue;
    // Raised ridges carry the distant colour, crossed leaves give the crop depth up close.
    for (let row=-1;row<=1;row++) {
      const a=z+row*.68;
      const c=rice ? amber : green[(row+2)%3]!;
      m.set(c).block(-.47,h+.125,a,w-1.69,.24,.31);
      m.sway=(_,y)=>Math.max(0,y-h-.36)*.33;
      for (let k=0;k<12;k++) {
        const x=-w*.5+.9+k*(w-2.6)/11;
        const y=h+.74+.13*((k+row+i+4)%3);
        m.set(k%3 ? c : green[2]!);
        m.panel([x-.21,h+.28,a],[x-.32,y,a],[x+.03,y-.17,a],[x+.16,h+.28,a],[0,0,1]);
        m.panel([x,h+.32,a-.13],[x,y-.1,a+.06],[x,y+.12,a+.23],[x,h+.32,a+.14],[1,0,0]);
      }
      m.sway=null;
    }
  }
  if (terraced) standard(m,w*.5-.59,5.92,4.7,1.34,-1,2.4);
  else {
    const x=w*.5-.7;
    if (rice) {
      for (const z of [-3.7,-1.8]) m.set(bark).block(x,.25,z,.16,2.12,.16);
      m.set(rope).frustum(x-.22,-2.7,2.28,3.44,1.83,3.38,.19,1.67);
      for (let k=0;k<3;k++) {
        const z=.75+k*1.21;
        m.set(amber).cyl(x,z,.23,1.47,.44,.26,7);
        m.set(cedar).cyl(x,z,.8,.92,.4,.4,7);
      }
    } else {
      for (let i=0;i<4;i++) basket(m,x,.26,3.3-i*1.45,.47,i%2 ? squash : amber);
      standard(m,x,-4.34,2.98,1.26,-1,.25);
    }
  }
}
