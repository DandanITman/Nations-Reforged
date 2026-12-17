// Constantinople's striped masonry, glazed cupolas and sheltered courtyards.
// Coordinates are local to the current floor so district upgrades keep their roofline.
import type { BuildingTypeId } from '../../../data/buildings';
import type { NationId } from '../../../data/nations';
import { CITY_TIERS } from '../../../sim/cities/urban';
import { BYZANTINE_FLOOR_Y } from '../../forgeWork';
import { lin, type RGB } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { FOUNDATION, pad, PAD_Y, gableRoof } from './parts';
import { tone, type Style } from './style';
import { forge } from './forge';
import { barrel, crane, crate, dummy, hayBale, stall, trough, weaponRack, wheel } from './props';
import { paddockHorse } from './military';
import { flame, flutter, turnHoops } from './life';

const ivory = lin(0xf3dbad), pale = lin(0xffefd0), brick = lin(0xaa4931), tile = lin(0xce6039);
const gilt = lin(0xf7be46), bronze = lin(0xb77b28), jade = lin(0x278a83), lead = lin(0x37495d);
const purple = lin(0x82376b), recess = lin(0x34222b), glass = lin(0x345673), marble = lin(0xc7b5a3);
const leaf = lin(0x396747), timber = lin(0x744329);
const sides = [-1, 1] as const;

export function hasUrban(n: NationId, t: BuildingTypeId): boolean {
  return n === 'byzantines' && (t === 'town_hall' || !!CITY_TIERS[t]);
}

// Shallow inlays sit on the face of an existing wall or drum. No hidden backs.
function inlay(m: Mesher, x: number, y: number, z: number, w: number, h: number): void {
  const l=x-w/2, r=x+w/2;
  m.quad([l,y,z],[r,y,z],[r,y+h,z],[l,y+h,z],[0,0,1]);
}

// Radial voussoirs share a curved edge with the dark reveal. A projecting
// keystone and a real sill cast shadows even at a shallow camera angle.
function arch(m: Mesher, x: number, y: number, r: number, h: number, door = false): void {
  const cy = y + h - r, a = r * .77, count = door ? 8 : 4;
  const color = door ? recess : glass;
  inlay(m.set(color), x,y,.062,a*2,h-r);
  const polar = (angle: number, radius: number, z: number): P3 =>
    [x + radius * Math.cos(angle), cy + radius * Math.sin(angle), z];
  for (let i = 0; i < count; i++) {
    const t = i * Math.PI / count, u = (i + 1) * Math.PI / count;
    m.set(color).tri([x, cy, .062], polar(t, a, .062), polar(u, a, .062), [0,0,1]);
    m.set(i % 2 ? pale : brick).quad(polar(t,a,.1),polar(t,r,.1),polar(u,r,.1),polar(u,a,.1),[0,0,1]);
    if (door) m.quad(polar(t,a,.1),polar(t,a,0),polar(u,a,0),polar(u,a,.1),[0,-1,0]);
  }
  for (const s of sides) {
    inlay(m.set(pale), x + s * .9*r, y, .1, r * .22, h - r);
    inlay(m.set(ivory), x + s * .9*r, cy - .055, .144, r * .36, .11);
  }
  if (door) {
    for (const s of sides) m.set(timber).block(x + s*a*.69,y,.076,a*.53,h-r,.07);
    m.set(gilt).block(x, y + h - .16, .09, r*.27, .2, .19);
  } else {
    inlay(m.set(ivory),x,y-.09,.18,2.22*r,.1);
    m.quad([x-r*1.11,y+.01,0],[x-r*1.11,y+.01,.18],[x+r*1.11,y+.01,.18],[x+r*1.11,y+.01,0],[0,1,0]);
    inlay(m.set(bronze),x,y,.096,.055,h-r*.27);
    inlay(m,x,cy-.08,.11,1.55*r,.057);
  }
}

/** An inhabited rectangular wing with brick courses and windows on every face. */
function wing(m: Mesher, x: number, z: number, w: number, d: number, h: number, bays: number, door = true): void {
  m.push().move(x, 0, z);
  m.body(-w/2,-d/2,w/2,d/2,h);
  m.set(ivory).block(0,0,0,w,h,d);
  m.set(marble).block(0,.02,0,w+.18,.38,d+.18);
  for (const y of [.45,h-.33]) m.set(brick).block(0,y,0,w+.06,.13,d+.06);
  m.set(brick).block(0,h-.14,0,w+.32,.18,d+.32);
  m.set(pale).block(0,h+.04,0,w+.39,.1,d+.39);
  m.set(tile).block(0,h+.14,0,w+.48,.11,d+.48);
  for (let f = 0; f < 4; f++) {
    const span = f % 2 ? d : w;
    const n = f % 2 ? Math.max(1, Math.round(d / 1.65)) : bays;
    m.push().turn(f * Math.PI/2).move(0,0,(f % 2 ? w : d)/2);
    for (let i = 0; i < n; i++) {
      const main = !f && door && i*2+1 === n;
      const cx = span*((i+.5)/n-.5);
      const r = Math.min(span/n*.4, main ? .89 : .45);
      const sill = main ? .1 : Math.max(.72, h - 2.22);
      arch(m,cx,sill,r,Math.min(3.1,h - sill - .4),main);
    }
    if (h > 3.8) {
      for (let i = 0; i < n; i++) {
        if (!f && door && i*2+1 === n) continue;
        arch(m,span*((i+.5)/n-.5),.71,.41,1.18);
      }
    }
    m.pop();
  }
  if (h > 3.8) {
    m.set(brick).block(0,h-2.63,0,w+.17,.14,d+.17);
    m.set(pale).block(0,h-2.49,0,w+.23,.1,d+.23);
  }
  m.pop();
}

/** Vault drum, glazed lancets, contrasting ribs and ball finial. */
function cupola(m: Mesher, x: number, y: number, z: number, r: number, color: RGB, cross = false): void {
  const segments = r > 1.4 ? 16 : 10, head = .63*r, lift = .79*r;
  m.push().move(x,y,z);
  m.set(brick).cyl(0,0,0,head,r*.94,r*.94,segments,false);
  m.set(ivory).cyl(0,0,.03*r,.135*r,r,r,segments);
  m.set(gilt).cyl(0,0,head-.11*r,head,r,r*1.04,segments);
  m.set(color).dome(0,0,head,r,lift,segments,5);
  for (let i=0; i<segments; i++) {
    m.push().turn((i+.5) * Math.PI*2/segments);
    inlay(m.set(recess),0,.21*r,.944*r,r*.163,r*.265);
    inlay(m.set(pale),0,.46*r,.963*r,r*.21,.048*r);
    if (i%2===0 && r>.95) {
      inlay(m.set(pale),-.164*r,.13*r,.965*r,.066*r,.42*r);
      // Run ribs along polygon vertices so they sit against the roof.
      m.turn(-Math.PI/segments);
      const point = (k: number, side: number): P3 =>
        [side*r*.019,head + lift*Math.sin(k*Math.PI/10)*1.009,1.009*r*Math.cos(k*Math.PI/10)];
      m.set(color === gilt ? bronze : gilt);
      for (let j=0;j<5;j++) {
        m.quad(point(j,-1),point(j,1),point(j+1,1),point(j+1,-1),[0,1,1]);
      }
    }
    m.pop();
  }
  const top = head+lift;
  m.set(gilt).cyl(0,0,top-.07*r,top+.11*r,.16*r,.085*r,8);
  m.cyl(0,0,top+.1*r,top+.31*r,.087*r,0,7);
  if (cross) {
    const base = top + .22*r;
    m.block(0,base,0,.12,1.02,.12);
    m.block(0,base+.61,0,.69,.115,.12);
  }
  m.pop();
}

function cypress(m: Mesher, x: number, z: number, height: number): void {
  m.set(brick).cyl(x,z,.08,.5,.32,.41,8);
  m.set(ivory).cyl(x,z,.45,.54,.44,.44,8);
  m.set(timber).cyl(x,z,.5,.92,.09,.08,5);
  m.set(leaf).cyl(x,z,.76,height*.67,.35,.44,7);
  m.set(tone(leaf,1.35)).cyl(x,z,height*.62,height,.48,.04,7);
}

function brazier(m: Mesher, x: number, z: number, h: number): void {
  m.set(marble).block(x,PAD_Y,z,.57,.19,.57);
  m.set(ivory).cyl(x,z,.24,h-.19,.2,.14,8);
  m.set(bronze).cyl(x,z,h-.2,h,.18,.42,10);
  m.set(gilt).cyl(x,z,h,h+.085,.43,.42,10);
  flame(m,x,h+.085,z,.65);
}

function mast(m: Mesher, x: number, y: number, z: number, dir = 1): void {
  m.set(bronze).cyl(x,z,y,y+1.94,.066,.052,6);
  m.set(gilt).cyl(x,z,y+1.94,y+2.22,.115,0,6);
  flutter(m,x,y+1.83,z,1.09,.72,dir);
}

function porch(m: Mesher, x: number, z: number, w: number, h: number, bays: number): void {
  m.push().move(x,0,z);
  for (let i=0;i<=bays;i++) {
    const cx = w*(i/bays-.5);
    m.set(ivory).cyl(cx,0,.08,h-.21,.158,.12,8);
    m.set(marble).block(cx,.08,0,.45,.24,.45);
    m.set(gilt).block(cx,h-.37,0,.32,.14,.32);
    m.set(pale).block(cx,h-.23,0,.46,.22,.46);
  }
  m.set(brick).block(0,h-.04,-.56,w+.63,.21,1.76);
  m.set(pale).block(0,h+.15,-.55,w+.75,.12,1.86);
  m.set(tile).slab([-w/2-.44,h+.27,.48],[w/2+.44,h+.27,.48],[w/2+.44,h+.84,-1.55],[-w/2-.44,h+.84,-1.55],.1,[0,1,0]);
  for (let i=0;i<=bays*3;i++) {
    const cx = (w+.67)*(i/(3*bays)-.5);
    m.set(brick).beam([cx,h+.28,.48],[cx,h+.85,-1.55],.073);
  }
  m.pop();
}

// One or two vaulted storeys support the original upper building. Keep the
// foundation below the *first* storey only, or it masks the upgraded façade.
export function arcades(m: Mesher, w: number, d: number, count: number): number {
  const height = BYZANTINE_FLOOR_Y * count;
  m.set(marble).block(0, FOUNDATION, 0, w, height - FOUNDATION, d);
  for (let row = 0; row < count; row++) {
    const y = row * BYZANTINE_FLOOR_Y;
    m.set(brick).block(0, y + 2.13, 0, w + .54, .25, d + .54);
    m.set(gilt).block(0, y + 2.38, 0, w + .42, .08, d + .42);
    for (let face = 0; face < 4; face++) {
      const length = face % 2 ? d : w;
      const n = Math.max(3, Math.floor(length / 4) * 2 + 1);
      const width = length / n;
      m.push().turn(face * Math.PI / 2).move(0, y, (face % 2 ? w : d) / 2);
      for (let i = 0; i < n; i++) {
        const x = (i + .5) * width - length / 2;
        const door = !row && !face && 2 * i + 1 === n;
        arch(m,x,door ? .02 : .34,Math.min(.82,width * .39),door ? 2.05 : 1.68,door);
      }
      m.pop();
    }
  }
  return height;
}

function promenade(m: Mesher, width: number, z: number, depth: number): void {
  m.set(brick).block(0,.069,z,width,.045,depth);
  m.set(ivory).block(0,.095,z,width-.23,.03,depth);
  m.player().block(0,.116,z,width-.38,.024,depth);
  for (const side of sides) m.set(gilt).block(side*(width*.5-.32),.136,z,.064,.013,depth);
}

export function imperialHall(m: Mesher, era: number, w: number, d: number, level: number, ornate: boolean, palace: boolean): void {
  pad(m,w,d,marble);
  const top = 3.6 + level*.39 + (palace ? .96 : 0);
  wing(m,0,-1.53,7.45,6.64,top,5);
  cupola(m,0,top+.22,-1.53,palace ? 2.93 : 2.07,palace || ornate ? gilt : jade);
  promenade(m,2.15,3.81,4.05);
  porch(m,0,3.26,6.47,2.83,5);
  for (const side of sides) {
    const x = 4.36*side;
    if (palace || level>2) {
      const roof = top * .72;
      m.set(brick).cyl(x,.35,0,roof,1.31,1.31,10);
      for (const k of [.13,.38,.87]) m.set(ivory).cyl(x,.35,k*roof,k*roof+.21,1.36,1.36,10);
      for (let i=0;i<10;i++) {
        m.push().move(x,0,.35).turn((i+.5)*Math.PI/5).move(0,0,1.25);
        arch(m,0,roof*.5,.295,roof*.32);
        m.pop();
      }
      cupola(m,x,roof,.35,1.27,jade);
    }
    if (ornate || level>3) {
      const z = -3.8;
      wing(m,x,z,1.95,2.7,top*.84,1,false);
      cupola(m,x,top*.84+.23,z,1.08,lead);
    }
    if (era>1) cypress(m,side*5.25,4.69,2.9);
    cypress(m,side*4.25,3.5,2.4);
    brazier(m,1.58*side,4.83,1.35);
    mast(m,side*2.98,top+.21,1.18,side);
    if (palace) {
      m.player().block(side*2.96,top-2.1,1.97,.82,1.93,.11);
      m.set(gilt).block(side*2.96,top-1.97,2.04,.83,.11,.05);
    }
  }
}

function pantiles(m: Mesher, x: number, z: number, w: number, d: number, y: number, rise: number): void {
  gableRoof(m,x,z,w,d,y,rise,.28,true,tile,brick,pale,.13,Math.floor(w*1.75),'tile');
}

function cathedral(m: Mesher, era: number): void {
  const h = 4.14+era*.18;
  wing(m,0,-.8,5.48,5.49,h,3);
  cupola(m,0,h+.21,-.8,2.57,era>1 ? gilt : lead,true);
  for (const side of sides) {
    const x = side*3;
    wing(m,x,-.83,1.94,4.26,3.09,1,false);
    for (const z of [-2,.36]) cupola(m,x,3.31,z,.97,jade,true);
    brazier(m,side*2.31,3.54,1.31);
  }
  porch(m,0,3.26,3.46,2.54,3);
  promenade(m,1.68,3.12,2.53);
}

// Courtyard academic buildings: a narrow library and its lantern, or twin
// seminar rooms with a tiered astronomical instrument between them.
function college(m: Mesher, academy: boolean, era: number): void {
  const h = 3 + era*.21;
  wing(m,0,-1.99,academy?7.94:7.43,3.65,h,5);
  pantiles(m,0,-1.99,academy?7.94:7.43,3.65,h+.24,1.04);
  porch(m,0,1.17,5.7,2.34,5);
  for (const side of sides) {
    if (academy || side===-1) {
      const x=side*(academy?3.47:3.11);
      wing(m,x,1.41,1.93,3.64,h+.2,1,false);
      cupola(m,x,h+.42,1.54,1.06,academy?jade:lead);
    }
    cypress(m,side*(academy?2.98:2.21),3.85,2.32);
  }
  if (academy) {
    m.set(ivory).cyl(0,2.94,.08,.95,.93,.62,12);
    m.set(brick).cyl(0,2.94,.95,1.1,.75,.75,12);
    // Three intersecting hoops, including an oblique ecliptic band.
    turnHoops(m, 2.94, () => {
      for(let j=0;j<3;j++) {
        const ring=(k:number):P3=>{
          const a=k*Math.PI/8, x=.86*Math.cos(a), z=.86*Math.sin(a);
          return j===2 ? [x,2.01+z*.46,2.94+z*.89] :
            [j===0?x:0,2.01+z,2.94+(j===0?0:x)];
        };
        for(let i=0;i<16;i++) m.set(gilt).beam(ring(i),ring(i+1),.07);
      }
    });
    m.set(jade).dome(0,2.94,1.87,.29,.46,8,4);
    m.set(bronze).cyl(0,2.94,1.06,2.37,.05,.05,6);
  } else {
    // Reading court with a stone lectern and painted manuscript.
    m.set(ivory).block(0,.1,2.8,1.1,.96,.72);
    m.set(timber).block(0,1.06,2.8,1.75,.13,.98);
    for (const side of sides) m.set(pale).block(side*.4,1.19,2.8,.77,.09,.87);
    for (let i=0;i<4;i++) m.set(brick).block(-.4,1.28,2.55+.13*i,.55,.02,.04);
    brazier(m,3.17,2.48,1.43);
  }
  mast(m,1.83,2.65,1.41);
}

export function imperialDistrict(m: Mesher,s: Style,type: BuildingTypeId,w: number,d: number): void {
  // Keep the smith, bellows and anvil aligned with their work animations.
  if (type === 'forge') {
    forge(m,s,w,d);
    wing(m,2.96,-2.18,1.83,2.55,3.63,1,false);
    cupola(m,2.96,3.85,-2.18,1.06,lead);
    for (let i=0;i<7;i++) m.set(i%2 ? gilt : purple).block(-3.55+i*.73,2.07,-.27,.58,.45,.09);
    mast(m,1.36,2.89,-.58,-1);
    return;
  }
  pad(m,w,d,marble);
  const era=s.era;
  switch(type) {
    case 'temple': cathedral(m,era); break;
    case 'library':
    case 'university': college(m,type==='university',era); break;
    case 'house': {
      const h = 2.74 + .21*era;
      wing(m,0,-.44,4.11,2.49,h,3);
      pantiles(m,0,-.44,4.11,2.49,h+.24,1.14);
      m.set(brick).block(0,h-1.45,1.16,3.69,.15,.86);
      for(const x of [-1.71,-.56,.56,1.71]) m.set(ivory).cyl(x,1.47,.08,h-1.44,.096,.086,6);
      for(let i=0;i<10;i++) m.set(bronze).block(-1.66+i*.37,h-1.34,1.51,.055,.49,.065);
      m.set(ivory).block(0,h-.86,1.52,3.58,.091,.13);
      m.set(brick).block(-1.29,h+.46,-.7,.49,1.23,.49);
      m.set(ivory).block(-1.29,h+1.63,-.7,.64,.18,.63);
      m.vent(-1.29,h+1.81,-.7);
      flutter(m,-1.64,h-.85,1.61,.85,.55);
      break;
    }
    case 'market': {
      wing(m,0,-2.58,8.46,3.45,3.3,5);
      for(const side of sides) {
        cupola(m,side*2.84,3.51,-2.58,1.3,jade);
        stall(m,s,side*2.78,2.26,3.24,2.32,-.13*side,[gilt,brick,ivory,jade]);
        mast(m,side*4.22,.34,-.16,-side);
      }
      // Bolts of silk hanging from the awning, with a brass hem.
      porch(m,0,.41,6.9,2.37,5);
      for(let i=0;i<6;i++){
        const x=(i<3?-3.18:1.3)+(i%3)*.92;
        m.set([purple,gilt,jade][i%3]!).block(x,1.32,.73,.75,1.05,.09);
        m.set(gilt).block(x,1.37,.79,.75,.07,.06);
      }
      promenade(m,1.6,1.95,5.52);
      break;
    }
    case 'barracks':
    case 'stable':
    case 'siege_works': {
      const barracks=type==='barracks', yard=type==='siege_works';
      const top=2.62+era*.25;
      const len=w-1.62;
      wing(m,0,-2.04,len,3.29,top,5);
      pantiles(m,0,-2.04,len,3.29,top+.23,1.01);
      if (barracks) {
        for (const side of sides) {
          const x=4.03*side;
          wing(m,x,.36,1.86,2.07,top+.52,1,false);
          for(let k=-1;k<=1;k++) m.set(ivory).block(x+.7*k,top+.75,1.26,.36,.54,.36);
          dummy(m,s,2.52*side,2.83,.3*side);
          mast(m,x,top+.73,.23,-side);
        }
        promenade(m,1.7,1.89,4.1);
        weaponRack(m,s,-4.14,2.83,2.1,1.15);
        brazier(m,4.43,3.44,1.6);
      } else if (yard) {
        crane(m,s,2.45,1.44,4.7,.52);
        for (let i=0;i<3;i++) wheel(m,s,-3.6+i*.72,1.93,.93,1.57);
        crate(m,s,1.45,.08,3.46,1.28,.22);
        barrel(m,s,-4.67,3.53);
        brazier(m,-4.78,.28,1.42);
        mast(m,-4.4,top+.61,-1.79);
      } else {
        porch(m,0,.93,len-.42,2.67,5);
        for(const side of sides) {
          trough(m,s,side*3.17,3.74,2.52,0);
          paddockHorse(m,side);
          for (const x of [1.47,4.31]) m.set(timber).block(side*x,.08,1.5,.16,1.19,.16);
          m.set(timber).block(side*2.89,1.19,1.5,2.96,.14,.17);
          hayBale(m,5*side,2.83,side*.11);
          mast(m,4.87*side,2.92,1.13,-side);
        }
      }
      break;
    }
  }
}
