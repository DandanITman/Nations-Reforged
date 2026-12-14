// Colours of the rare resource props and markers (docs/TECH.md section 31). Authored as sRGB hex and
// stored linear, like the world palette and the building kit.

import type { RareKind } from '../../data/rares';
import { lin } from '../world/palette';

/** Marker colour of each kind (sRGB hex), for the strategic marker and anyone who marks the sites. */
export const RARE_COLORS: Record<RareKind, number> = {
  horses: 0xa8642e,
  spices: 0xe2731c,
  silk: 0xc0469a,
  gems: 0x3cb8e6,
  wine: 0x8a2346,
  salt: 0xf2f0ea,
};

/** The base of a marker nobody works (linear). */
export const UNWORKED = lin(0xd8d2c0);

/** Shared prop colours (linear). */
export const RC = {
  hoof: lin(0x2b2420),
  rope: lin(0xb39b6c),
  post: lin(0x5c4632),
  trampled: lin(0x8d7a55),
  meadow: lin(0x7c9447),
  dust: lin(0xa48a5c),
  burlap: lin(0xbfa26a),
  burlapDark: lin(0x9c8152),
  reed: lin(0xb89d5e),
  terracotta: lin(0xa5552f),
  paprika: lin(0xb32d1c),
  turmeric: lin(0xe3ab1e),
  saffron: lin(0xe2661b),
  cardamom: lin(0x6f8c2c),
  cinnamon: lin(0x8c4a22),
  crimson: lin(0xa3243a),
  silkGold: lin(0xd8a534),
  teal: lin(0x2b8a88),
  violet: lin(0x77408f),
  ivory: lin(0xeee4cb),
  loom: lin(0x6e4f34),
  mulberry: lin(0x4f7a30),
  rock: lin(0x7d766c),
  rockDark: lin(0x625c55),
  scree: lin(0x8a8070),
  amethyst: lin(0x9a62dc),
  sapphire: lin(0x4479e0),
  emerald: lin(0x2fb27c),
  ruby: lin(0xcf3550),
  vineSoil: lin(0x76593a),
  vineLeaf: lin(0x587f2e),
  vineLeafDark: lin(0x46692a),
  grape: lin(0x4b1f4a),
  vineWood: lin(0x5a412c),
  saltWhite: lin(0xf3f1ea),
  saltCrust: lin(0xe2ddd0),
  brine: lin(0xb5cbcd),
  saltBund: lin(0x8e8371),
  saltFlat: lin(0xa39a86),
  stallWood: lin(0x7a5a3c),
  stallTimber: lin(0x4f3b2a),
  canvas: lin(0xe4dcc4),
} as const;
