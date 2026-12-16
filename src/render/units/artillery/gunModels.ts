// Low poly crewed pieces (docs/GDD.md sections 3 and 5, docs/TECH.md 15.8 and 23.4): one model per
// piece key. Field guns are authored deployed (trail on the ground), muzzle toward +z, the axle over
// the origin, with four bones: carriage (pivots on the axle to raise the trail), barrel (elevates on
// its trunnions), left and right wheel. Siege engines (boltModels, armModels, bombardModels,
// ramModels) use the larger engine bone set in rig.ts. Rams take the crew's nation, so there is one
// ram model per nation, and Rome serves its own looks of shared pieces: the scorpio (a ballista),
// the onager (an ishihajiki), and the Byzantine bombard and culverin. Colours use the coat paint so a
// wreck can be darkened per instance; player colour shows on stripes, pennants and banners.

import type { NationId } from '../../../data/nations';
import { nationKit, NATIONS } from '../../../data/nations';
import type { GunId } from '../../../data/units';
import { buildRigid, RigidParts, type BuiltRigid } from '../mount/rigidBuild';
import { box, cyl, disc, ring, rod, type V3 } from '../visuals/shapes';
import { ishihajiki, manjaniq, onager, trebuchet, warwolf } from './armModels';
import { ballista, oyumi, scorpio } from './boltModels';
import { bombard, midfa, ozutsu } from './bombardModels';
import { barrel as kitBarrel, cheeks as kitCheeks, IRON, OAK, paint, pennant as kitPennant, spokedWheel, stripes as kitStripes } from './partKit';
import { ladder, ram } from './ramModels';
import { ENGINE_BONES, GUN_BONES, type Axle, type EngineMeta, type EngineRig } from './rig';

export { EB, ENGINE_BONES, GUN_BONES } from './rig';
export const GB = { Carriage: 0, Barrel: 1, WheelL: 2, WheelR: 3 } as const;

/** Muzzle of each gun (shared with the sim, which fires from it). */
export { GUN_MUZZLE } from '../../../data/units';

/**
 * One model per piece: every GunId, plus the Japanese, Egyptian and Roman rams ('ram' is the English
 * one) and the Roman looks of shared pieces (scorpio, onager, bombard_rome, culverin_rome).
 */
export type PieceKey = GunId | 'ram_japan' | 'ram_egypt' | 'ram_rome' | 'scorpio' | 'onager' | 'bombard_rome' | 'culverin_rome';

/** Draw order of the models (one instanced batch each). The four field guns come first. */
export const PIECE_KEYS: readonly PieceKey[] = [
  'kunikuzushi',
  'culverin',
  'saker',
  'culverin_rome',
  'oyumi',
  'ballista',
  'ishihajiki',
  'manjaniq',
  'trebuchet',
  'warwolf',
  'ozutsu',
  'midfa',
  'bombard',
  'ram',
  'ladder',
  'ram_japan',
  'ram_egypt',
  'scorpio',
  'onager',
  'bombard_rome',
  'ram_rome',
];

/** Roman look of each shared piece Rome serves. */
const ROMAN: Partial<Record<GunId, PieceKey>> = {
  ballista: 'scorpio',
  ishihajiki: 'onager',
  bombard: 'bombard_rome',
  culverin: 'culverin_rome',
  ram: 'ram_rome',
};

/** Model of a piece served by a crew of `nation` (rams follow the crew's nation; Rome has its own looks). */
export function pieceKey(id: GunId, faction: NationId): PieceKey {
  const nation = nationKit(faction);
  if (nation === 'rome') return ROMAN[id] ?? id;
  if (id !== 'ram') return id;
  return nation === 'japan' ? 'ram_japan' : nation === 'egypt' ? 'ram_egypt' : 'ram';
}

export interface GunModel {
  id: GunId;
  key: PieceKey;
  built: BuiltRigid;
  /** Bones per instance: GUN_BONES for field guns, ENGINE_BONES for siege engines. */
  bones: number;
  /** Front wheel radius (0 on a sledge) and half the track (m): the wheels roll this far per radian. */
  wheelR: number;
  halfTrack: number;
  /** Front axle z (field guns: 0) and the second axle of a four-wheeled engine. */
  axleZ: number;
  axle2: Axle | null;
  /** The carriage tips about the front axle to lift its trail while limbered. */
  trail: boolean;
  /** Elevation pivot and muzzle (release point) in the rest pose, model space. */
  trunnion: V3;
  muzzle: V3;
  /** Trail end in the rest pose (on the ground); the rear end of an engine. */
  trailZ: number;
  /** Culling sphere: centre (model space) and radius, covering every pose. */
  cull: V3;
  radius: number;
  /** Rest joint of every bone. */
  joints: readonly V3[];
  /** Siege engine rig, or null for a field gun. */
  rig: EngineRig | null;
}

/** Field gun authoring: carriage parts on the carriage bone, the barrel on the barrel bone. */
const barrel = (p: RigidParts, color: number, y: number, rings: readonly (readonly [number, number])[], shine: number): void =>
  kitBarrel(p, GB.Barrel, color, y, rings, shine);
const cheeks = (p: RigidParts, x: number, profile: readonly (readonly [number, number])[], color: number): void =>
  kitCheeks(p, GB.Carriage, x, profile, color);
const stripes = (p: RigidParts, x: number, z0: number, y0: number, z1: number, y1: number): void =>
  kitStripes(p, GB.Carriage, x, z0, y0, z1, y1);
const pennant = (p: RigidParts, x: number, y: number, z: number, staff: number, wood: number): void =>
  kitPennant(p, GB.Carriage, x, y, z, staff, wood);

interface GunMeta {
  wheelR: number;
  halfTrack: number;
  trunnion: V3;
  muzzle: V3;
  trailZ: number;
  radius: number;
}

// ---------------------------------------------------------------- Saker (England)

function saker(p: RigidParts): GunMeta {
  const r = 0.6;
  const track = 0.62;
  const ty = 0.95;
  // Iron barrel: breech, reinforces, chase and muzzle swell; cascabel knob.
  barrel(
    p,
    IRON,
    ty,
    [
      [-0.5, 0.06],
      [-0.46, 0.14],
      [-0.1, 0.13],
      [-0.08, 0.145],
      [-0.04, 0.12],
      [0.6, 0.11],
      [0.62, 0.125],
      [0.66, 0.1],
      [1.72, 0.085],
      [1.8, 0.11],
      [1.86, 0.09],
    ],
    0.5,
  );
  paint(p, GB.Barrel, IRON, cyl(0.05, 0.05, 0.08, 6, [0, ty, -0.56], [90, 0, 0]), 0.5);
  paint(p, GB.Barrel, IRON, cyl(0.035, 0.035, 0.36, 6, [0, ty, 0], [0, 0, 90]), 0.5);
  // Oak carriage: cheeks sloping from the axle to the trail on the ground, trail beam and transoms.
  const navy = NATIONS.england.secondary;
  cheeks(
    p,
    0.19,
    [
      [1.0, 0.4],
      [0.98, -0.05],
      [0.88, -0.3],
      [0.62, -1.1],
      [0.42, -1.1],
      [0.5, -0.2],
      [0.5, 0.4],
    ],
    OAK,
  );
  paint(p, GB.Carriage, OAK, box(0.4, 0.12, 1.25, [0, 0.33, -1.35], [-17, 0, 0]));
  paint(p, GB.Carriage, IRON, ring(0.07, 0.02, [0, 0.12, -1.97], [0, 0, 0], undefined, 3, 8), 0.5);
  paint(p, GB.Carriage, navy, box(0.38, 0.12, 0.12, [0, 0.6, 0.3]));
  paint(p, GB.Carriage, navy, box(0.38, 0.1, 0.12, [0, 0.62, -0.75]));
  // Axle tree and iron straps over the trunnions.
  paint(p, GB.Carriage, OAK, box(1.32, 0.13, 0.15, [0, r, 0]));
  for (const s of [1, -1]) paint(p, GB.Carriage, IRON, box(0.08, 0.03, 0.16, [0.19 * s, 1.02, 0]), 0.5);
  stripes(p, 0.235, 0.35, 0.96, -0.85, 0.68);
  pennant(p, -0.24, 0.62, -0.8, 1.35, OAK);
  spokedWheel(p, GB.WheelL, track, r, OAK, IRON, 6);
  spokedWheel(p, GB.WheelR, -track, r, OAK, IRON, 6);
  return { wheelR: r, halfTrack: track, trunnion: [0, ty, 0], muzzle: [0, ty, 1.86], trailZ: -1.97, radius: 2.6 };
}

// ---------------------------------------------------------------- Culverin (Egypt, Byzantium)

function culverin(p: RigidParts, nation: 'egypt' | 'rome' = 'egypt'): GunMeta {
  const r = 0.65;
  const track = 0.64;
  const ty = 1.02;
  const bronze = 0xb58f45;
  const rome = nation === 'rome';
  // Panels and straps: lapis and gold (Egypt), imperial red and gold (Byzantium).
  const blue = rome ? NATIONS.rome.primary : NATIONS.egypt.secondary;
  const gold = rome ? NATIONS.rome.secondary : NATIONS.egypt.primary;
  // Long bronze barrel with raised rings and a flared muzzle.
  barrel(
    p,
    bronze,
    ty,
    [
      [-0.62, 0.05],
      [-0.58, 0.13],
      [-0.2, 0.125],
      [-0.18, 0.145],
      [-0.14, 0.12],
      [0.7, 0.105],
      [0.72, 0.125],
      [0.76, 0.1],
      [1.6, 0.09],
      [1.62, 0.108],
      [1.66, 0.088],
      [2.5, 0.075],
      [2.58, 0.11],
      [2.66, 0.095],
    ],
    0.85,
  );
  paint(p, GB.Barrel, bronze, cyl(0.045, 0.06, 0.1, 6, [0, ty, -0.68], [90, 0, 0]), 0.85);
  paint(p, GB.Barrel, bronze, cyl(0.035, 0.035, 0.36, 6, [0, ty, 0], [0, 0, 90]), 0.85);
  // Dolphins (lifting handles) on top.
  for (const z of [0.12, 0.42]) paint(p, GB.Barrel, bronze, ring(0.05, 0.015, [0, ty + 0.14, z], [-90, 90, 0], [1, 1, 1], 3, 6), 0.85);
  // Dark wood carriage with lapis (or red) panels, gold bands and studs.
  const wood = rome ? 0x3e2416 : 0x4e2a1a;
  cheeks(
    p,
    0.2,
    [
      [1.07, 0.45],
      [1.05, -0.05],
      [0.95, -0.3],
      [0.66, -1.2],
      [0.45, -1.2],
      [0.55, -0.2],
      [0.55, 0.45],
    ],
    wood,
  );
  for (const s of [1, -1]) {
    paint(p, GB.Carriage, blue, box(0.012, 0.2, 0.32, [0.237 * s, 0.86, 0.12]));
    paint(p, GB.Carriage, blue, box(0.012, 0.14, 0.4, [0.237 * s, 0.73, -0.55], [-17, 0, 0]));
  }
  paint(p, GB.Carriage, wood, box(0.42, 0.12, 1.3, [0, 0.35, -1.45], [-17, 0, 0]));
  paint(p, GB.Carriage, blue, box(0.3, 0.02, 0.9, [0, 0.42, -1.4], [-17, 0, 0]));
  paint(p, GB.Carriage, gold, ring(0.07, 0.02, [0, 0.13, -2.08], [0, 0, 0], undefined, 3, 8), 0.8);
  paint(p, GB.Carriage, blue, box(0.4, 0.12, 0.12, [0, 0.65, 0.34]));
  paint(p, GB.Carriage, blue, box(0.4, 0.1, 0.12, [0, 0.66, -0.8]));
  paint(p, GB.Carriage, wood, box(1.36, 0.14, 0.15, [0, r, 0]));
  for (const s of [1, -1]) {
    for (const [z, y] of [
      [0.3, 0.8],
      [-0.25, 0.75],
      [-0.75, 0.62],
    ] as const) {
      paint(p, GB.Carriage, gold, box(0.08, 0.36, 0.035, [0.2 * s, y, z], [z < 0 ? -17 : 0, 0, 0]), 0.8);
    }
    paint(p, GB.Carriage, gold, box(0.08, 0.035, 0.18, [0.2 * s, 1.09, 0]), 0.8);
  }
  if (rome) {
    // A gold cross finial at the trail, and gold rings round the muzzle.
    paint(p, GB.Carriage, gold, box(0.03, 0.22, 0.03, [0, 0.52, -2.05]), 0.85);
    paint(p, GB.Carriage, gold, box(0.14, 0.03, 0.03, [0, 0.56, -2.05]), 0.85);
    for (const z of [2.5, 1.6]) paint(p, GB.Barrel, gold, ring(z > 2 ? 0.1 : 0.115, 0.016, [0, ty, z], [-90, 0, 0], undefined, 3, 10), 0.85);
  } else {
    // Gold crescent finial at the trail.
    paint(p, GB.Carriage, gold, ring(0.08, 0.018, [0, 0.42, -2.05], [0, 0, 0], [1, 1, 1], 3, 8), 0.85);
  }
  stripes(p, 0.245, 0.4, 1.03, -0.9, 0.7);
  pennant(p, -0.25, 0.66, -0.85, 1.4, wood);
  spokedWheel(p, GB.WheelL, track, r, OAK, gold, 8);
  spokedWheel(p, GB.WheelR, -track, r, OAK, gold, 8);
  return { wheelR: r, halfTrack: track, trunnion: [0, ty, 0], muzzle: [0, ty, 2.66], trailZ: -2.08, radius: 3.1 };
}

// ---------------------------------------------------------------- Kunikuzushi (Japan)

function kunikuzushi(p: RigidParts): GunMeta {
  const r = 0.3;
  const track = 0.42;
  const ty = 0.86;
  const lacquer = 0x1b1718;
  const red = NATIONS.japan.primary;
  const brass = 0xb8923e;
  const darkIron = 0x2c2a2a;
  // Short barrel with an open breech holding a removable chamber, and a long tiller behind.
  barrel(
    p,
    darkIron,
    ty,
    [
      [0.05, 0.1],
      [0.08, 0.12],
      [0.12, 0.1],
      [0.9, 0.085],
      [0.94, 0.105],
      [1.0, 0.09],
    ],
    0.45,
  );
  paint(p, GB.Barrel, darkIron, box(0.12, 0.05, 0.5, [0, ty - 0.08, -0.2]), 0.45);
  for (const s of [1, -1]) paint(p, GB.Barrel, darkIron, box(0.025, 0.14, 0.5, [0.07 * s, ty - 0.02, -0.2]), 0.45);
  paint(p, GB.Barrel, brass, cyl(0.075, 0.08, 0.3, 8, [0, ty, -0.22], [90, 0, 0]), 0.8);
  paint(p, GB.Barrel, brass, ring(0.04, 0.012, [0, ty + 0.1, -0.22], [0, 0, 0], undefined, 3, 6), 0.8);
  paint(p, GB.Barrel, darkIron, box(0.05, 0.08, 0.06, [0, ty, -0.04]), 0.45);
  paint(p, GB.Barrel, lacquer, rod([0, ty - 0.03, -0.45], [0, ty - 0.15, -1.15], 0.022, 5), 0.5);
  // Swivel yoke on a post.
  paint(p, GB.Barrel, darkIron, box(0.24, 0.035, 0.05, [0, ty - 0.12, 0]), 0.45);
  for (const s of [1, -1]) paint(p, GB.Barrel, darkIron, box(0.03, 0.14, 0.05, [0.12 * s, ty - 0.05, 0]), 0.45);
  paint(p, GB.Carriage, darkIron, cyl(0.035, 0.035, 0.2, 6, [0, ty - 0.24, 0]), 0.45);
  // Lacquered frame: two runners from the axle to the ground behind, a deck and a post.
  for (const s of [1, -1]) {
    paint(p, GB.Carriage, lacquer, box(0.09, 0.12, 1.6, [0.22 * s, 0.25, -0.55], [-12, 0, 0]), 0.5);
    paint(p, GB.Carriage, red, box(0.095, 0.03, 1.6, [0.22 * s, 0.32, -0.56], [-12, 0, 0]), 0.5);
  }
  paint(p, GB.Carriage, lacquer, box(0.5, 0.1, 0.5, [0, 0.42, 0.0]), 0.5);
  paint(p, GB.Carriage, lacquer, box(0.18, 0.2, 0.18, [0, 0.56, 0.0]), 0.5);
  paint(p, GB.Carriage, red, box(0.52, 0.03, 0.52, [0, 0.475, 0.0]), 0.5);
  paint(p, GB.Carriage, lacquer, box(0.94, 0.08, 0.1, [0, r, 0]), 0.5);
  stripes(p, 0.285, 0.2, 0.42, -1.25, 0.1);
  pennant(p, -0.3, 0.3, -0.5, 1.3, lacquer);
  // Small solid wheels with brass hubs.
  for (const [bone, x] of [
    [GB.WheelL, track],
    [GB.WheelR, -track],
  ] as const) {
    paint(p, bone, OAK, disc(r, 0.07, 10, [x, r, 0], [0, 90, 0]));
    paint(p, bone, lacquer, ring(r - 0.01, 0.022, [x, r, 0], [-90, 90, 0], undefined, 3, 10), 0.5);
    paint(p, bone, brass, cyl(0.06, 0.06, 0.12, 6, [x, r, 0], [0, 0, 90]), 0.8);
  }
  return { wheelR: r, halfTrack: track, trunnion: [0, ty, 0], muzzle: [0, ty, 1.0], trailZ: -1.33, radius: 1.8 };
}

type FieldGun = 'saker' | 'culverin' | 'kunikuzushi' | 'culverin_rome';

const GUNS: Record<FieldGun, (p: RigidParts) => GunMeta> = { saker, culverin: (p) => culverin(p), kunikuzushi, culverin_rome: (p) => culverin(p, 'rome') };

const ENGINES: Record<Exclude<PieceKey, FieldGun>, (p: RigidParts) => EngineMeta> = {
  oyumi,
  ballista,
  ishihajiki,
  manjaniq,
  trebuchet,
  warwolf,
  ozutsu,
  midfa,
  bombard: (p) => bombard(p),
  ram: (p) => ram(p, 'england'),
  ram_japan: (p) => ram(p, 'japan'),
  ram_egypt: (p) => ram(p, 'egypt'),
  ladder,
  scorpio,
  onager,
  bombard_rome: (p) => bombard(p, 'rome'),
  ram_rome: (p) => ram(p, 'rome'),
};

/** A field gun (four bones, no engine rig), not a siege engine. */
export const isFieldGun = (key: PieceKey): key is FieldGun => key === 'saker' || key === 'culverin' || key === 'kunikuzushi' || key === 'culverin_rome';

/** The GunId a piece model serves. */
export function idOf(key: PieceKey): GunId {
  switch (key) {
    case 'ram_japan':
    case 'ram_egypt':
    case 'ram_rome':
      return 'ram';
    case 'scorpio':
      return 'ballista';
    case 'onager':
      return 'ishihajiki';
    case 'bombard_rome':
      return 'bombard';
    case 'culverin_rome':
      return 'culverin';
    default:
      return key;
  }
}

/** Culling sphere around the rest bounds and every point the moving parts reach. */
function cullSphere(built: BuiltRigid, reach: readonly V3[]): { c: V3; r: number } {
  const lo = [built.min[0], built.min[1], built.min[2]];
  const hi = [built.max[0], built.max[1], built.max[2]];
  for (const q of reach) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i]!, q[i]!);
      hi[i] = Math.max(hi[i]!, q[i]!);
    }
  }
  const c: V3 = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
  return { c, r: Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2 };
}

/** Build the model of one piece key. */
export function buildPiece(key: PieceKey): GunModel {
  const p = new RigidParts();
  if (isFieldGun(key)) {
    const meta = GUNS[key](p);
    const joints: V3[] = [];
    joints[GB.Carriage] = [0, meta.wheelR, 0];
    joints[GB.Barrel] = meta.trunnion;
    joints[GB.WheelL] = [meta.halfTrack, meta.wheelR, 0];
    joints[GB.WheelR] = [-meta.halfTrack, meta.wheelR, 0];
    return {
      id: idOf(key),
      key,
      built: buildRigid(p.list, joints),
      bones: GUN_BONES,
      wheelR: meta.wheelR,
      halfTrack: meta.halfTrack,
      axleZ: 0,
      axle2: null,
      trail: true,
      trunnion: meta.trunnion,
      muzzle: meta.muzzle,
      trailZ: meta.trailZ,
      cull: [0, 0.8, 0],
      radius: meta.radius,
      joints,
      rig: null,
    };
  }
  const meta = ENGINES[key](p);
  const built = buildRigid(p.list, meta.joints);
  const { c, r } = cullSphere(built, meta.reach);
  return {
    id: idOf(key),
    key,
    built,
    bones: ENGINE_BONES,
    wheelR: meta.wheelR,
    halfTrack: meta.halfTrack,
    axleZ: meta.axleZ,
    axle2: meta.axle2,
    trail: meta.trail,
    trunnion: meta.trunnion,
    muzzle: meta.muzzle,
    trailZ: meta.trailZ,
    cull: c,
    radius: r,
    joints: meta.joints,
    rig: meta.rig,
  };
}

/** Build the model of a piece (the ram: the English one; pieceKey picks the crew's nation). */
export function buildGun(id: GunId): GunModel {
  return buildPiece(id);
}
