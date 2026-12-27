// Sounds of armies, generals, field works and alarms (docs/TECH.md sections 24.7 and 30) and of map
// objectives, events and optional victories (section 26.6). GameAudio hands it the events the human
// can hear (fog of war filtered first) and calls `watch` every frame for the lasting ones: the
// countdown clock, the gold rush's coins and the digging, hammering and chopping at field works (on
// each worker's beat, the beat his work clip strikes on). Works struck and broken sound by what they
// are made of. It counts sounds into a sink, which merges and plays them like every other sound. No
// allocations per frame.

import { type FieldStroke, type FieldStrokeFn, FieldworkScan } from '../render/effects/fieldSites';
import type { FogFilter } from '../render/effects/fog';
import { type SiegeStroke, type SiegeStrokeFn, SiegeWorkScan } from '../render/effects/siegeWork';
import { hash01, pulseCount } from '../render/effects/workSites';
import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { armyCue, LAST_STAND, type SoundCue, worksBrokenCues, worksHitCues } from './armyCues';
import { CountdownWatch, objectiveCue } from './objectiveCues';
import { AUDIO_INDEX } from './samples';
import { ambientGain } from './spatial';

/** Where GameAudio collects sounds. */
export interface SoundSink {
  /** One sound of index `sound` at (x, z), `weight` times its level, never below `floor` of it. */
  at(sound: number, x: number, z: number, weight: number, floor: number): void;
  /** One UI sound: centred, `weight` times its level wherever the camera is. */
  ui(sound: number, weight: number): void;
  /** One work blow on its worker's beat at (x, z): heard now or not at all (never late). */
  beat(sound: number, x: number, z: number, weight: number): void;
}

// AUDIO_INDEX, not SOUND_INDEX: cues also name recorded-only sounds (war cries, yells, volleys).
const S = AUDIO_INDEX;

/** Field work is heard at sites within this distance of the listener (m), not above this camera height. */
const WORK_RANGE = 110;
const WORK_TOP = 220;
/** Most field work strokes counted per frame. */
const WORK_MAX = 10;
/** Gold rush: seconds between coin sounds over the mine, and their level (placed, silent past the reach). */
const RUSH_PERIOD = 1.4;
const RUSH_WEIGHT = 0.7;

const STROKE_SOUND: Readonly<Record<FieldStroke, number>> = { hoe: S.dig, hammer: S.hammer, chop: S.chop, pick: S.clink };
/**
 * Round 16 (siegelook): a sapper's blow at the foot of a stone piece clinks like a pick, at a wooden one it
 * chops like an axe, and a ladder maker's mallet hammers. Most siege work blows counted per frame.
 */
export const SIEGE_STROKE_SOUND: Readonly<Record<SiegeStroke, number>> = { stone: S.clink, wood: S.chop, ladder: S.hammer };
const SIEGE_WORK_MAX = 10;

export class CampaignAudio {
  private orderCue: SoundCue | null = null;
  private readonly countdown = new CountdownWatch();
  private readonly sites: FieldworkScan;
  /** Ambient level factor for this frame's field work strokes. */
  private ambient = 1;
  private readonly onStroke: FieldStrokeFn = (stroke, x, z, f) => {
    if (this.fog.friendly(f.owner) || this.fog.at(f.x, f.z)) this.sink.beat(STROKE_SOUND[stroke], x, z, this.ambient);
  };
  /** Round 16 (siegelook): sappers at the foot of a wall piece and ladder makers (render/effects/siegeWork.ts). */
  private readonly siege: SiegeWorkScan;
  private readonly onSiegeStroke: SiegeStrokeFn = (stroke, x, z, _dx, _dz, sq) => {
    if (this.fog.squad(sq)) this.sink.beat(SIEGE_STROKE_SOUND[stroke], x, z, this.ambient);
  };

  constructor(
    private readonly world: World,
    private readonly human: number,
    private readonly fog: FogFilter,
    private readonly sink: SoundSink,
  ) {
    this.sites = new FieldworkScan(world);
    this.siege = new SiegeWorkScan(world);
  }

  /** Count the sounds of a milestone 5 or 7 event the human can hear. Returns false for other events. */
  handle(e: SimEvent): boolean {
    const world = this.world;
    switch (e.kind) {
      case 'armyOrdered': {
        const c = armyCue(e, this.human);
        // Send All fires once per army. On resume, a later order may also replace an earlier one.
        if (c !== null) this.orderCue = c;
        return true;
      }
      case 'skillUsed':
      case 'heroAbility':
      case 'cryPaid':
      case 'warMove':
      case 'abilityUsed':
      case 'generalDied':
      case 'trapDisarmed': {
        const c = armyCue(e, this.human);
        if (c !== null) this.play(c, e.x, e.z, true);
        return true;
      }
      case 'lastBell':
        this.play(armyCue(e, this.human)!, e.x, e.z, true);
        this.play(LAST_STAND[e.nation], e.x, e.z, true);
        return true;
      case 'bell': {
        const city = world.getCity(e.city);
        if (city === undefined) return true;
        if (!e.on) {
          // No all clear when the bell stopped because the city fell or its hall went down.
          const hall = world.getBuilding(city.townHall);
          if (city.owner !== e.owner || city.ruined || (hall !== undefined && hall.state === 'razed')) return true;
        }
        const c = armyCue(e, this.human);
        if (c !== null) this.play(c, city.x, city.z, true);
        return true;
      }
      case 'fieldworkDone': {
        const c = armyCue(e, this.human);
        const f = world.getFieldwork(e.fieldwork);
        if (c !== null && f !== undefined) this.play(c, f.x, f.z, true);
        return true;
      }
      case 'fieldworkRazed': {
        const cues = worksBrokenCues(world.getFieldwork(e.fieldwork)?.kind ?? null);
        for (let i = 0; i < cues.length; i++) this.sink.at(S[cues[i]!.sound], e.x, e.z, cues[i]!.weight, 0);
        return true;
      }
      case 'fieldworkHit': {
        const cues = worksHitCues(world.getFieldwork(e.fieldwork)?.kind ?? null, e.cause);
        for (let i = 0; i < cues.length; i++) this.sink.at(S[cues[i]!.sound], e.x, e.z, cues[i]!.weight, 0);
        return true;
      }
      case 'thievesFound':
      case 'thievesBeaten':
      case 'thievesPrize':
      case 'ruinExplored':
      case 'relicTaken':
      case 'relicDropped':
      case 'goldRush':
      case 'eventStarted':
      case 'damBroken':
        this.objective(e, e.x, e.z, true);
        return true;
      case 'relicHoused': {
        const b = world.getBuilding(e.building);
        this.objective(e, b?.x ?? 0, b?.z ?? 0, b !== undefined);
        return true;
      }
      case 'bribed':
      case 'mercenariesHired': {
        const o = world.getObjective(e.objective);
        this.objective(e, o?.x ?? 0, o?.z ?? 0, o !== undefined);
        return true;
      }
      case 'eventAnnounced':
      case 'wonderDone':
      case 'questDone':
      case 'countdown':
        this.objective(e, 0, 0, false);
        return true;
      default:
        return false;
    }
  }

  /**
   * Lasting sounds for the sim time span (t0, t1], listener at (lx, lz) with the camera `height` m up:
   * the countdown clock, coins over a running gold rush, and work at field defense sites nearby.
   */
  watch(t0: number, t1: number, lx: number, lz: number, height: number): void {
    if (this.orderCue) {
      this.sink.ui(S[this.orderCue.sound], this.orderCue.weight);
      this.orderCue = null;
    }
    const world = this.world;
    const tick = this.countdown.update(world.countdowns, t1);
    if (tick === 'tick') this.sink.ui(S.countTick, 1);
    else if (tick === 'beat') this.sink.ui(S.countBeat, 1);
    if (!(t1 > t0)) return;
    const events = world.mapEvents;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.kind !== 'goldRush' || ev.state !== 'active') continue;
      if (pulseCount(t0, t1, RUSH_PERIOD, RUSH_PERIOD * hash01(ev.id, 9)) <= 0) continue;
      if (ev.target !== this.human && !this.fog.friendly(ev.target) && !this.fog.at(ev.x, ev.z)) continue;
      this.sink.at(S.coins, ev.x, ev.z, RUSH_WEIGHT, 0);
    }
    if (height > WORK_TOP) return;
    this.ambient = ambientGain(height);
    this.sites.scan(t0, t1, lx, lz, WORK_RANGE, this.onStroke, WORK_MAX);
    this.siege.scan(t0, t1, lx, lz, WORK_RANGE, this.onSiegeStroke, SIEGE_WORK_MAX);
  }

  /** Count objective event `e`'s cue, placed at (x, z) when `placed` (else as a UI sound unless it is a world sound). */
  private objective(e: SimEvent, x: number, z: number, placed: boolean): void {
    const c = objectiveCue(e, this.human);
    if (c !== null) this.play(c, x, z, placed);
  }

  private play(c: SoundCue, x: number, z: number, placed: boolean): void {
    const index = S[c.sound];
    if (c.mode === 'ui' || !placed) {
      // A sound of somewhere else that cannot be placed is not worth hearing.
      if (c.mode !== 'world') this.sink.ui(index, c.weight);
      return;
    }
    this.sink.at(index, x, z, c.weight, c.mode === 'near' ? c.floor : 0);
  }
}
