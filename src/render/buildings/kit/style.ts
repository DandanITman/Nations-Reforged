// Building materials per nation and art era (GDD sections 3 to 5, docs/TECH.md 22.4).
// Era 1 primitive wood and mud, 2 medieval, 3 early modern stone and brick, 4 modern concrete and steel.
// Colours are authored as sRGB hex and stored linear, like the world palette.

import { fromKits, isExpansion } from '../../../data/nations';
import type { ExpansionId, NationId } from '../../../data/nations';
import { lin, type RGB } from '../../world/palette';

/** Roof forms the kit can build. */
export type RoofKind =
  /** Thick straw gable (Japan and England, early). */
  | 'thatch'
  /** Japanese curved hip roof with tiles. */
  | 'curved'
  /** Straight slate or tile gable. */
  | 'slate'
  /** Flat roof with a parapet (Egypt, modern). */
  | 'flat'
  /** Low corrugated metal gable (sheds, modern). */
  | 'metal'
  /** Low pitch Roman terracotta gable: imbrex rows down the slope and ridge tiles. */
  | 'tile';

export interface Style {
  nation: NationId;
  era: number;
  /** Main walls, upper or second walls, and the plinth or stone base. */
  wall: RGB;
  wall2: RGB;
  stone: RGB;
  /** Structural timber (frames, posts) and props wood. */
  timber: RGB;
  wood: RGB;
  /** Fresh sawn wood (scaffolding, planks, log ends). */
  fresh: RGB;
  roof: RGB;
  /** Ridges, eaves and roof trim. */
  roofEdge: RGB;
  door: RGB;
  /** Window openings or glass. */
  glass: RGB;
  /** Window frames and light trim. */
  trim: RGB;
  /** Nation accent colours (lacquer red, lapis and gold, navy, imperial red and gold). */
  accent: RGB;
  accent2: RGB;
  /** Yard ground inside the footprint. */
  ground: RGB;
  /** Iron and steel. */
  metal: RGB;
  /** Undyed cloth (awnings, sacks). */
  cloth: RGB;
  /** Default roof for houses of this nation and era. */
  roofKind: RoofKind;
  /** Timber framing shows on walls. */
  frame: boolean;
}

/** Shared colours. */
export const COMMON = {
  soil: lin(0x6e5236),
  soilDark: lin(0x58402a),
  soilLight: lin(0x8c6c48),
  dirt: lin(0x7d6447),
  straw: lin(0xd2b56a),
  hay: lin(0xc9a74e),
  water: lin(0x5d7f86),
  waterDeep: lin(0x46646e),
  leaf: lin(0x5a7d36),
  leafDark: lin(0x3f6230),
  palmLeaf: lin(0x6b8a3a),
  rope: lin(0xb7a27a),
  ash: lin(0x3a3633),
  charred: lin(0x2b2522),
  gravel: lin(0x8f897e),
  rubble: lin(0x8c857a),
  white: lin(0xeeeae0),
  black: lin(0x222024),
  gold: lin(0xd4a72c),
  vermilion: lin(0xc8432b),
  straw2: lin(0xb89a52),
  canvas: lin(0xe4dcc4),
  oreGrey: lin(0x77736d),
  coal: lin(0x2e2d2c),
  rail: lin(0x4a4642),
  lead: lin(0x6f7b86),
  slate: lin(0x4c5562),
  slateEdge: lin(0x363d47),
  olive: lin(0x5b6440),
  lawn: lin(0x6b9a48),
  paving: lin(0xb9b1a0),
  /** Roman: Pompeian red dado, green shutters, terracotta amphorae, red brick. */
  pompeian: lin(0x8e2a1f),
  shutter: lin(0x3f5a3a),
  amphora: lin(0xb0663e),
  brick: lin(0x9c4a32),
} as const;

const S = (
  nation: NationId,
  era: number,
  c: Record<Exclude<keyof Style, 'nation' | 'era' | 'roofKind' | 'frame'>, number>,
  roofKind: RoofKind,
  frame: boolean,
): Style => ({
  nation,
  era,
  wall: lin(c.wall),
  wall2: lin(c.wall2),
  stone: lin(c.stone),
  timber: lin(c.timber),
  wood: lin(c.wood),
  fresh: lin(c.fresh),
  roof: lin(c.roof),
  roofEdge: lin(c.roofEdge),
  door: lin(c.door),
  glass: lin(c.glass),
  trim: lin(c.trim),
  accent: lin(c.accent),
  accent2: lin(c.accent2),
  ground: lin(c.ground),
  metal: lin(c.metal),
  cloth: lin(c.cloth),
  roofKind,
  frame,
});

const STYLES: Record<NationId, Style[]> = fromKits<Style[]>({
  japan: [
    S('japan', 1, { wall: 0x8b6b4a, wall2: 0x9c7a55, stone: 0x857d70, timber: 0x5a4130, wood: 0x6e5038, fresh: 0xb48d5c, roof: 0xb39858, roofEdge: 0x8c7542, door: 0x3d2c20, glass: 0x2b2420, trim: 0x6e5038, accent: 0xc8432b, accent2: 0x1d1d1f, ground: 0x8e7d5f, metal: 0x5b5752, cloth: 0xd9ccb0 }, 'thatch', false),
    S('japan', 2, { wall: 0xe9e3d3, wall2: 0xddd5c2, stone: 0x8f897e, timber: 0x3e2c22, wood: 0x6a4c35, fresh: 0xb48d5c, roof: 0x4d535c, roofEdge: 0x30353c, door: 0x3a2a20, glass: 0x2f2a28, trim: 0x3e2c22, accent: 0xb3261e, accent2: 0x1d1d1f, ground: 0xb3aa98, metal: 0x55524e, cloth: 0xe0d6bd }, 'curved', true),
    S('japan', 3, { wall: 0xf1ede3, wall2: 0xe4ddcd, stone: 0x9c968b, timber: 0x262224, wood: 0x5c4231, fresh: 0xb89263, roof: 0x3f454e, roofEdge: 0x272b31, door: 0x2c2422, glass: 0x262426, trim: 0x262224, accent: 0xb3261e, accent2: 0xc9a43a, ground: 0xbdb5a4, metal: 0x4e4c4a, cloth: 0xe6dcc4 }, 'curved', true),
    S('japan', 4, { wall: 0xbdb9b0, wall2: 0xd6d1c6, stone: 0x9a978f, timber: 0x4a4c50, wood: 0x6a5240, fresh: 0xb89263, roof: 0x3d434b, roofEdge: 0x2a2e33, door: 0x34383d, glass: 0x3d5566, trim: 0xe3e0d8, accent: 0xb3261e, accent2: 0x1d1d1f, ground: 0x7a7874, metal: 0x5f656c, cloth: 0xe6e0d0 }, 'curved', false),
  ],
  egypt: [
    S('egypt', 1, { wall: 0xa9855a, wall2: 0xbf9d6c, stone: 0xcdb98e, timber: 0x6b4f33, wood: 0x76583a, fresh: 0xb08a5a, roof: 0x9d8458, roofEdge: 0x8a6b45, door: 0x4a3524, glass: 0x2e251e, trim: 0xe3d6b8, accent: 0x1f4e9c, accent2: 0xd4a017, ground: 0xc6ab7c, metal: 0x6d5a3e, cloth: 0xe8dcbc }, 'flat', false),
    S('egypt', 2, { wall: 0xd9c9a2, wall2: 0xe6d9b9, stone: 0xc6a878, timber: 0x6b4f33, wood: 0x7a5b3c, fresh: 0xb08a5a, roof: 0xcfbd96, roofEdge: 0xb79f74, door: 0x4d3523, glass: 0x2f2822, trim: 0xf0e7d2, accent: 0x2a5ea8, accent2: 0xd4a017, ground: 0xcdbc95, metal: 0x5f5850, cloth: 0xeee4c8 }, 'flat', false),
    S('egypt', 3, { wall: 0xefe8d6, wall2: 0xe2d7bd, stone: 0xd2bf98, timber: 0x5a3f2a, wood: 0x6e5038, fresh: 0xb08a5a, roof: 0xd8ccb0, roofEdge: 0xc2b28e, door: 0x4a3322, glass: 0x2a2a2c, trim: 0x2f7d6d, accent: 0x1f4e9c, accent2: 0xd4a017, ground: 0xd3c4a0, metal: 0x5c5a58, cloth: 0xf0e8d0 }, 'flat', false),
    S('egypt', 4, { wall: 0xd8c9a8, wall2: 0xe8dcc0, stone: 0xc4b591, timber: 0x6a6f74, wood: 0x6e5a42, fresh: 0xb08a5a, roof: 0xcabb98, roofEdge: 0xa89a7a, door: 0x3f4448, glass: 0x3a5a6e, trim: 0xf2ecdc, accent: 0x1f4e9c, accent2: 0xd4a017, ground: 0x7d786e, metal: 0x6a6f74, cloth: 0xf0e8d4 }, 'flat', false),
  ],
  england: [
    S('england', 1, { wall: 0xb9a37f, wall2: 0xc7b28c, stone: 0x8e8b85, timber: 0x5a4330, wood: 0x6b5038, fresh: 0xb08a5a, roof: 0xb29455, roofEdge: 0x8a7140, door: 0x3e2e22, glass: 0x2a2420, trim: 0x5a4330, accent: 0xc8102e, accent2: 0x1b2a49, ground: 0x857659, metal: 0x5b5752, cloth: 0xd8ccae }, 'thatch', false),
    S('england', 2, { wall: 0xe8e1d0, wall2: 0xdcd3bf, stone: 0x9d978b, timber: 0x2f2621, wood: 0x6b5038, fresh: 0xb08a5a, roof: 0xb4975a, roofEdge: 0x8f7644, door: 0x3e2e22, glass: 0x2c2a2a, trim: 0x2f2621, accent: 0xc8102e, accent2: 0x1b2a49, ground: 0x8f846b, metal: 0x55524e, cloth: 0xe0d6bc }, 'thatch', true),
    S('england', 3, { wall: 0x9b4b36, wall2: 0xa65a42, stone: 0xd6cebd, timber: 0x3a2e28, wood: 0x6b5038, fresh: 0xb08a5a, roof: 0x4a5562, roofEdge: 0x363e48, door: 0x1b2a49, glass: 0x2c3138, trim: 0xefede6, accent: 0xc8102e, accent2: 0x1b2a49, ground: 0x8b867b, metal: 0x4a4a4c, cloth: 0xe4dcc6 }, 'slate', false),
    S('england', 4, { wall: 0x8c4636, wall2: 0xb7b3aa, stone: 0xbab6ad, timber: 0x55595f, wood: 0x6b5442, fresh: 0xb08a5a, roof: 0x474d55, roofEdge: 0x33383e, door: 0x1b2a49, glass: 0x3f5768, trim: 0xe9e6de, accent: 0xc8102e, accent2: 0x1b2a49, ground: 0x6e6c68, metal: 0x5d636a, cloth: 0xe6e0d2 }, 'slate', false),
  ],
  // Rome: terracotta tile roofs in every era. Era 1 tufa and daub, 2 cream stucco on a travertine
  // plinth with marble trim, 3 Roman ochre stucco (Renaissance and Baroque), 4 travertine and ochre.
  rome: [
    S('rome', 1, { wall: 0xb7a07a, wall2: 0xc4ad86, stone: 0x9a8a6c, timber: 0x5a4130, wood: 0x6e5038, fresh: 0xb08a5a, roof: 0xa65a3c, roofEdge: 0x7e3f28, door: 0x3e2c20, glass: 0x2a2420, trim: 0x7a6448, accent: 0x7d1a1a, accent2: 0xc9a227, ground: 0x8e7d5f, metal: 0x5b5752, cloth: 0xd8ccae }, 'tile', false),
    S('rome', 2, { wall: 0xe6dcc6, wall2: 0xd8ccb0, stone: 0xcfc6b0, timber: 0x4a3426, wood: 0x6b5038, fresh: 0xb08a5a, roof: 0xb4552f, roofEdge: 0x86391f, door: 0x4a3020, glass: 0x2c2622, trim: 0xf0ebe0, accent: 0x7d1a1a, accent2: 0xc9a227, ground: 0xb8ad94, metal: 0x55524e, cloth: 0xe2d7bc }, 'tile', false),
    S('rome', 3, { wall: 0xd8a564, wall2: 0xe6cfa2, stone: 0xd9d0bb, timber: 0x3e2e24, wood: 0x6b5038, fresh: 0xb08a5a, roof: 0xae5536, roofEdge: 0x83402a, door: 0x3d2a1e, glass: 0x2c3036, trim: 0xf0eadc, accent: 0x7d1a1a, accent2: 0xc9a227, ground: 0xb5ab98, metal: 0x4a4a4c, cloth: 0xe6dcc4 }, 'tile', false),
    S('rome', 4, { wall: 0xe4ddca, wall2: 0xd2a86c, stone: 0xd3ccba, timber: 0x55595f, wood: 0x6b5442, fresh: 0xb08a5a, roof: 0xa9573a, roofEdge: 0x7f4330, door: 0x3a3d40, glass: 0x3d5566, trim: 0xf2eee4, accent: 0x7d1a1a, accent2: 0xc9a227, ground: 0x77736d, metal: 0x5d636a, cloth: 0xe6e0d2 }, 'tile', false),
  ],
});

/** Materials of a nation in an art era (1 to 4). */
export function styleOf(nation: NationId, era: number): Style {
  const list = STYLES[nation];
  return list[Math.max(1, Math.min(4, Math.round(era))) - 1]!;
}

type Local = Record<'wall' | 'wall2' | 'stone' | 'timber' | 'roof' | 'roofEdge' | 'trim' | 'accent' | 'accent2' | 'ground', number> & { roofKind: RoofKind; frame: boolean };

/**
 * Materials of the expansion nations for the buildings they build with the shared kit (mines, camps, forts,
 * walls). They match the nation's own town buildings, so a mine doesn't look like it came from the source kit.
 */
const LOCAL: Record<ExpansionId, Local> = {
  // Fitted grey stone under steep rush thatch.
  inca: { wall: 0x9c9082, wall2: 0xb0a28d, stone: 0x7f766a, timber: 0x804729, roof: 0xc98c3a, roofEdge: 0x966325, trim: 0x7a4a2c, accent: 0x992718, accent2: 0xf5bb42, ground: 0xb08d62, roofKind: 'thatch', frame: false },
  // Lime plaster, flat roofs, red and green trim.
  mexica: { wall: 0xeacfa6, wall2: 0xf3e2c4, stone: 0xa58f75, timber: 0x804729, roof: 0xb9683f, roofEdge: 0x992718, trim: 0xb8432a, accent: 0x126f68, accent2: 0xf5bb42, ground: 0xc0a47c, roofKind: 'flat', frame: false },
  // Elm bark on poles.
  haudenosaunee: { wall: 0x9a6236, wall2: 0xb07a48, stone: 0x8b7b66, timber: 0x533521, roof: 0x8a5d38, roofEdge: 0x5a3b24, trim: 0x533521, accent: 0x664388, accent2: 0xffedbc, ground: 0x916238, roofKind: 'thatch', frame: true },
  // Pale felt on a red-brown frame.
  mongols: { wall: 0xe9d9b8, wall2: 0xf6e8cc, stone: 0x93806a, timber: 0x8a4a2f, roof: 0xd9c49c, roofEdge: 0x935235, trim: 0x935235, accent: 0x158489, accent2: 0xf6b745, ground: 0xb09c68, roofKind: 'slate', frame: true },
  // Cream plaster between red posts, dark curved tiles.
  chinese: { wall: 0xe9d5ab, wall2: 0xefe6cd, stone: 0xaa9c87, timber: 0xa5301c, roof: 0x47556a, roofEdge: 0x2c3646, trim: 0xb9341c, accent: 0xb9341c, accent2: 0xf5be55, ground: 0xb4a187, roofKind: 'curved', frame: true },
  // Sandstone and crimson tiles.
  khmer: { wall: 0xbb8656, wall2: 0xcb9c6c, stone: 0x96704c, timber: 0x804729, roof: 0xa93222, roofEdge: 0xd59a38, trim: 0xd59a38, accent: 0x992718, accent2: 0xf5bb42, ground: 0xb88a5c, roofKind: 'slate', frame: false },
  // Mudbrick with turquoise glaze.
  persians: { wall: 0xd6a073, wall2: 0xf0d3a4, stone: 0xb6845f, timber: 0x794329, roof: 0xd9b184, roofEdge: 0x109496, trim: 0x109496, accent: 0x224376, accent2: 0xf2b749, ground: 0xc59968, roofKind: 'flat', frame: false },
  // Pale stone and brick, terracotta tiles.
  byzantines: { wall: 0xefd9b0, wall2: 0xaa4931, stone: 0xc7b5a3, timber: 0x744329, roof: 0xce6039, roofEdge: 0x96401f, trim: 0xaa4931, accent: 0x82376b, accent2: 0xf7be46, ground: 0xbfa98d, roofKind: 'tile', frame: false },
  // Logs, plank roofs, ochre and blue trim.
  kievan_rus: { wall: 0x8f5a34, wall2: 0xa8713f, stone: 0x8f8578, timber: 0x5d3822, roof: 0x7b3a28, roofEdge: 0x54271b, trim: 0xe0b35a, accent: 0x2c5f86, accent2: 0xf2b749, ground: 0x86603c, roofKind: 'slate', frame: true },
};

const locals = new Map<string, Style>();

/** Materials of a nation's shared-kit buildings: an expansion nation's own, else the kit's style itself. */
export function localStyleOf(nation: NationId, era: number): Style {
  const base = styleOf(nation, era);
  if (!isExpansion(nation)) return base;
  const key = `${nation}:${base.era}`;
  let s = locals.get(key);
  if (s === undefined) {
    const { roofKind, frame, ...c } = LOCAL[nation];
    s = { ...base, nation, roofKind, frame };
    for (const k of Object.keys(c) as (keyof typeof c)[]) s[k] = lin(c[k]);
    locals.set(key, s);
  }
  return s;
}

/** Mix two colours. */
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Scale a colour's brightness. */
export function tone(a: RGB, k: number): RGB {
  return [a[0] * k, a[1] * k, a[2] * k];
}
