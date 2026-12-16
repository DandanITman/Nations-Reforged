// Fort looks per nation and art era (GDD 8.4 to 8.6, docs/TECH.md 23.4): which wall, tower and gate
// forms a style uses, its nominal sizes (from data/forts FORT_STYLES) and its colours. Colours are
// linear RGB like the building kit; most come from the building style of the same nation and era.

import { fromKits } from '../../data/nations';
import { FORT_STYLES, GATE_WIDTH, TOWER_SIZE, type WallMaterial } from '../../data/forts';
import type { NationId } from '../../data/nations';
import { COMMON, mix, styleOf, tone, type Style } from '../buildings/kit/style';
import { lin, type RGB } from '../world/palette';

/** Wall forms. */
export type WallKind =
  /** Japan era 1: pointed log stockade on a low bank. */
  | 'palisade'
  /** England era 1: ringwork bank and ditch with a palisade on top. */
  | 'ringwork'
  /** Egypt era 1: battered mudbrick with rounded merlons. */
  | 'mudbrick'
  /** Japan era 2: battered ishigaki base, white plaster wall, dark tile cap. */
  | 'ishigaki'
  /** Egypt era 2: limestone curtain with stepped merlons. */
  | 'curtainEg'
  /** England era 2: grey stone curtain with crenellations. */
  | 'curtainEn'
  /** Era 3 Japan and Egypt: low angled earth rampart with a stone revetment. */
  | 'earthwork'
  /** England era 3: brick-faced rampart with a stone coping. */
  | 'brick'
  /** Japan era 4: concrete wall with slits and sandbags. */
  | 'concrete'
  /** Egypt era 4: sand berm. */
  | 'berm'
  /** England era 4: Hesco basket line. */
  | 'hesco';

export type TowerKind = 'woodYagura' | 'timberTower' | 'roundMud' | 'yagura' | 'roundStone' | 'keep' | 'romanTower' | 'bastion' | 'pillbox';
export type GateKind = 'woodGate' | 'timberGatehouse' | 'pylonGate' | 'yaguraMon' | 'twinTower' | 'romanGate' | 'rampartGate' | 'barrier';

export interface FortLook {
  nation: NationId;
  era: number;
  material: WallMaterial;
  /** Building kit style of the same nation and era (roofs, timber, banners). */
  s: Style;
  wall: WallKind;
  tower: TowerKind;
  gate: GateKind;
  /**
   * Nominal sizes (m): wall height and thickness, tower height and side, gate opening, depth and
   * height. gateD and gateH are the depth and gatehouse height the Fortify planner gives gates
   * (sim/forts), so a planned gate stands at scale 1: round towers stay round and its side walls
   * meet the walls beside it at their height and thickness.
   */
  wallH: number;
  wallT: number;
  towerH: number;
  towerS: number;
  gateW: number;
  gateD: number;
  gateH: number;
  /** Main wall face, secondary face (upper courses, plaster), base or revetment, coping and merlons. */
  face: RGB;
  face2: RGB;
  base: RGB;
  cap: RGB;
  /** Earth banks and fills, and the top of earthworks (grass or sand). */
  earth: RGB;
  top: RGB;
  /** Logs and boards, structural timber, dark openings, iron, sandbags. */
  wood: RGB;
  timber: RGB;
  dark: RGB;
  metal: RGB;
  bag: RGB;
}

const GRASS = lin(0x6f9147);
const GRASS_DARK = lin(0x5e7f3c);
const SAND = lin(0xd6c398);
const SANDBAG = lin(0xb8a479);
const CONCRETE = lin(0xa9a69e);
const MUD = lin(0xa9855a);
/** Rome: turf on the camp rampart, Theodosian limestone, Roman brick, a paler Hesco fill. */
const TURF = lin(0x6a8a44);
const LIMESTONE_RO = lin(0xd3c9b1);
const BRICK_RO = lin(0x9a4a33);
const FILL_RO = lin(0xc9c0a8);
const OPENING = lin(0x26221f);

/** Gatehouse height for a wall height: the Fortify planner's rule (sim/forts/ring gateHeight). */
export const gateHeightOf = (wallH: number): number => Math.round(Math.max(wallH * 1.3, wallH + 1) * 10) / 10;

/** Gate depth for a wall thickness: the Fortify planner's rule (sim/forts gateD, GATE_DEPTH_MIN 4). */
export const gateDepthOf = (wallT: number): number => Math.max(4, wallT + 1);

function make(nation: NationId, era: number): FortLook {
  const st = FORT_STYLES[nation][era - 1]!;
  const s = styleOf(nation, era);
  const L: FortLook = {
    nation,
    era,
    material: st.material,
    s,
    wall: 'palisade',
    tower: 'woodYagura',
    gate: 'woodGate',
    wallH: st.wallHeight,
    wallT: st.wallThickness,
    towerH: st.towerHeight,
    towerS: TOWER_SIZE[era] ?? 5,
    gateW: GATE_WIDTH,
    gateD: gateDepthOf(st.wallThickness),
    gateH: gateHeightOf(st.wallHeight),
    face: s.wall,
    face2: s.wall2,
    base: s.stone,
    cap: tone(s.stone, 0.92),
    earth: COMMON.soil,
    top: GRASS,
    wood: s.wood,
    timber: s.timber,
    dark: OPENING,
    metal: s.metal,
    bag: SANDBAG,
  };
  if (nation === 'rome') {
    // Rome: a legion camp's turf rampart and palisade, the Theodosian land walls (limestone banded with
    // brick, square towers, an arched gate between square towers), a brick curtain with travertine
    // courses and angled bastions (the Renaissance walls), a modern concrete line in travertine tones.
    if (era === 1) Object.assign(L, { wall: 'ringwork', tower: 'timberTower', gate: 'timberGatehouse', face: s.wood, face2: s.fresh, earth: tone(COMMON.soil, 1.05), top: TURF });
    else if (era === 2) Object.assign(L, { wall: 'curtainEn', tower: 'romanTower', gate: 'romanGate', face: LIMESTONE_RO, face2: tone(LIMESTONE_RO, 1.04), base: tone(LIMESTONE_RO, 0.88), cap: tone(LIMESTONE_RO, 0.95) });
    else if (era === 3) Object.assign(L, { wall: 'curtainEn', tower: 'bastion', gate: 'rampartGate', face: BRICK_RO, face2: tone(BRICK_RO, 1.08), base: LIMESTONE_RO, cap: LIMESTONE_RO, earth: COMMON.soil, top: GRASS });
    else Object.assign(L, { wall: 'concrete', tower: 'pillbox', gate: 'barrier', face: FILL_RO, face2: tone(FILL_RO, 1.06), base: tone(FILL_RO, 0.9), cap: tone(FILL_RO, 0.95), earth: COMMON.soil, top: GRASS });
    return L;
  }
  if (era === 1) {
    if (nation === 'japan') {
      Object.assign(L, { wall: 'palisade', tower: 'woodYagura', gate: 'woodGate', face: s.wood, face2: s.fresh, earth: COMMON.soil, top: GRASS_DARK });
    } else if (nation === 'england') {
      Object.assign(L, { wall: 'ringwork', tower: 'timberTower', gate: 'timberGatehouse', face: s.wood, face2: s.fresh, earth: COMMON.soilLight, top: GRASS });
    } else {
      Object.assign(L, { wall: 'mudbrick', tower: 'roundMud', gate: 'pylonGate', face: MUD, face2: s.wall2, base: tone(MUD, 0.9), cap: s.wall2, earth: lin(0xb8996a) });
    }
  } else if (era === 2) {
    if (nation === 'japan') {
      Object.assign(L, { wall: 'ishigaki', tower: 'yagura', gate: 'yaguraMon', face: s.stone, face2: s.wall, base: s.stone, cap: s.roof });
    } else if (nation === 'egypt') {
      Object.assign(L, { wall: 'curtainEg', tower: 'roundStone', gate: 'twinTower', face: s.wall, face2: s.wall2, base: s.stone, cap: s.wall2 });
    } else {
      Object.assign(L, { wall: 'curtainEn', tower: 'keep', gate: 'twinTower', face: s.stone, face2: tone(s.stone, 1.06), base: tone(s.stone, 0.9), cap: tone(s.stone, 0.95) });
    }
  } else if (era === 3) {
    if (nation === 'england') {
      Object.assign(L, { wall: 'brick', tower: 'bastion', gate: 'rampartGate', face: s.wall, face2: s.wall2, base: s.stone, cap: s.stone, earth: COMMON.soil, top: GRASS });
    } else if (nation === 'japan') {
      Object.assign(L, { wall: 'earthwork', tower: 'bastion', gate: 'rampartGate', face: s.stone, face2: tone(s.stone, 1.05), base: s.stone, cap: tone(s.stone, 0.88), earth: COMMON.soil, top: GRASS });
    } else {
      Object.assign(L, { wall: 'earthwork', tower: 'bastion', gate: 'rampartGate', face: s.stone, face2: s.wall2, base: s.stone, cap: s.trim, earth: lin(0xc2a878), top: lin(0xcdb68a) });
    }
  } else {
    if (nation === 'japan') {
      Object.assign(L, { wall: 'concrete', tower: 'pillbox', gate: 'barrier', face: CONCRETE, face2: tone(CONCRETE, 1.06), base: tone(CONCRETE, 0.9), cap: tone(CONCRETE, 0.95), earth: COMMON.soil, top: GRASS_DARK });
    } else if (nation === 'egypt') {
      Object.assign(L, { wall: 'berm', tower: 'pillbox', gate: 'barrier', face: SAND, face2: tone(SAND, 0.93), base: mix(CONCRETE, SAND, 0.4), cap: mix(CONCRETE, SAND, 0.3), earth: SAND, top: tone(SAND, 1.04) });
    } else {
      Object.assign(L, { wall: 'hesco', tower: 'pillbox', gate: 'barrier', face: lin(0xbfae84), face2: lin(0xd2c39b), base: CONCRETE, cap: tone(CONCRETE, 0.95), earth: lin(0xc9b68a), top: lin(0xd8c8a0), metal: lin(0x5f5b52) });
    }
  }
  return L;
}

const LOOKS: Record<NationId, FortLook[]> = fromKits<FortLook[]>({
  japan: [1, 2, 3, 4].map((e) => make('japan', e)),
  egypt: [1, 2, 3, 4].map((e) => make('egypt', e)),
  england: [1, 2, 3, 4].map((e) => make('england', e)),
  rome: [1, 2, 3, 4].map((e) => make('rome', e)),
});

/** The fort look of a nation in an art era (1 to 4, clamped). */
export function lookOf(nation: NationId, era: number): FortLook {
  return LOOKS[nation][Math.max(1, Math.min(4, Math.round(era))) - 1]!;
}

/** Wooden styles burn (effects draw the fire): palisades and timber towers. */
export const isWooden = (l: FortLook): boolean => l.era === 1 && l.nation !== 'egypt';
