// Shared production uniforms for Horizon units. Equipment retains the exact carry
// transforms and animated tool groups expected by the clip worker and death poses.
import { NATIONS, type ExpansionId } from '../../../data/nations';
import type { UnitTypeDef } from '../../../data/units';
import { Bone } from '../rig';
import { packOf } from '../cart/cartRig';
import { addBody, band, hull, PELVIS, TORSO } from './body';
import { bow } from './gear';
import { guardArms } from './horizonAsia';
import { ridingSkirt } from './m2Cavalry';
import { quiver } from './m4Gear';
import { ball, box, cone, cyl, dome, rod, slab, taper, unit } from './shapes';
import { Parts, type Palette, type VisualDef } from './types';

const H = Bone.Head;
const T = Bone.Torso;

function dyes(skin: number, cloth1: number, cloth2: number, accent: number, metal: number): Palette {
  return { skin, cloth1, cloth2, accent, metal, hair: 0x291c19, leather: 0x673e2b, wood: 0x925c36 };
}
const uniforms: Record<ExpansionId, Palette> = {
  inca: dyes(0xb97749, 0xb12c28, 0xf6dfa2, 0xffc340, 0xba8642),
  mexica: dyes(0xaf7246, 0x158378, 0xf8e7bd, 0xf8b833, 0xb69652),
  haudenosaunee: dyes(0xb67445, 0x63418d, 0xd9ac70, 0xf4e5c4, 0x958980),
  mongols: dyes(0xca8651, 0x304e74, 0xb78b61, 0xe9d6ad, 0x635d59),
  khmer: dyes(0xaa6339, 0xb52d22, 0xf1bb5a, 0xffd36b, 0xad782f),
  byzantines: dyes(0xc99165, 0x662b79, 0xe8d8ae, 0xe9bd62, 0x8f8a81),
  kievan_rus: dyes(0xd8a781, 0x185459, 0x9c6740, 0xe5bf71, 0x8998a6),
  chinese: dyes(0xd39668, 0xac3024, 0x363746, 0xeaba52, 0x525a69),
  persians: dyes(0xbf8053, 0x1f4980, 0xf4e2be, 0xf0bc56, 0xaa8b5a),
};

/** Nations that drew the short recurved composite bow, whatever long bow their kit carries. */
const RECURVED: Partial<Record<ExpansionId, number>> = { mongols: 0x8a4b25, chinese: 0x9c3322, byzantines: 0x6b3a22, kievan_rus: 0x7a4a26 };

/** Its stave (along the bow, toward the front), bottom tip first: limbs curled back at the ends. String [1, 7]. */
const RECURVE: readonly (readonly [number, number])[] = [
  [-.61, .015], [-.55, -.095], [-.42, -.13], [-.2, -.05], [0, 0], [.2, -.05], [.42, -.13], [.55, -.095], [.61, .015],
];

const EN_RED = NATIONS.england.primary;
/** English lance paint (red, white) turns to the nation's own two colours. */
const LANCE: Partial<Record<ExpansionId, readonly [number, number]>> = { byzantines: [0x6a2a72, 0xd9b45a], kievan_rus: [0x7a4a26, 0x7a4a26] };

/** Horsehair falling back from a knob on the helmet's crown (crown at height y). */
function tassel(p: Parts, slot: 'player' | 'cloth1', y: number, back: number): void {
  p.add(H, 'accent', rod([0,y-.02,0],[0,y+.035,-.004],.017,6,.013));
  p.add(H, slot, rod([0,y+.035,.004],[0,y+.02,-back*.55],.021,6,.034));
  p.add(H, slot, rod([0,y+.026,-back*.5],[0,y-.125,-back],.034,6,.012));
}

/** Head pieces are separate primitives attached to the head, including plumes
 * and hanging cloth. No head movement is baked into the rest geometry. */
function head(p: Parts, n: ExpansionId, soldier: boolean, rank: number, priest: boolean): void {
  p.add(H, 'hair', dome(.121, [0,1.634,-.009], [1,.9,1.04]));
  p.add(H, 'hair', box(.175,.114,.065,[0,1.608,-.081]));
  const plumed = soldier && rank >= 2;
  switch (n) {
    case 'inca':
    case 'mexica':
    case 'haudenosaunee': {
      p.add(H, 'cloth1', cyl(.124,.128,.052,10,[0,1.664,0]));
      p.add(H, 'accent', cyl(.126,.128,.013,10,[0,1.685,0]));
      for (const s of [-1,1]) {
        p.add(H, 'hair', rod([s*.085,1.628,-.062],[s*.087,1.461,-.1],.036,5,.019));
        p.add(H, 'accent', cyl(.027,.027,.021,7,[s*.113,1.574,.002],[0,0,90]));
      }
      if (priest || soldier) {
        const count = n === 'mexica' ? 5 : 2;
        for (let i=0;i<count;i++) {
          const x = (i-(count-1)/2)*.062;
          p.add(H, i%2 ? 'player' : 'accent', taper(.034,.025,.012,.009,.21,[x,1.771,-.09],[-21,0,-x*240]));
        }
      }
      break;
    }
    case 'mongols':
    case 'kievan_rus': {
      const rus = n === 'kievan_rus';
      p.add(H, soldier && (rus || plumed) ? 'metal' : 'cloth1', cone(.143,.18,rus ? 9 : 7,[0,1.768,-.005]));
      p.add(H, rus ? 'leather' : 'accent', cyl(.143,.151,.075,10,[0,1.676,0]));
      if (soldier) {
        for (const s of [-1,1]) p.add(H, 'leather', box(.034,.131,.124,[.117*s,1.598,-.014],[0,0,s*9]));
        p.add(H, 'hair', taper(.093,.107,.18,.13,.136,[0,1.495,.03]));
        if (plumed) tassel(p, 'player', 1.856, .135);
      }
      break;
    }
    case 'khmer':
      if (plumed || priest) {
        for (let i=0;i<4;i++) p.add(H, i%2 ? 'metal':'accent', cyl(.108-.026*i,.139-.025*i,.057,9,[0,1.69+i*.055,0]));
      } else {
        p.add(H, 'hair', ball(.066,[0,1.751,-.045],[1,1.24,1],6,4));
        p.add(H, 'cloth1', cyl(.126,.128,.04,10,[0,1.658,0]));
      }
      break;
    case 'byzantines':
      p.add(H, soldier ? 'metal':'cloth1', dome(.138,[0,1.657,0],[1,1.14,1.02]));
      p.add(H, 'accent', cyl(.14,.14,.031,10,[0,1.666,0]));
      if (soldier) {
        p.add(H, 'accent', box(.023,.102,.021,[0,1.627,.13]));
        if (plumed) {
          // A stiff crest from brow to nape, its foot inside the bowl.
          const arc = (r: number, i: number): [number, number] => [Math.cos((20+i*28)*Math.PI/180)*r, Math.sin((20+i*28)*Math.PI/180)*r*1.14];
          p.add(H, 'player', slab([...[0,1,2,3,4,5].map(i => arc(.196,i)), ...[5,4,3,2,1,0].map(i => arc(.128,i))], .034, [0,1.657,0], [0,90,0]));
        }
      }
      break;
    case 'chinese':
      if (soldier) {
        p.add(H, 'metal', dome(.14,[0,1.668,0],[1,.95,1.04]));
        p.add(H, 'accent', cyl(.133,.166,.038,10,[0,1.665,0]));
        tassel(p, 'cloth1', 1.8, .165);
        p.add(H, 'cloth2', box(.245,.15,.08,[0,1.59,-.088]));
      } else p.add(H, 'cloth2', cone(.216,.125,10,[0,1.746,0]));
      break;
    case 'persians':
      p.add(H, 'hair', taper(.096,.072,.181,.147,.154,[0,1.498,.029]));
      p.add(H, 'cloth2', dome(.144,[0,1.662,0],[1,1,1.03]));
      for(const s of [-1,1]) p.add(H, 'cloth2', cyl(.147,.15,.06,10,[0,1.71,0],[0,0,s*15]));
      p.add(H, 'accent', box(.062,.062,.026,[0,1.703,.147],[0,0,45]));
      break;
  }
}

function uniform(p: Parts, t: UnitTypeDef, n: ExpansionId): void {
  const soldier = t.role === 'military';
  const rank = t.special === 'general' ? 4 : t.age;
  const armor = soldier && (t.armor === 'heavy' || t.armor === 'medium');
  const warm = n === 'khmer' || n === 'inca' || n === 'mexica';
  const robe = t.role === 'priest' || t.role === 'scholar';
  const mounted = t.mount === 'horse' || (t.mount === 'cart' && packOf(t) === undefined);
  const torso = t.role === 'citizen' || robe ? 'cloth2' : 'cloth1';
  addBody(p, {torso, pelvis:'cloth1', sleeve:warm && !robe ? 'skin' : torso,
    cuff: armor ? 'leather':'skin', thigh:'cloth2', shin:warm ? 'skin':'leather', foot:'leather'});
  if (mounted) ridingSkirt(p,1.03,.78,.403,.28,'cloth1');
  else {
    const skirt = { w0:robe ? .493 : .419,d0:.314,w1:.34,d1:.24,y0:robe ? .39 : .713,y1:1.036 };
    p.add(Bone.Pelvis, torso, hull(skirt));
    p.add(Bone.Pelvis, 'accent', band(skirt,skirt.y0+.043,.031));
  }
  if (armor) {
    p.add(T,'metal',hull(TORSO,.014),{shine:.53});
    for (let i=0;i<4;i++) p.add(T, i===3?'accent':'leather',band(TORSO,1.122+.073*i,.016,.021));
    for(const s of [-1,1]) {
      const arm=s>0?Bone.UpperArmL:Bone.UpperArmR;
      p.add(arm, 'cloth1', cyl(.084,.098,.122,7,[s*.218,1.38,0]));
      p.add(arm, 'accent', cyl(.098,.101,.024,7,[s*.218,1.33,0]));
    }
  } else {
    p.add(T,'cloth1',box(.066,.475,.023,[.006,1.231,.119],[0,0,-39]));
    p.add(T,'accent',band(TORSO,1.411,.029,.011));
  }
  p.add(T, 'player', band(TORSO,1.068,.084,.025));
  p.add(T, 'accent', box(.064,.066,.025,[0,1.074,.131],[0,0,45]));
  p.add(Bone.UpperArmR,'player',cyl(.073,.074,.064,7,[-.215,1.237,0]));
  p.add(Bone.Pelvis,'leather',band(PELVIS,.984,.046,.04));
  if(t.weapon==='bow') quiver(p,T,[.035,1.068,-.188],[-.196,1.513,-.171],.065,'leather',{},4);
  if(t.special==='general') {
    p.add(T,'wood',rod([.15,.969,-.201],[.15,2.362,-.201],.016));
    p.add(T,'player',box(.365,.279,.02,[.323,2.174,-.201]));
    p.add(T,'accent',box(.101,.101,.025,[.321,2.174,-.201],[0,0,45]));
  }
  if (t.role==='scout' || t.role==='merchant') {
    p.add(T,'leather',box(.282,.248,.15,[0,1.231,-.177]));
    p.add(T,'cloth2',cyl(.063,.063,.346,8,[0,1.386,-.183],[0,0,90]));
  }
  head(p,n,soldier,rank,t.role==='priest');
}

export function horizonUniform(t: UnitTypeDef, n: ExpansionId, base: VisualDef): VisualDef {
  return { weapon: base.weapon, shield: base.shield, palette: uniforms[n],
    build(p) {
      uniform(p,t,n);
      // The hands must keep their existing tool choices, including the citizen's
      // four work animations. Rest-pose accessories belong to the new uniform.
      const gear = new Parts(p.gripL, p.gripR);
      const composite = t.weapon === 'bow' ? RECURVED[n] : undefined;
      // Two camp guards borrow a Varangian's drill, not his axe.
      if ((n === 'mongols' || n === 'chinese') && t.id.endsWith('_sohei')) guardArms(gear, n === 'mongols');
      else base.build(gear);
      for (const part of gear.list) {
        const drop = composite !== undefined && part.bone === Bone.ForearmL;
        if ((part.carry || part.group) && !drop) {
          const paint = t.weapon === 'lance' && part.slot === 'wood' ? LANCE[n] : undefined;
          if (paint && part.color !== undefined) part.color = paint[part.color === EN_RED ? 0 : 1];
          p.list.push(part);
        } else part.geo.dispose();
      }
      if (composite !== undefined) bow(p, Bone.ForearmL, p.gripL, unit(0, 1, .12), unit(0, -.12, 1), RECURVE, [1, 7], .01, .02, { color: composite });
    }
  };
}
