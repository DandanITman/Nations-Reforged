// Piece models (docs/TECH.md 23.4): walls, gates, towers and joints per nation, art era, length bucket
// and variant (whole, cracked, broken, site, ruin). Each model is one merged geometry with the
// building kit's vertex layout, built on first use and cached. Walls and gates are built at a bucket
// length (multiples of 2.5 m) and scaled to their exact size per instance, so a ring of any shape
// needs only a handful of models.

import type * as THREE from 'three';
import type { TowerWeapon } from '../../data/forts';
import { shadeArchitecture } from '../buildings/finish';
import { NATIONS, type NationId } from '../../data/nations';
import { Mesher } from '../buildings/kit/Mesher';
import { clampEra } from '../buildings/models';
import { siteExtras, ruin, type PieceKind } from './kit/extras';
import { gate } from './kit/gates';
import { rng, type Damage } from './kit/geom';
import { joint } from './kit/joints';
import { tower } from './kit/towers';
import { wallSegment, type PieceInfo } from './kit/walls';
import { lookOf, type FortLook } from './look';

export type { PieceKind } from './kit/extras';

/** Model variants: by damage level, a construction site, or a razed foundation. */
export const Variant = { Whole: 0, Cracked: 1, Broken: 2, Site: 3, Ruin: 4 } as const;
export type Variant = (typeof Variant)[keyof typeof Variant];

/** Wall models come in lengths of 1 to BUCKETS times BUCKET meters, gates in steps of GATE_BUCKET. */
export const BUCKET = 2.5;
export const GATE_BUCKET = 3;
export const BUCKETS = 6;
/** Gate side blocks reach this far past the gate footprint along the wall, over the wall ends (m). */
export const GATE_OVER = 1.6;

const KIND_INDEX: Record<PieceKind, number> = { wall: 0, gate: 1, tower: 2, joint: 3 };
/** Every nation has its own walls: expansion nations keep their kit's forms in their own colours. */
const WALL_NATIONS = Object.keys(NATIONS) as NationId[];
export const PIECE_KEYS = 4 * WALL_NATIONS.length * 4 * (BUCKETS + 1) * 5;

/**
 * Length bucket of a wall (or gate) `len` meters long: the model length nearest in ratio, so a piece
 * of 5 m or more is stretched or squeezed by at most about 20 percent.
 */
export function bucketOf(len: number, kind: PieceKind = 'wall'): number {
  const step = kind === 'gate' ? GATE_BUCKET : BUCKET;
  const f = Math.max(1, Math.floor(len / step));
  const b = Math.abs(Math.log(len / (f * step))) <= Math.abs(Math.log(len / ((f + 1) * step))) ? f : f + 1;
  return Math.max(1, Math.min(BUCKETS, b));
}

/** Bare bastions and mounted engines both need the open deck without a fixed cannon. */
const GUN_POST = 1;
const OPEN_DECK = 2;
export function towerBucket(era: number, weapon?: TowerWeapon | null, mounted = false): number {
  if (mounted) return OPEN_DECK;
  if (era !== 3 || weapon === 'cannon') return 0;
  return weapon === 'guns' ? GUN_POST : OPEN_DECK;
}

/** Dense key of a piece model. */
export function pieceKey(kind: PieceKind, nation: NationId, era: number, bucket: number, variant: Variant): number {
  const b = kind === 'wall' || kind === 'gate' ? Math.max(1, Math.min(BUCKETS, bucket)) :
    kind === 'tower' && (bucket === OPEN_DECK || (era === 3 && bucket === GUN_POST)) ? bucket : 0;
  return (((KIND_INDEX[kind] * WALL_NATIONS.length + WALL_NATIONS.indexOf(nation)) * 4 + clampEra(era) - 1) * (BUCKETS + 1) + b) * 5 + variant;
}

/** The size a piece model is built at: length (x), depth (z) and height, before instance scaling. */
export interface Nominal {
  len: number;
  dep: number;
  hgt: number;
}

export function nominal(kind: PieceKind, l: FortLook, bucket: number, out: Nominal): Nominal {
  switch (kind) {
    case 'wall':
      out.len = Math.max(1, Math.min(BUCKETS, bucket)) * BUCKET;
      out.dep = l.wallT;
      out.hgt = l.wallH;
      break;
    case 'gate':
      // Built with its side walls at the wall height and the gatehouse above them; a planned gate's
      // fort.height (the gatehouse height) then scales it by 1.
      out.len = Math.max(1, Math.min(BUCKETS, bucket)) * GATE_BUCKET;
      out.dep = l.gateD;
      out.hgt = l.gateH;
      break;
    case 'tower':
      out.len = l.towerS;
      out.dep = l.towerS;
      out.hgt = l.towerH;
      break;
    case 'joint':
      out.len = l.wallT;
      out.dep = l.wallT;
      out.hgt = l.wallH;
      break;
  }
  return out;
}

export interface PieceModel {
  readonly key: number;
  readonly kind: PieceKind;
  readonly nation: NationId;
  readonly era: number;
  readonly bucket: number;
  readonly variant: Variant;
  /** position, normal, color and bInfo, like the building kit. */
  readonly geometry: THREE.BufferGeometry;
  readonly triangles: number;
  /** Nominal size it was built at. */
  readonly len: number;
  readonly dep: number;
  readonly hgt: number;
  /** Top of the model (m), for site clipping and culling. */
  readonly top: number;
  /** Where gate and tower traps stand: deck height and outer edge z (model space). */
  readonly deck: number;
  readonly outer: number;
  /** Walls: the wall walk's stand line z (model space), where posted men stand (data/wallWalk.ts). */
  readonly walk: number;
  readonly arrowPorts: readonly number[];
}

/** Run a piece generator for a look at a nominal size into a Mesher. */
export function generatePiece(m: Mesher, kind: PieceKind, l: FortLook, n: Nominal, dmg: Damage, seed: number, bucket = 0): PieceInfo {
  const rnd = rng(seed);
  switch (kind) {
    case 'wall':
      return wallSegment(m, l, n.len, n.dep, n.hgt, dmg, rnd);
    case 'gate':
      // The generator takes the wall height and raises the gatehouse over it (n.hgt is the gate's).
      return gate(m, l, n.len, n.dep, l.wallH, dmg, rnd, GATE_OVER);
    case 'tower':
      return tower(m, l, n.len, n.hgt, dmg, rnd, bucket === GUN_POST, bucket === OPEN_DECK);
    case 'joint':
      return joint(m, l, n.dep, n.hgt);
  }
}

/** Build one piece model (no cache). */
export function buildPieceModel(kind: PieceKind, nation: NationId, era: number, bucket: number, variant: Variant): PieceModel {
  const e = clampEra(era);
  const key = pieceKey(kind, nation, e, bucket, variant);
  const l = lookOf(nation, e);
  const n = nominal(kind, l, bucket, { len: 0, dep: 0, hgt: 0 });
  const m = new Mesher(key * 7919 + 101);
  let info: PieceInfo;
  if (variant === Variant.Ruin) {
    ruin(m, l, kind, n.len, n.dep, n.hgt, rng(key * 31 + 7));
    info = { deck: 0.3, outer: 0 };
  } else {
    const dmg: Damage = variant === Variant.Cracked ? 1 : variant === Variant.Broken ? 2 : 0;
    info = generatePiece(m, kind, l, n, dmg, key * 131 + 3, bucket);
    if (variant === Variant.Site) siteExtras(m, l, kind, kind === 'gate' ? n.len + 2 * GATE_OVER : n.len, n.dep, n.hgt);
  }
  const out = m.buildArchitecture();
  shadeArchitecture(out.geometry);
  out.geometry.name = `piece:${kind}:${nation}:${e}:${bucket}:${variant}`;
  return {
    key,
    kind,
    nation,
    era: e,
    bucket,
    variant,
    geometry: out.geometry,
    triangles: out.triangles,
    len: n.len,
    dep: n.dep,
    hgt: n.hgt,
    top: Math.max(0.5, out.max.y),
    deck: info.deck,
    outer: info.outer,
    walk: info.walk ?? 0,
    arrowPorts: m.arrowPorts.slice(),
  };
}

/** Piece models built on demand and kept until dispose. */
export class PieceModelCache {
  private readonly models: (PieceModel | undefined)[] = new Array(PIECE_KEYS);
  /** Models built so far, for stats and tests. */
  built = 0;

  /** The model, building it now when missing. */
  get(kind: PieceKind, nation: NationId, era: number, bucket: number, variant: Variant): PieceModel {
    const k = pieceKey(kind, nation, era, bucket, variant);
    let m = this.models[k];
    if (!m) {
      m = buildPieceModel(kind, nation, era, bucket, variant);
      this.models[k] = m;
      this.built++;
    }
    return m;
  }

  /** The model when it is already built. */
  peek(key: number): PieceModel | undefined {
    return this.models[key];
  }

  dispose(): void {
    for (let i = 0; i < this.models.length; i++) {
      this.models[i]?.geometry.dispose();
      this.models[i] = undefined;
    }
    this.built = 0;
  }
}
