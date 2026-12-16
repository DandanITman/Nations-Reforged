import type { NationId } from '../../../data/nations';
import type { BuildingTypeId } from '../../../data/buildings';
import { lin } from '../../world/palette';
import { banner, hall, pad } from './parts';
import type { Mesher } from './Mesher';
import type { Style } from './style';

export function hasNative(n: NationId,t: BuildingTypeId): boolean {
  if (t === 'town_hall') return n === 'haudenosaunee' || n === 'inca' || n === 'khmer' || n === 'mexica';
  return (n==='haudenosaunee' && (t==='house' || t==='farm' || t==='castra' || t==='woodcutter')) ||
    (n==='inca' && (t==='farm' || t==='market')) ||
    (n==='khmer' && (t==='temple' || t==='farm')) ||
    (n==='mexica' && t==='temple');
}

// Each crop cluster carries its own contrasting leaves and fruit. Reuse the model across farms.
function garden(m:Mesher):void {
  m.set(lin(0x93623c)).cyl(0,0,.04,.24,6.98,6.83,36);
  for(let ring=0;ring<=3;ring++) {
    const count=[1,6,12,18][ring]!;
    for(let i=0;i<count;i++) {
      const a=2*Math.PI*i/count+ring*.25;
      const x=Math.cos(a)*ring*1.87,z=Math.sin(a)*ring*1.87;
      m.set(lin(0x6e4728)).cyl(x,z,.2,.5,.85,.58,7);
      m.set(lin(0x939035)).cyl(x,z,.46,1.65,.085,.06,4);
      for (let k=0;k<3;k++){
        const f=a+k*2.1;
        m.set(lin(k===0?0x467335:0x789936)).beam([x,.76+k*.24,z],[x+.54*Math.sin(f),1.13+k*.23,z+.54*Math.cos(f)],.15);
      }
      m.set(lin(0xffc13f)).cyl(x+.11,z,1.09,1.47,.12,.07,5);
      m.set(lin(0x588437)).cyl(x-.28,z+.2,.4,.63,.47,.32,6);
      m.set(lin(0xe49226)).cyl(x-.36,z+.48,.47,.7,.24,.16,7);
    }
  }
}
/** Put the same local materials on the player's first building and its later additions. */
function civicHall(m: Mesher, s: Style, n: NationId, w: number, d: number, variant: number): void {
  const level = variant < 0 ? 3 : 1 + variant % 5;
  const colors = n === 'inca' ? [0x8a8475, 0xc8944d] : n === 'mexica' ? [0xe2c596, 0xb85636] : [0xc59965, 0xa54626];
  pad(m, w, d, lin(n === 'haudenosaunee' ? 0x8f663b : 0xbba27c));
  if (n === 'haudenosaunee') {
    m.push().move(0, .08, -.09*d);
    nativeModel(m, s, n, 'house', w*.84, d*.77, 0);
    m.pop();
    // Bark-roofed council house, smoke vents, a circle of seats and a central fire.
    for (const side of [-1, 1]) {
      for (let j=0; j<=level; j++) {
        const x=side*w*.399, z=(.14-.12*j)*d;
        m.set(s.timber).cyl(x,z,0,2.9,.24,.19,8);
        m.player().cyl(x,z,2.3,2.74,.208,.208,8);
      }
      m.set(s.timber).block(side*2.3,.14,d*.39,2.17,.45,.48);
    }
    m.set(s.stone).cyl(0,d*.39,.1,.34,.87,.82,8);
    m.set(lin(0xf29831)).cyl(0,d*.39,.34,1.04,.5,.08,7);
    m.vent(0,1.04,d*.39);
  } else {
    const stone = lin(colors[0]!), roof = lin(colors[1]!);
    const step = n === 'inca' ? .32 : .53;
    const tiers = 2 + Math.floor(level / 2);
    for (let i=0; i<tiers; i++) {
      m.set(stone).block(0,i*step,-.07*d,w*(.87-i*.071),step+.01,d*(.69-i*.061));
    }
    for (let i=0; i<tiers*2; i++) {
      m.set(s.stone).block(0,.06+i*step*.5,d*(.425-i*.031),w*.195,step*.54,d*.036);
    }
    m.push().move(0,tiers*step,0);
    const top=hall(m, {...s,roof},0,-.085*d,w*.54,d*.35,2.45+level*.27,
      {wall:stone,roof:n==='khmer'?'curved':'thatch',rise:1.94,ov:.35,windows:false});
    m.player().block(0,2.13+level*.27,d*.095,w*.54,.37,.17);
    if(n==='khmer') for(let i=0;i<4;i++) m.set(stone).cyl(0,-.085*d,top-.28+i*.64,top+.4+i*.64,1.12-i*.23,.88-i*.23,8);
    if(n==='inca') m.set(lin(0xffce49)).cyl(0,-.085*d,top-.05,top+.57,.52,.32,12);
    if(n==='mexica') for(const x of [-1,1]) m.player().block(x*w*.21,top-.13,-.085*d,.42,1.13,.44);
    m.pop();
  }
  banner(m, s, -w*.37, d*.32, .05, 5.3+level*.44, 2.28, 1.3, 'pennant');
}

export function nativeModel(m:Mesher,s:Style,n:NationId,t:BuildingTypeId,w:number,d:number,_variant:number):boolean {
  if (!hasNative(n,t)) return false;
  if (t==='town_hall') civicHall(m,s,n,w,d,_variant);
  else if (t==='farm') {
    if (n==='haudenosaunee') garden(m);
    else {
      for(let i=0;i<5;i++) {
        const z=(i-2)*d/5, h=n==='inca' ? .38+i*.49 : .21;
        m.set(n==='inca'?s.stone:s.ground).block(0,-.25,z,w,h+.25,d/5);
        m.set(lin(i%2?0xa5af42:0x90a53b)).block(0,h,z,w-.34,.16,d/5-.36);
        for(let k=-1;k<=1;k++) m.set(lin(n==='inca'?0x618632:0xd5ba4c)).block(0,h+.16,z+k*.72,w-.45,.32,.29);
      }
    }
  } else if (n==='haudenosaunee') {
    const width=.65*w, length=.96*d;
    if (t==='castra') {
      pad(m,w,d,lin(0x956435));
      banner(m,s,-.41*w,.35*d,.1,6.7,1.8,1.36,'pennant');
      banner(m,s,.41*w,.35*d,.1,6.7,1.8,1.36,'pennant',-1);
    }
    if (t==='woodcutter') {
      for(let i=0;i<5;i++) m.set(s.fresh).beam([.415*w,.25+i*.31,-d*.29],[.415*w,.25+i*.31,d*.29],.34);
    }
    m.set(lin(0x865033)).block(0,-.34,0,width,2.92,length);
    m.set(lin(0x311e16)).block(0,.03,length/2,1.15,1.85,.08);
    for(let j=0;j<8;j++){
      const arc=(i:number,z:number):[number,number,number]=>[.54*width*Math.cos(Math.PI*i/8),2.56+1.73*Math.sin(Math.PI*i/8),z];
      m.set(lin(j%2?0xa57747:0x98683e)).quad(arc(j,-d/2),arc(j,d/2),arc(j+1,d/2),arc(j+1,-d/2),[0,1,0]);
      for(const side of [-1,1])m.set(s.timber).tri(arc(j,side*length/2),arc(j+1,side*length/2),[0,2.55,side*length/2],[0,0,side]);
      for(let k=-3;k<=3;k++) m.set(s.timber).beam(arc(j,k*d/6.4),arc(j+1,k*d/6.4),.12);
    }
    for(const x of [-.5,.5])for(let k=-3;k<=3;k++)m.set(s.wood).block(x*width,0,k*d/6.4,.19,2.63,.18);
    m.player().block(0,2.03,length/2,1.55,.34,.2);
    m.vent(0,4.3,0);
  } else if (n==='inca') {
    for(const x of [-w*.26,w*.26]) for(const z of [-d*.25,d*.25]){
      const r=Math.min(w,d)*.2;
      m.set(s.stone).cyl(x,z,-.3,3,r,r*.9,12);
      m.set(lin(0xb78d4d)).cyl(x,z,3,5,r*1.1,.1,12);
      m.set(s.door).block(x,1,z+r*.92,.9,1.8,.1);
      m.player().cyl(x,z,2.65,2.95,r*.97,r*.97,12);
    }
  } else {
    const khmer=n==='khmer';
    for(let i=0;i<5;i++){
      const q=1-i*.115;
      m.set(i%2?s.wall:s.stone).block(0,i*1.02-.18,0,w*q,1.23,d*q);
      m.set(s.trim).block(0,i*1.02+.88,0,w*q+.1,.18,d*q+.1);
    }
    for (let i=0;i<13;i++)m.set(s.stone).block(0,i*.39,d*(.49-i*.022),w*.22,.48,d*.032);
    for (const side of [-1,1]){
      const x=side*w*.125;
      m.set(s.wall).block(x,5,0,w*.21,2.55,d*.26);
      m.set(s.door).block(x,5,d*.13,w*.085,1.9,.1);
      m.player().block(x,7.3,0,w*.23,.42,d*.29);
      if(khmer)for(let i=0;i<5;i++)m.set(i===4?s.accent2:s.stone).cyl(x,0,7.66+i*.77,8.5+i*.77,w*(.128-.019*i),w*(.094-.019*i),8);
      else m.set(s.accent).block(x,7.72,0,w*.2,.74,d*.24);
    }
  }
  return true;
}
