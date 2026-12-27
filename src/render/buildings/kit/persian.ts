// Ochre brick, lapis pointed portals, fluted turquoise domes and formal gardens.
import type { BuildingTypeId } from '../../../data/buildings';
import { lin, type RGB } from '../../world/palette';
import type { Mesher } from './Mesher';
import { PAD_Y as G, pad, patch } from './parts';
import { flame, flutter } from './life';
import { paddockHorse } from './military';
import { hayBale } from './props';
import { horse } from './signaturesEast';

const sand = lin(0xd6a073), stone = lin(0xb6845f), shell = lin(0xffe6bc), gold = lin(0xf2b749);
const lapis = lin(0x224376), turquoise = lin(0x109496), blue = lin(0x246e9f), mint = lin(0x74c9bd);
const onyx = lin(0x291f26), wood = lin(0x794329), cypress = lin(0x365d33), leaf = lin(0x58823e);

export const PERSIAN_DISTRICTS: readonly BuildingTypeId[] = [
  'town_hall', 'house', 'market', 'temple', 'forge', 'barracks', 'university', 'library', 'stable',
];

// A pointed arch sunk into a tile border. The darker plane behind the stones
// runs up to the apex so it reads as an opening on both sunny and shaded faces.
function arch(m: Mesher, w: number, h: number, accent: RGB, door = false): void {
  const r = w*.5, b = h - r*1.22;
  const t = w*.071;
  m.set(onyx).block(0,0,0,w,b,.13);
  m.quad([-r,b,.065],[r,b,.065],[r*.68,b+.65*r,.065],[-r*.68,b+.65*r,.065],[0,0,1]);
  m.tri([-r*.68,b+.65*r,.065],[0,h,.065],[r*.68,b+.65*r,.065],[0,0,1]);
  for(const side of [-1,1]) {
    const x = side*r;
    m.set(accent).block(x,0,.088,t,b+.03,.17);
    m.beam([x,b,.1],[x*.68,b+r*.65,.1],t);
    m.beam([x*.68,b+r*.65,.1],[0,h,.1],t);
    if (door) {
      m.set(shell).block(x,0,.13,t*1.52,.23,.23);
      m.set(gold).block(x,b-.1,.13,t*1.58,.16,.21);
      m.set(wood).block(side*r*.43,.02,.076,r*.83,b*.91,.054);
      for(const k of [.23,.76]) m.set(gold).block(side*r*.43,b*k,.112,r*.76,.07,.05);
    }
  }
  if (door) m.player().block(0,b,.097,w*.74,.28,.1);
}

/** Repeating diamond inlays are inset at the roof edge, not hand-painted planes. */
function mosaic(m: Mesher, w: number, y: number, z: number, n: number): void {
  m.set(lapis).block(0,y-.195,z,w,.39,.145);
  for (let i=0; i<n; i++) {
    const x = (i+.5-n/2)*w/n, r = Math.min(.18,w/n*.39);
    m.set(i%2 ? mint : gold).quad([x-r,y,z+.084],[x,y+r,z+.084],[x+r,y,z+.084],[x,y-r,z+.084],[0,0,1]);
  }
}

export function dome(m: Mesher, r: number, body: RGB, ribbed: boolean): void {
  const n = ribbed ? 16 : 10;
  m.set(lapis).cyl(0,0,0,.38*r,r*.87,r*.87,n);
  for (const y of [.04,.31]) m.set(gold).cyl(0,0,y*r,(y+.05)*r,r*.92,r*.92,n);
  const rings = [[.86,.38],[1,.63],[.94,.95],[.72,1.22],[.37,1.45],[.08,1.71]];
  for(let i=1;i<rings.length;i++) {
    const [r0,y0] = rings[i-1], [r1,y1] = rings[i];
    m.set(body).cyl(0,0,y0*r,y1*r,r0*r,r1*r,n,false);
    if (ribbed) {
      for(let j=0; j<8; j++) {
        m.push().turn(j*Math.PI/4);
        m.set(j%2 ? mint : blue).beam([0,y0*r,r0*r],[0,y1*r,r1*r],r*.053);
        m.pop();
      }
    }
  }
  m.set(gold).cyl(0,0,1.67*r,2*r,.087*r,.017*r,7);
  m.dome(0,0,1.8*r,.09*r,.09*r,7,2);
}

export function court(m: Mesher, w: number, d: number, h: number, lavish: boolean, bays = 3): void {
  m.body(-w/2,-d/2,w/2,d/2,h);
  m.set(sand).block(0,0,0,w,h,d);
  m.set(stone).block(0,0,0,w+.24,.3,d+.24);
  m.set(turquoise).block(0,h-.33,0,w+.23,.19,d+.23);
  m.set(shell).block(0,h-.15,0,w+.35,.34,d+.35);
  for (let f=0;f<4;f++) {
    const width = f%2 ? d : w, depth = f%2 ? w : d;
    const n = f%2 ? Math.max(1,Math.floor(width/1.7)) : bays;
    const pitch = width/n;
    m.push().turn(f*Math.PI/2).move(0,0,depth/2);
    for(let i=0;i<n;i++) {
      const x = (i+.5-n/2)*pitch, gate = !f && i===(n-1)/2;
      m.push().move(x,gate ? .02 : .48,.042);
      arch(m,Math.min(pitch*.74,h*.52),h-(gate ? .55 : .99),gate ? lapis : shell,gate);
      m.pop();
      if(lavish) {
        m.set(shell).block(x-pitch*.5,0,.051,.21,h-.22,.245);
        m.set(gold).block(x-pitch*.5,h-.58,.094,.29,.15,.32);
        m.set(sand).block(x,h+.18,0,pitch*.46,.39,.34);
      }
    }
    if(lavish) mosaic(m,width,h-.46,.103,n*3);
    m.pop();
  }
}

function portal(m: Mesher, w: number, h: number): void {
  m.set(lapis).block(0,0,0,w,h,.96);
  m.set(turquoise).block(0,0,.5,w*.92,h-.18,.13);
  m.set(shell).block(0,h-.12,0,w+.26,.22,1.2);
  m.push().move(0,0,.585);
  arch(m,w*.6,h-.8,shell,true);
  m.pop();
  mosaic(m,w*.93,h-.39,.55,7);
  for(const sign of [-1,1]) {
    const x = sign*w*.408;
    m.set(lapis).block(x,0,.566,w*.089,h-.54,.13);
    for(let i=1;i<h-.55;i+=.48) {
      m.set(gold).quad([x-.12,i,.65],[x,i+.164,.65],[x+.12,i,.65],[x,i-.164,.65],[0,0,1]);
    }
  }
}

function tower(m: Mesher, x: number, z: number, h: number, r: number): void {
  m.push().move(x,0,z);
  m.set(sand).cyl(0,0,0,h,r,r*.84,10);
  m.set(stone).cyl(0,0,0,.38,r*1.11,r*1.07,10);
  m.set(shell).cyl(0,0,h-.97,h-.59,r*.84,r*1.08,10);
  m.set(lapis).cyl(0,0,h-.6,h-.24,r*1.08,r*1.08,10);
  m.set(gold).cyl(0,0,h-.25,h-.13,r*1.1,r*1.1,10);
  for(let i=0;i<5;i++) {
    m.push().turn(i*Math.PI*.4);
    m.set(onyx).block(0,h-1.95,.856*r,.23,.9,.13);
    m.set(shell).block(0,h-1.26,.88*r,.34,.13,.14);
    m.pop();
  }
  m.move(0,h-.12,0);
  dome(m,r,turquoise,false);
  m.pop();
}

function shrubs(m: Mesher, x: number, z: number, h: number): void {
  m.set(wood).cyl(x,z,G,.56,.13,.11,5);
  m.set(cypress).cyl(x,z,.44,h*.55,.45,.62,7,false);
  m.set(leaf).cyl(x,z,h*.55,h,.62,.04,7);
}

function staff(m: Mesher, x: number, z: number, y: number, dir: number): void {
  m.set(wood).cyl(x,z,G,y,.082,.06,6);
  m.set(gold).cyl(x,z,y-.1,y+.46,.17,.02,6);
  flutter(m,x,y-.16,z,1.29,1.55,dir);
}

function paradise(m: Mesher, era: number): void {
  patch(m,-4.25,-4.25,4.25,4.25,leaf);
  for (let i=0;i<2;i++) {
    m.push().turn(i*Math.PI*.5);
    for (const s of [-1,1]) {
      m.set(shell).block(0,.114,s*2.89,1.73,.12,3.12);
      m.set(blue).block(0,.234,s*2.89,1.18,.06,3.12);
      // Pale ripples drift to and fro along the channel.
      for(let j=0; j<4; j++) {
        const drift = .8-.13*j;
        m.sway = () => i ? -drift : drift;
        m.set(mint).block(.29*(j%2*2-1),.294,s*(1.93+j*.62),.36,.012,.1);
      }
      m.sway = null;
      for (const side of [-1,1]) {
        const a = side*1.29;
        m.set(cypress).block(a,.14,s*2.76,.6,.42,2.36);
        for(let j=0; j<5; j++) m.set(j%2 ? gold : lin(0xdb5149)).dome(a,s*(1.92+j*.4),.56,.19,.18,6,2);
      }
    }
    m.pop();
  }
  for (const x of [-2.96,2.96]) for(const z of [-2.96,2.96]) {
    shrubs(m,x,z,2.88+era*.32);
    m.set(cypress).dome(x+.66,z,.12,.62,.73,7,2);
    m.dome(x-.5,z+.52,.12,.66,.78,7,2);
  }
  m.body(-1.85,-1.85,1.85,1.85,3.61);
  m.set(sand).cyl(0,0,.11,.52,2.01,1.92,8);
  m.set(turquoise).cyl(0,0,.52,.57,1.54,1.54,12);
  m.set(shell).cyl(0,0,.57,1.3,.24,.17,9);
  m.cyl(0,0,1.3,1.58,.26,.78,10);
  m.set(blue).cyl(0,0,1.58,1.62,.7,.7,10);
  for(let i=0; i<8; i++) {
    m.push().turn(Math.PI*.25*i);
    m.set(shell).cyl(0,1.68,.5,3.48,.18,.13,7);
    m.set(gold).block(0,3.24,1.68,.43,.28,.45);
    // The jets waver, their feet in the basin most.
    m.sway = (_x,y) => .3*(1.56-y);
    m.set(mint).beam([0,1.56,.71],[0,.57,1.17],.089);
    m.sway = null;
    if(i%2===1) {
      m.player().block(0,2.22,1.85,.33,1.08,.05,true);
    }
    m.pop();
  }
  m.set(shell).cyl(0,0,3.47,3.72,2.05,2.03,8,true,true);
  m.push().move(0,3.72,0);
  dome(m,1.85,turquoise,true);
  m.pop();
  for(const sign of [-1,1]) {
    m.set(sand).cyl(sign*1.22,3.94,G,1.11,.23,.18,7);
    m.set(gold).cyl(sign*1.22,3.94,1.11,1.38,.17,.36,7);
    flame(m,sign*1.22,1.36,3.94,.65);
  }
}

function palace(m: Mesher, era: number, variant: number): void {
  const level = variant < 0 ? 3 : 1+variant%5, ornate = variant >= 5;
  const h = 3.2+level*.33+era*.14, base = .56+level*.085;
  m.set(stone).frustum(0,-1,G,base,10.72,7.77,10.43,7.45);
  m.set(shell).block(0,base,-1,10.85,.22,7.72);
  m.push().move(0,base+.22,-1.13);
  court(m,8.14,5.84,h,true,5);
  m.push().move(0,h+.19,-.38);
  dome(m,2.22+level*.139,turquoise,true);
  m.pop();
  for(const side of [-1,1]) {
    tower(m,4.18*side,2.43,h+.38,1.02);
    if (level >= 3) tower(m,side*4.18,-2.46,h-.59,.87);
    for(let i=0;i<level;i++) {
      const x=side*(1.95+i*.48);
      m.set(shell).block(x,0,3.69,.16,.7,.19);
      m.set(gold).dome(x,3.69,.7,.123,.13,7,2);
    }
  }
  m.push().move(0,0,3.21);
  portal(m,3.56,h+1.36);
  m.pop();
  m.pop();
  for (let i=0;i<6;i++) m.set(i%2 ? sand : shell).block(0,G,3.04+.43*i,3.41,(base+.18)*(6-i)/6,.46);
  for(const s of [-1,1]) {
    staff(m,s*4.69,4.98,h+.45,-s);
    if (ornate) {
      m.set(lapis).cyl(s*2.17,4.04,G,1.46,.36,.29,8);
      m.set(gold).cyl(s*2.17,4.04,1.46,1.82,.24,.52,8);
      flame(m,s*2.17,1.82,4.04,1.16);
    }
  }
}

/** Domed stalls flank a tiled gate. The track opens into a low, walled exercise court. */
function stable(m: Mesher, era: number): void {
  const h=3.04+era*.13;
  patch(m,-1.13,-1.08,1.13,4.26,stone);
  m.push().move(0,G,-2.83);
  m.body(-5.33,-1.07,5.33,1.35,h);
  m.set(sand).block(0,0,0,10.63,h,2.14);
  m.set(stone).block(0,0,0,10.74,.4,2.24);
  m.set(shell).block(0,h-.17,0,10.95,.29,2.51);
  m.push().move(0,0,1.29);
  portal(m,2.82,h+1.52);
  m.pop();
  for (const side of [-1,1] as const) {
    m.push().move(side*3.3,0,0);
    mosaic(m,3.89,h-.26,1.14,9);
    for (const sign of [-1,1]) {
      const x = sign*.97;
      m.push().move(x,.02,1.09);
      arch(m,1.56,h-.66,era>=2 ? turquoise : shell);
      m.pop();
      m.push().move(x,h+.12,.04);
      dome(m,.93,era>=3 ? turquoise : sand,false);
      m.pop();
      // Rear windows and the timber hitching bars below them.
      m.push().move(x,.77,-1.09).turn(Math.PI);
      arch(m,.89,h-1.5,shell);
      m.pop();
      m.set(wood).block(x,.85,-1.21,1.46,.13,.15);
    }
    m.pop();
    tower(m,side*5.12,1.15,h+.89,.67);
    for(const k of [0,1,2]) {
      const x=side*(1.52+k*1.49);
      m.set(sand).block(x,0,6.78,.36,1.17,.38);
      m.set(lapis).block(x,1.16,6.78,.412,.15,.414);
      m.set(shell).frustum(x,6.78,1.31,1.52,.35,.35,.16,.16);
    }
    m.set(stone).block(side*3.41,0,6.78,3.82,.61,.25);
    m.set(shell).block(side*3.41,.6,6.78,3.82,.12,.27);
    m.set(sand).block(side*5.34,0,4.36,.38,.94,5.18);
    m.set(turquoise).block(side*5.34,.93,4.36,.41,.17,5.18);
    m.set(shell).block(side*5.34,0,6.78,.62,1.51,.64);
    m.set(gold).cyl(side*5.34,6.78,1.51,1.76,.28,.41,8);
    flame(m,side*5.34,1.74,6.78,.74);
  }
  m.pop();
  for(const side of [-1,1] as const) {
    paddockHorse(m,side);
    horse(m,side*3.86,-.82,-side*.19,side<0 ? shell : wood,turquoise);
    staff(m,side*5.33,.62,4.48,-side);
    m.set(wood).block(side*3.32,G,.09,.13,1.18,.13);
    m.set(wood).block(side*4.68,G,.09,.13,1.18,.13);
    m.set(wood).block(side*4,1.16,.09,1.55,.14,.16);
  }
  hayBale(m,4.36,1.79,.07,true);
  hayBale(m,4.43,2.97,-.12);
  m.set(shell).block(-4.49,G,2.32,.94,.58,2.49);
  m.set(turquoise).block(-4.49,G+.58,2.32,.72,.03,2.22);
}

export function persianModel(m: Mesher, type: BuildingTypeId, w: number, d: number, era: number, variant: number): void {
  pad(m,w,d,lin(0xc59968));
  if(type==='town_hall') return palace(m,era,variant);
  if(type==='temple') return paradise(m,era);
  if(type==='stable') return stable(m,era);
  if(type==='house') {
    const h = 2.21+era*.14;
    m.push().move(0,G,-.29);
    court(m,3.81,2.66,h,false);
    m.move(-.71,h+.19,0);
    dome(m,1.05,era===1 ? sand : turquoise,false);
    m.pop();
    // Windcatcher, with four open vents above the parapet.
    m.set(shell).block(1.21,h-.04,-.56,.86,1.42,.86);
    for(let i=0;i<4;i++) {
      m.push().move(1.21,h,-.56).turn(i*Math.PI*.5);
      m.set(onyx).block(0,.46,.43,.45,.71,.06);
      m.pop();
    }
    m.set(lapis).block(1.21,h+1.38,-.56,1.09,.14,1.09,true);
    m.vent(1.21,h+1.54,-.56);
    flutter(m,1.21,h+1.34,-.09,.76,.74,-1);
    return;
  }
  if(type==='forge') {
    m.push().move(-1.1,G,-2.16);
    court(m,5.79,2.19,2.52+era*.25,true);
    m.pop();
    tower(m,2.78,-2.04,3.45+era*.21,1.28);
    staff(m,3.6,3.04,3.95,-1);
    return;
  }
  const barracks = type==='barracks', college = type==='university';
  const h = (college ? 3.44 : 2.96) + era*.18;
  m.push().move(0,G,-1.78);
  court(m,w-2.12,3.83,h,true,barracks ? 5 : 3);
  m.push().move(0,0,.2);
  if (!barracks) {
    m.move(0,h+.19,-.31);
    dome(m,college ? 2.09 : 1.62,college ? turquoise : blue,true);
  }
  m.pop();
  for (const s of [-1,1]) {
    const x = (w*.5-1.37)*s;
    if (college || barracks) tower(m,x,1.27,h+(barracks ? 1.23 : .5),1.05);
    else {
      m.push().move(s*2.43,h+.19,0);
      dome(m,.84,turquoise,false);
      m.pop();
    }
    if (barracks) {
      // Shield wall, raised observation stands, and the Immortals' paired standards.
      for (let j=0;j<4;j++) {
        const u = (1.79+j*.88)*s;
        m.set(wood).block(u,0,5.03,.22,1.95,.24);
        m.set(gold).rod([u,1,5.06],[u,1,5.22],.43,8);
        m.player().rod([u,1,5.22],[u,1,5.27],.35,8);
        m.set(gold).rod([u,1,5.27],[u,1,5.43],.16,8);
      }
    }
    else if (college) {
      m.push().move(3.35*s,0,4.47).turn(-s*Math.PI*.5);
      court(m,3.42,1.79,2.26,false);
      m.pop();
    }
    else {
      shrubs(m,2.66*s,4.15,2.63);
      // Reading desks bearing paired unrolled vellum scrolls.
      m.set(wood).block(2.66*s,0,5.35,1.83,.78,.91);
      for (const dz of [-.31,.31]) m.set(shell).rod([2.66*s-.71,.89,5.35+dz],[2.66*s+.71,.89,5.35+dz],.12,6);
      m.set(shell).block(2.66*s,.79,5.35,1.36,.042,.62);
    }
  }
  m.move(0,0,2.23);
  portal(m,barracks ? 2.95 : 3.29,h+.72);
  m.pop();
  if (college) {
    m.set(shell).block(0,G,2.48,2.53,.31,1.87);
    m.set(turquoise).block(0,G+.31,2.48,2.24,.04,1.68);
  }
  for (const s of [-1,1]) staff(m,s*(barracks ? 4.81 : 1.58),barracks ? 1.89 : 3.94,3.31,-s);
}
