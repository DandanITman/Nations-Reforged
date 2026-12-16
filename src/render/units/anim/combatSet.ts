// Combat clip set of one visual (docs/TECH.md sections 15.8, 22.4 and 23.4): every clip a soldier of
// that visual can play (civil units' work clips too), baked once against its carry pose and the
// measured axes of the items in its hands, then shared by every soldier of the visual. Sets with the
// same weapon family, shield, mount, variant and item axes are cached and shared between visuals.
// A unit type can refine its family's set (pikes and axes fight differently from spears and bills;
// siege crews work their own engine), so the renderer asks for a set per unit type.

import type { GunId, WeaponKind } from '../../../data/units';
import type { MeleeWeaponId } from '../../../data/weapons';
import type { BuiltVisual, HeldItem } from '../build';
import { Bone, bonePoint, BONES_SIZE, GRIP, solvePose } from '../rig';
import { TOOL_AXIS } from '../visuals/civilGear';
import { ToolGroup } from '../visuals/types';
import { SHOULDER_R } from '../visuals/gear';
import type { ActClip, ItemSpan } from './act';
import { forearmAxis, type V3 } from './armIk';
import { carryFor, type Carry } from './carry';
import { SHIELD_NORMAL, u, type SetCtx } from './clipKit';
import { bodyClips } from './clipsBody';
import { engineCrewClips, engineGroup, type CrewClips } from './clipsCrew';
import { abilityClips, kneelGunClips } from './clipsAbility';
import { isPike, meleeClips, rushClips, type MeleeClips } from './clipsMelee';
import { testudoClips, type TestudoClips } from './clipsTestudo';
import { rallyClips } from './clipsRally';
import { crewClips, rangedClips, type RangedClips } from './clipsRanged';
import { slingClips } from './clipsSling';
import { throwClips } from './clipsThrow';
import { torchClip } from './clipsTorch';
import { workClips, type WorkClips } from './clipsWork';

/**
 * Item groups of things thrown from the hand (see visuals/types.ts ToolGroup): a visual puts the fire
 * pot in hand (group ITEM_POT) and the stone in a loaded sling's pouch (ITEM_STONE) in these groups,
 * and render shows them only while they are in hand.
 */
export const ITEM_POT = ToolGroup.Pot;
export const ITEM_STONE = ToolGroup.Stone;

export interface CombatSet {
  readonly kind: WeaponKind;
  readonly shield: boolean;
  readonly mounted: boolean;
  /** The carry pose the clips are baked against (riders hold the reins with a free hand). */
  readonly carry: Carry;
  /** Held item axes in forearm space and fist-to-tip reaches (m), as baked. */
  readonly axisR: V3 | null;
  readonly axisL: V3 | null;
  readonly reachR: number;
  readonly reachL: number;
  /** Fist to butt of the right hand's shaft (m), as measured; 0 when it ends at the fist. */
  readonly buttR: number;
  /** Fighting stance (cyclic): melee duels and the shooting stance. */
  readonly ready: ActClip;
  /** Stance when in action but not in a duel, where it differs (gun and engine crews by their piece), or null. */
  readonly standby: ActClip | null;
  /** Swing and thrust variants, picked per soldier and swing. */
  readonly swings: readonly ActClip[];
  readonly rush: readonly [ActClip, ActClip] | null;
  readonly block: ActClip;
  readonly aim: ActClip | null;
  readonly fire: ActClip | null;
  /** Reload variants (gun crews alternate ramming and loading by slot); empty when none. */
  readonly reload: readonly ActClip[];
  readonly brace: ActClip;
  /** Set Spears (play-test round 10b, clipsAbility.ts): the front rank's kneel and the second rank's levelled spears. */
  readonly kneel: ActClip;
  readonly level: ActClip;
  /** England's Hollow Square (round 10b, clipsAbility.ts): the outer row's kneeling aim and shot, or null without a gun. */
  readonly kneelAim: ActClip | null;
  readonly kneelFire: ActClip | null;
  /** Fired ranks drop under the next rank's volley during the first part of their reload. */
  readonly duck: ActClip | null;
  /** Japan's Kirikomi (round 16, clipsAbility.ts): the charge carry with the blade raised (sword sets; else the charge). */
  readonly raised: ActClip;
  readonly hit: ActClip;
  /** Weapon carried into a charge (held layer). */
  readonly charge: ActClip;
  readonly flee: ActClip;
  /** Knockdown without a ragdoll: a canned fall (far soldiers) or a rider rocked in the saddle. */
  readonly knock: ActClip;
  /** A rider or a chariot fighter rocked by a knockdown: he stays on his horse or his car. */
  readonly rock: ActClip;
  readonly getUpBack: ActClip;
  readonly getUpFront: ActClip;
  readonly fallBack: ActClip;
  readonly fallFwd: ActClip;
  readonly crumple: ActClip;
  /** Additive reactions. */
  readonly flinch: ActClip;
  readonly jolt: ActClip;
  readonly evade: ActClip;
  /** Work clips of civil units on foot (tools: farm, wood, mine, building; staffs: reading), or null. */
  readonly work: WorkClips | null;
  /** Siege engine crews: their engine's work on both sides of it, or null. */
  readonly crew: CrewClips | null;
  /** Item group of a thrown item in the right hand (ITEM_POT, ITEM_STONE), or 0. */
  readonly itemGroup: number;
  /** Torch thrown at a building with the free arm (play-test round 2, clipsTorch.ts), or null for crews. */
  readonly torch: ActClip | null;
  /**
   * A right-arm overhand throw for sets with no ranged clips (Rome's pila, round 10b: the sim's 'fire'
   * on a sword or spear man), or null for sets with their own fire clip and for crews.
   */
  readonly hurl: ActClip | null;
  /** The general's rally (TECH 33.x): the cheer every soldier gives, and the general's sword point. */
  readonly cheer: ActClip;
  readonly point: ActClip;
  /** Rome's shield lock (play-test round 8): the testudo stances by place in the block (clipsTestudo.ts), or null without a shield on foot. */
  readonly lock: TestudoClips | null;
}

/** What a unit type adds to its visual's family (see SetCtx). */
export interface SetOptions {
  /** Keep horizontal crossbows level. The most distant limb is sideways, unlike an upright bow. */
  horizontalBow?: boolean;
  melee?: MeleeWeaponId | null;
  gun?: GunId | null;
}

/** Authored direction of the right hand item in the carry pose (model space), per weapon family. */
function assumedAxisR(kind: WeaponKind, grip: V3): V3 | null {
  switch (kind) {
    case 'spear':
    case 'gun':
    case 'lance':
      return [0, 1, 0];
    case 'polearm':
    case 'rammer':
      return u(SHOULDER_R[0] - grip[0], SHOULDER_R[1] - grip[1], SHOULDER_R[2] - grip[2]);
    case 'sword':
      return u(-0.05, 0.85, 0.52);
    case 'tool':
      return TOOL_AXIS;
    case 'staff':
      return [0, 1, 0];
    // A sling hangs from the fist; its cords run on from the forearm.
    case 'sling':
      return [0, -1, 0];
    case 'bow':
    case 'throw':
    // Guard animals never use humanoid clips (render/units/beast draws them).
    case 'bite':
    case 'crew':
      return null;
  }
}

/**
 * A hand's item axis in forearm space: the measured fist-to-tip direction, turned to agree with the
 * authored direction (a staff held in the middle has two tips), or the authored one when no item
 * was measured.
 */
function handAxis(carryBones: Float32Array, left: boolean, measured: HeldItem | null, assumed: V3 | null): V3 | null {
  if (!assumed) return null;
  const a = forearmAxis(carryBones, left, assumed);
  if (!measured) return a;
  const m = measured.axis;
  const flip = m[0] * a[0] + m[1] * a[1] + m[2] * a[2] < 0 ? -1 : 1;
  return [m[0] * flip, m[1] * flip, m[2] * flip];
}

/** Item vertices farther than this (m) off the item's axis are not its shaft. */
const SHAFT_RADIUS = 0.06;
const butts = new WeakMap<BuiltVisual, number>();

/**
 * Fist to butt (m) of the right hand's shaft: the farthest vertex behind the fist along `axis` that
 * lies on the shaft (forearm bone space, item group 0). 0 when there is no item.
 */
function measureButt(built: BuiltVisual, axis: V3 | null): number {
  if (axis === null || built.heldR === null) return 0;
  const known = butts.get(built);
  if (known !== undefined) return known;
  const pos = built.geometry.getAttribute('position');
  const part = built.geometry.getAttribute('rwPart');
  let back = 0;
  if (pos !== undefined && part !== undefined) {
    for (let i = 0; i < pos.count; i++) {
      if (Math.round(part.getX(i)) !== Bone.ForearmR) continue;
      const dx = pos.getX(i) - GRIP[0];
      const dy = pos.getY(i) - GRIP[1];
      const dz = pos.getZ(i) - GRIP[2];
      const s = dx * axis[0] + dy * axis[1] + dz * axis[2];
      if (s >= -back) continue;
      if (dx * dx + dy * dy + dz * dz - s * s > SHAFT_RADIUS * SHAFT_RADIUS) continue;
      back = -s;
    }
  }
  butts.set(built, back);
  return back;
}

/** Pouch distance (m) a sling's clips assume when the visual does not say. */
const SLING_REACH = 0.65;

/**
 * The item span whose clips must stay clear of the body: pole weapons by their measured shaft, and
 * slings. Swords, bows, guns and tools keep their clips as authored.
 */
function clearanceOf(weapon: WeaponKind, reachR: number, buttR: number): ItemSpan | null {
  if (weapon === 'sling') return { butt: 0, reach: reachR > 0.2 ? reachR : SLING_REACH };
  if ((weapon === 'spear' || weapon === 'polearm') && reachR > 0.3) return { butt: buttR, reach: reachR };
  return null;
}

const cache = new Map<string, CombatSet>();
const r2 = (v: V3 | null): string => (v ? `${v[0].toFixed(2)},${v[1].toFixed(2)},${v[2].toFixed(2)}` : '-');

/** The variant of a family a unit type plays: pikes, axes, and each crew's engine work. */
function variantOf(ctx: SetCtx): string {
  if (ctx.kind === 'spear' && isPike(ctx)) return 'pike';
  if (ctx.kind === 'polearm' && ctx.melee === 'axe') return 'axe';
  if (ctx.kind === 'crew') return engineGroup(ctx.gun);
  return '-';
}

/**
 * The combat clip set for a visual (weapon family and shield from its def, items from its build),
 * refined by the unit type's melee weapon and engine (`opts`).
 */
export function combatSetFor(weapon: WeaponKind, shield: boolean, mounted: boolean, built: BuiltVisual, opts: SetOptions = {}): CombatSet {
  // Items are authored in the foot carry pose, so their axes come from it.
  const authored = carryFor(weapon, shield);
  const bones = new Float32Array(BONES_SIZE);
  solvePose(authored.base, bones);
  const g = { x: 0, y: 0, z: 0 };
  bonePoint(bones, Bone.ForearmR, GRIP, g);
  const gripR: V3 = [g.x, g.y, g.z];
  // The offset bayonet, tool heads, books and streamers would tilt a measured axis.
  const measuredR = weapon === 'tool' || weapon === 'staff' || weapon === 'gun' ? null : built.heldR;
  const axisR = handAxis(bones, false, measuredR, assumedAxisR(weapon, gripR));
  const axisL = weapon === 'bow' ? handAxis(bones, true, opts.horizontalBow ? null : built.heldL, [0, 1, 0.1]) : shield ? forearmAxis(bones, true, SHIELD_NORMAL) : null;
  const reachR = built.heldR?.reach ?? 0;
  const reachL = built.heldL?.reach ?? 0;
  const buttR = weapon === 'spear' || weapon === 'polearm' ? measureButt(built, axisR) : 0;
  const ctx: SetCtx = {
    carry: carryFor(weapon, shield, mounted),
    axisR,
    axisL,
    kind: weapon,
    shield,
    mounted,
    reachR,
    reachL,
    buttR,
    melee: opts.melee ?? null,
    gun: opts.gun ?? null,
    clearance: clearanceOf(weapon, reachR, buttR),
  };
  const variant = variantOf(ctx);
  // Clips kept clear of the body depend on the shaft behind the fist too, so its length is in the key.
  const key = `${weapon}:${shield ? 1 : 0}:${mounted ? 1 : 0}:${r2(axisR)}:${r2(axisL)}:${reachR.toFixed(1)}:${variant}:${ctx.clearance ? ctx.clearance.butt.toFixed(1) : '-'}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const set = build(ctx);
  cache.set(key, set);
  return set;
}

function build(ctx: SetCtx): CombatSet {
  const body = bodyClips(ctx);
  const rally = rallyClips(ctx);
  let r: RangedClips | null = null;
  let crew: CrewClips | null = null;
  switch (ctx.kind) {
    case 'bow':
    case 'gun':
      r = rangedClips(ctx);
      break;
    case 'sling':
      r = slingClips(ctx);
      break;
    case 'throw':
      r = throwClips(ctx);
      break;
    case 'crew':
      crew = engineCrewClips(ctx);
      break;
    default:
      break;
  }
  const fight: MeleeClips = r ?? crew ?? meleeClips(ctx);
  const setSpears = abilityClips(ctx, fight, ctx.kind === 'spear' && isPike(ctx));
  const side = crew !== null ? crew.sides[0] : null;
  const kneelGun = ctx.kind === 'gun' && r !== null && r.aim !== null && r.fire !== null ? kneelGunClips(ctx, r.aim, r.fire) : null;
  const standby = side !== null ? side.standby : (fight.standby ?? null);
  // Gun crews serve the gun with the rammer: ramming and loading, laying it, the flinch at the shot.
  const gunCrew = ctx.kind === 'rammer' ? crewClips(ctx, (standby ?? fight.ready).keys[0]!.pose) : null;
  return {
    kind: ctx.kind,
    shield: ctx.shield,
    mounted: ctx.mounted,
    carry: ctx.carry,
    axisR: ctx.axisR,
    axisL: ctx.axisL,
    reachR: ctx.reachR,
    reachL: ctx.reachL,
    buttR: ctx.buttR ?? 0,
    ready: fight.ready,
    standby,
    swings: fight.swings,
    rush: rushClips(ctx),
    block: fight.block,
    aim: side !== null ? side.aim : (gunCrew?.aim ?? r?.aim ?? null),
    fire: side !== null ? side.fire : (gunCrew?.fire ?? r?.fire ?? null),
    reload: side !== null ? side.reload : (gunCrew?.reload ?? r?.reload ?? []),
    brace: fight.brace,
    kneel: setSpears.kneel,
    level: setSpears.level,
    raised: setSpears.raised,
    kneelAim: kneelGun?.aim ?? null,
    kneelFire: kneelGun?.fire ?? null,
    duck: kneelGun?.duck ?? null,
    hit: body.hit,
    charge: fight.charge,
    flee: body.flee,
    knock: ctx.mounted ? body.saddleRock : body.fallBack,
    rock: body.saddleRock,
    getUpBack: body.getUpBack,
    getUpFront: body.getUpFront,
    fallBack: body.fallBack,
    fallFwd: body.fallFwd,
    crumple: body.crumple,
    flinch: body.flinch,
    jolt: body.jolt,
    evade: body.evade,
    work: workClips(ctx),
    crew,
    itemGroup: ctx.kind === 'throw' ? ITEM_POT : ctx.kind === 'sling' ? ITEM_STONE : 0,
    torch: torchClip(ctx),
    hurl: r === null && crew === null ? torchClip(ctx, true) : null,
    cheer: rally.cheer,
    point: rally.point,
    lock: r === null && crew === null ? testudoClips(ctx, fight.ready) : null,
  };
}
