// Render-side animation state for one soldier, keyed by soldier id. The sim never sees it.

import { hash01 } from '../../../core/rng';
import type { Soldier, SoldierAction } from '../../../sim/types';
import type { Ragdoll } from '../ragdoll/Ragdoll';
import { BONES_SIZE } from '../rig';
import type { VisualBatch } from '../VisualBatch';
import type { BladePath } from '../BladeTrails';
import type { ActClip } from './act';
import { Lock } from './clipsTestudo';
import { Work } from './clipsWork';
import type { CombatSet } from './combatSet';
import type { LocoWeights } from './loco';

/** Floats of foot lock state per foot (see `feet`). */
export const FOOT_STATE = 11;

/** One playing action clip. */
export class ActLayer {
  clip: ActClip | null = null;
  /** Sim time the clip started (s). */
  start = 0;
  /** Playback rate and loop region repeats (reloads stretch to the reload time). */
  rate = 1;
  loops = 1;
  /** Clip time lost to hit-stop freezes (s). */
  stall = 0;
  /** Blend weight. */
  w = 0;
  /** Fading out: the action ended or a new one replaced it. */
  out = false;

  /** Clip-local play time (before loop mapping) at sim time `now`. */
  time(now: number): number {
    const t = (now - this.start - this.stall) * this.rate;
    return t > 0 ? t : 0;
  }

  copy(o: ActLayer): void {
    this.clip = o.clip;
    this.start = o.start;
    this.rate = o.rate;
    this.loops = o.loops;
    this.stall = o.stall;
    this.w = o.w;
    this.out = o.out;
  }

  clear(): void {
    this.clip = null;
    this.w = 0;
    this.out = false;
    this.stall = 0;
  }
}

/** Knocked flat: not down, a ragdoll, a canned fall (far), or getting up. */
export const Down = { None: 0, Rag: 1, Fall: 2, GetUp: 3 } as const;
export type Down = (typeof Down)[keyof typeof Down];

/** Additive reactions. */
export const React = { None: 0, Flinch: 1, Jolt: 2, Evade: 3 } as const;
export type React = (typeof React)[keyof typeof React];

export class SoldierAnim implements LocoWeights {
  readonly id: number;
  /** Cached model-space bone matrices from the last pose update. */
  readonly bones = new Float32Array(BONES_SIZE);
  /** True once `bones` holds a real pose. */
  posed = false;
  /** Render frame of the last full pose update. */
  poseFrame = -1;
  /** Last render frame this soldier was seen (for pruning). */
  frame = -1;
  /** LOD schedule slot of the last pose update. */
  lodSlot = -1;
  /**
   * Foot lock, FOOT_STATE floats per foot (left, then right), world space: offset x, z; last
   * frame's heel x, z and toe x, z; offset x, z when the current step began; step progress (0 to 1,
   * -1 when not stepping); step arc height; 1 while planted. Valid only when `lockFrame` is the
   * previous frame.
   */
  readonly feet = new Float64Array(2 * FOOT_STATE);
  lockFrame = -1;
  /** Smoothed ground level the body rests on (model units from the root), and the frame it was set. */
  floor = 0;
  floorFrame = -1;

  /** Sim tick the per-tick values below belong to. */
  tick = -1;
  /** Stride at the previous and current sim tick, for interpolation. */
  s0 = 0;
  s1 = 0;
  /** Signed facing change over the last tick (rad), for interpolation and the turn lead. */
  dFacing = 0;
  /** Gait direction: 1 walking forward, -1 stepping backward (the cycle plays in reverse). */
  dir = 1;
  /** Signed lateral stride, measured once per tick and smoothed through turns. */
  sideTarget = 0;
  side = 0;
  /** Standing still this tick (no ground speed). */
  still = true;
  /** Interpolated stride last frame (NaN before the first frame). */
  stride = Number.NaN;

  /** Smoothed ground speed (m/s). Picks the gait (short step, walk, run). */
  speed = 0;
  /** Ground speed smoothed toward the sim speed, also when stopping (mounts). */
  vel = 0;
  /** Smoothed share of moving versus standing (0 to 1). Fades the idle layer. */
  move = 0;
  /** Smoothed turn rate (rad/s). */
  turn = 0;
  /** Fraction of the current gait cycle walked [0, 1). Mapped to clip phase by the gait table. */
  phase = 0;
  /** Idle loop phase [0, 1). */
  idlePhase: number;

  /** Layer weights from the smoothed speed and move share (see anim/loco.ts). */
  wIdle = 1;
  wShort = 0;
  wWalk = 0;
  wRun = 0;

  // ---- Combat (docs/TECH.md section 15.8) ----
  /** The soldier's visual batch, combat clip set, player colour and mount, set by the renderer. */
  batch: VisualBatch | null = null;
  blade: BladePath | null = null;
  set: CombatSet | null = null;
  /** The sim soldier last drawn (kept for its death and knockdown). */
  so: Soldier | null = null;
  mounted = false;
  pr = 0.5;
  pg = 0.5;
  pb = 0.5;
  /** Sim action and start time the current layer plays for ('none' when idle). */
  act: SoldierAction = 'none';
  actStart = -1;
  /** Current and fading action layers. */
  readonly cur = new ActLayer();
  readonly prev = new ActLayer();
  /** Smoothed weights of the fighting stance, charge carry and flee layers. */
  ready = 0;
  charge = 0;
  flee = 0;
  /** Set Spears place of the last brace (CombatLayer: 1 kneel, 2 level, 0 plain; 3 a Hollow Square's kneeling aim or shot), and Charge!'s lean. */
  spearRank = 0;
  /** Seconds held low at the start of a gun reload so the files behind can fire. */
  duck = 0;
  lean = false;
  /** Japan's Kirikomi (round 16): the charge carry is the raised blade (CombatSet.raised). */
  raised = false;
  /**
   * Shield lock (Rome's testudo, clipsTestudo.ts): blend 0 to 1 (linear; eased where applied), his
   * place in the block, and the place it blends from while `lockMix` runs 0 to 1 (slots repacked).
   */
  lock = 0;
  lockPlace: Lock = Lock.Front;
  lockFrom: Lock = Lock.Front;
  lockMix = 1;
  /** Sim time the last action ended (keeps the stance up for a moment after). */
  lastAct = -1e9;
  /** Additive reaction and its start (sim time). */
  react: React = React.None;
  reactStart = 0;
  /** +1 keeps a leftward reaction, -1 mirrors it for a blow from the other side. */
  reactSide = 1;
  /** Hit-stop: render frames left frozen. */
  freeze = 0;
  /** Pending strike moment (sim time) of a lethal blow at this soldier, or -1. */
  strikeAt = -1;
  /** Knockdown state, its start and the get-up time (sim time). */
  down: Down = Down.None;
  downAt = 0;
  getUpAt = 0;
  /** Ragdoll driving the body while knocked down. */
  rag: Ragdoll | null = null;
  /** Get-up: clip, start, the lying root (x, z, facing) it rises from. */
  getUp: ActClip | null = null;
  getUpStart = 0;
  gx = 0;
  gz = 0;
  gFacing = 0;
  /** Ragdoll pose the get-up blends out of (bones in the lying root frame), when it had one. */
  readonly from = new Float32Array(BONES_SIZE);
  fromValid = false;
  /** Root last drawn: position, facing cos and sin, height scale. */
  rx = 0;
  ry = 0;
  rz = 0;
  rc = 1;
  rs = 0;
  /** Sim tick of the last wound this soldier's hit-stop already covers (a blow or an impact). */
  woundTick = -1;

  // ---- Milestone 4: siege crews, thrown items, chariots, light cavalry ----
  /** Siege crews: 1 with the engine on his right (clips as authored), -1 on his left (mirrored). */
  crewSide = 1;
  /** Engine work layer (push, grip, heave, raise, hold) and the one fading out. See EngineLayer. */
  readonly eng = new ActLayer();
  readonly engPrev = new ActLayer();
  engKind = 0;
  /** Ladders: sim time the ladder last stood up, whether it stood last frame, and whether seen yet. */
  engUp = -1e9;
  engWasUp = false;
  engSeen = false;
  /** The thrown item (fire pot, sling stone) has left the hand and no new one is in it yet. */
  thrown = false;
  /** Fights from a chariot: stands on the car at its stand point; `mounted` stays false. */
  chariot = false;
  /** Chariot: the car's heading (rad), which may differ from the fighter's facing in a duel. */
  carFacing = 0;
  carValid = false;
  /** Rides a horse in light tack (scouts and light cavalry). */
  light = false;
  /** Elephant Guard riders use a taller seat, including offscreen falls. */
  elephant = false;
  /** The work elephant's mahout, on its neck. */
  haul = false;

  // ---- Work (civil units, docs/TECH.md section 22.4) ----
  /** Seated on a cart (supply and caravan drivers) rather than a horse; `mounted` is set too. */
  cart = false;
  /** Work clip, its kind and blend weight, and the facing turn toward the building (rad). */
  workClip: ActClip | null = null;
  workKind: Work = Work.None;
  work = 0;
  workTurn = 0;
  /**
   * Round 16 (siegelook): 0 to 1, how far a sapper has stepped in from his place in the squad to the foot of
   * the wall piece he works at (render/effects/siegeWork.ts); it holds through a torch throw. `wallX` and
   * `wallZ` are the whole step (m, world), kept from when he last worked so he steps back the way he came.
   */
  wallIn = 0;
  wallX = 0;
  wallZ = 0;
  /** Item group shown in the right hand (citizens: the tool of the current job), 0 for none. */
  tool = 0;
  /** Reading pace and time offset (s), and the hammering variant, per soldier. */
  readonly workRate: number;
  readonly workOffset: number;
  readonly workVariant: number;
  /**
   * Key of this soldier's work beat (render/workBeat.ts workKey: his squad and slot, set by the
   * renderer): his blows fall on it, and so do the work effects and sounds. Defaults to his id.
   */
  beatKey: number;

  /**
   * Per-soldier variation: skin tone 0..1, height scale, idle speed, LOD offset (s), and the gait
   * fraction a first step starts from: one foot planted under the body, the other one lifting.
   */
  readonly tone: number;
  readonly scale: number;
  readonly idleRate: number;
  readonly lodOffset: number;
  readonly lead: number;
  /** Stance breathing offset (s), so a line does not breathe in step. */
  readonly stanceOffset: number;

  /** `size` multiplies the height scale (heroes ride a little taller than their men). */
  constructor(id: number, size = 1) {
    this.id = id;
    this.tone = hash01(id * 4 + 1);
    this.scale = (0.96 + 0.08 * hash01(id * 4 + 2)) * size;
    this.idleRate = 0.85 + 0.3 * hash01(id * 4 + 3);
    this.idlePhase = hash01(id * 4 + 4);
    this.lodOffset = hash01(id * 7 + 5);
    this.lead = hash01(id * 13 + 7) < 0.5 ? 0.2 : 0.7;
    this.stanceOffset = hash01(id * 17 + 9) * 2.6;
    this.workRate = 0.9 + 0.2 * hash01(id * 19 + 11);
    this.workOffset = hash01(id * 23 + 13) * 7;
    this.workVariant = hash01(id * 29 + 15) < 0.55 ? 0 : 1;
    this.beatKey = id;
    this.phase = this.lead;
    this.feet[8] = -1;
    this.feet[FOOT_STATE + 8] = -1;
  }

  /** True while any combat layer has weight. */
  get fighting(): boolean {
    return (
      this.ready > 0.002 ||
      this.charge > 0.002 ||
      this.flee > 0.002 ||
      this.lock > 0 ||
      this.cur.clip !== null ||
      this.prev.clip !== null ||
      this.eng.clip !== null ||
      this.engPrev.clip !== null ||
      this.react !== React.None
    );
  }
}
