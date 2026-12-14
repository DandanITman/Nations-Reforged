// Sound effects from sim events (docs/TECH.md sections 15.8 and 22). The sounds are synthesised: they
// render in a short-lived worker once audio starts. Recorded files (play-test round 8,
// samples.ts) listed in public/sfx/manifest.json replace a sound's synth variants once decoded, and
// give voice to the sample-only sounds (war cries, death cries, groans, volleys, hits by what they
// struck); with no manifest nothing changes.
// The AudioContext starts on the first click or key press (browser autoplay rule).
// Identical events close together merge into one louder, layered voice; voices are capped.
// Economy: chimes, coins, horns and the age-up fanfare from events, and the quiet work of axes,
// picks, hammers, spades and farmers' hoes sampled near the listener on each worker's beat, the beat his
// work clip strikes on (render/workBeat.ts); a blow its sound's rate limit would delay is dropped, never
// late. Which sound a stroke makes: economyCues workSound.
// Sieges (TECH 23.4): engines, impacts, rams, collapses, tower fire and traps from events; war drums
// on their own loop strip while a capture bar the human cares about fills; a gong when the human's
// water is cut, and the victory and defeat stings.
// Torches (play-test round 2, TECH 33.x): a soft flutter as a torch is thrown near the listener, a soft
// thud where one lands (throttled), no hit sound for burn ticks, and a crackle sampled every FIRE_GAP s
// at the burning buildings nearest the listener (render/effects/burning.ts burnLevel).
// Armies and objectives (TECH 24.7 and 26.6, see CampaignAudio): the town bell (one
// peal when rung, an all clear when released), general skills, field works, relics, the gold rush,
// raiders, the dam, wonders and the countdown clock.
// Fog of war: sounds of enemies the human cannot see are not heard (FogFilter); their own always are.
// Reach (play-test round 4): every placed sound without a floor fades out with ground distance from
// the camera target and is silent past hearRange (about two screen widths, spatial.ts). Only alarms
// carry a floor (own town bell, own general's lament, raiders at the human, the dam,
// an own relic housed); notices of the human's own (age, research, refused, market) are UI sounds.
// Settings (src/settings/settings.ts): master and effects volume, and mute (M toggles settings.muted;
// the game shell may also hold a mute with setMuted, for menus).

import { BUILDINGS, type BuildingKind } from '../data/buildings';
import { burnLevel } from '../render/effects/burning';
import { FogFilter } from '../render/effects/fog';
import { materialOf, onFace } from '../render/effects/materials';
import { SoldierFinder } from '../render/effects/soldiers';
import { trapLookOf } from '../render/effects/trapLooks';
import { projectileOf } from '../render/effects/weapons';
import { type StrokeFn, WorkScan } from '../render/effects/workSites';
import { settings } from '../settings/settings';
import { kirikomiOn } from '../sim/abilities/hooks';
import type { SimEvent } from '../sim/types';
import { SIM_DT, type World } from '../sim/World';
import {
  arrowHitSound,
  DEATH_CRY,
  deathVoice,
  GROAN,
  KILL_YELL,
  meleeSound,
  SquadPacer,
  VOLLEY,
  VOLLEY_MIN,
  VoicePacer,
  WarCryPacer,
  woundVoice,
} from './armyCues';
import { CampaignAudio, type SoundSink } from './campaignAudio';
import { CIVIL_TRAINED_WEIGHT, economyCue, workSound } from './economyCues';
import { MAX_LAYERS, Mixer, type PlayParams } from './Mixer';
import {
  CaptureWatch,
  type Cue,
  impactCues,
  noticeCue,
  razedCues,
  shotCues,
  structureHitCues,
  TRAP_CUES,
  towerShotCues,
} from './siegeCues';
import { renderEffects, type EffectSamples } from './renderEffects';
import { AUDIO_INDEX, AUDIO_LIST, SampleBank } from './samples';
import { SOUND_LIST, type SoundId } from './sounds';
import { airCutoff, ambientGain, distanceGain, hearRange, heightGain, listenerDistance, mergedLevel, panFor, reachGain, reverbSend } from './spatial';
import { Noise } from './synth';

type Ev<K extends SimEvent['kind']> = Extract<SimEvent, { kind: K }>;

/** Master volume at full settings (settings.master and settings.effects scale it). */
const MASTER = 0.6;
/** Fallback synthesis budget per frame on browsers without workers (ms). */
const WARM_MS = 1;
/** Sounds quieter than this are not worth a voice. */
const MIN_LEVEL = 0.004;
/** Arrows passing closer than this (m, on the ground plane) to the listener whoosh by. */
const WHOOSH_DIST = 9;
const WHOOSH_HEIGHT = 14;
/** Seconds before the same cavalry squad's hooves can rumble again. */
const RUMBLE_GAP = 3;
/** Guard animals (play-test round 5): at most one bark or growl per pack this often (s). */
const BARK_GAP = 2.5;
/** Work sounds are sampled at sites within this ground distance of the listener (m). */
const WORK_RANGE = 110;
/** Above this camera height (m) no work is heard at all. */
const WORK_TOP = 220;
/** Most work strokes counted per frame (they merge into a few voices anyway). */
const WORK_MAX = 16;
/** A far 'near' cue keeps the tone of a sound this far away (m), so it stays clear. */
const NEAR_FAR = 150;
/** Capture drums: level, and the distance (m) to the contested city where they drop to about 0.7 of the near part. */
const DRUM_GAIN = 0.32;
const DRUM_REF = 120;
/** Share of the drums heard wherever the camera is (the rest comes up as it nears the city). */
const DRUM_FLOOR = 0.55;
/** Stone and pot projectiles whose impact was already heard (a splash may report several). */
const HEARD_CAP = 64;
/** Thrown torches flutter only within this ground distance (m) of the listener, below FIRE_TOP. */
const TORCH_HEAR = 45;
/** Seconds between torch landing thuds. */
const TORCH_THUD_GAP = 0.3;
/** Burning buildings crackle: sampled every FIRE_GAP s, the first FIRE_MAX found within FIRE_RANGE m, below FIRE_TOP m. */
const FIRE_GAP = 0.9;
const FIRE_RANGE = 90;
const FIRE_MAX = 4;
const FIRE_TOP = 220;
/** Loop strip: the capture drums. */
const DRUM_STRIP = 0;
/**
 * Battle bed (play-test round 14): a loop of swords and shouting under large melees. Blows within
 * BED_RANGE m of the listener are counted; their rate, smoothed (rising over BED_RISE s, falling over
 * BED_FALL s), brings the bed in from BED_START blows a second to full level at BED_FULL. Silent above
 * BED_TOP m or with no battleBed file.
 */
const BED_STRIP = 1;
const BED_RANGE = 130;
const BED_START = 10;
const BED_FULL = 45;
const BED_GAIN = 0.34;
const BED_RISE = 1.5;
const BED_FALL = 4;
const BED_TOP = 320;

const S = AUDIO_INDEX;
const NO_BUFFERS: readonly AudioBuffer[] = [];
/** Building kinds whose 'buildingDone' makes no sound: fort pieces and ditches finish in long runs. */
const SILENT_DONE: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['piece', 'earthwork']);


/** Events of one sound waiting to become a voice. */
interface Bucket {
  count: number;
  /** Sum of squared levels (merged events add as power). */
  sumSq: number;
  /** Loudest event: its level, distance and offset from the listener. */
  best: number;
  bestD: number;
  bestDx: number;
  bestDz: number;
  /** Clock of the last voice of this sound. */
  last: number;
}

function clearBucket(b: Bucket): void {
  b.count = 0;
  b.sumSq = 0;
  b.best = 0;
}

const unit = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

/** Effects volume from the settings. */
function volumeOf(): number {
  return MASTER * unit(settings.master) * unit(settings.effects);
}

/** The app's base path (Vite's BASE_URL), for public/sfx. */
function base(): string {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  return env?.BASE_URL ?? '/';
}

function isTyping(el: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export class GameAudio {
  private readonly world: World;
  private readonly finder: SoldierFinder;
  private readonly noise = new Noise(0xa0d10);
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  /** Rendered variants per sound (filled while warming up). */
  private readonly buffers: AudioBuffer[][] = SOUND_LIST.map(() => []);
  private effectWorker: Worker | null = null;
  private fallback: Generator<EffectSamples> | null = null;
  private readonly buckets: Bucket[] = AUDIO_LIST.map(() => ({ count: 0, sumSq: 0, best: 0, bestD: 0, bestDx: 0, bestDz: 0, last: -1e9 }));
  private readonly params: PlayParams = {
    level: 0,
    cutoff: 20000,
    pan: 0,
    wet: 0,
    layers: 1,
    spread: 0,
    rate: 1,
    rateJitter: 0,
    priority: 0,
  };
  private readonly onEvent = (e: SimEvent): void => this.handle(e);
  private readonly work: WorkScan;
  private readonly onStroke: StrokeFn = (kind, x, z, _dx, _dz, b) => {
    if (this.fog.building(b)) this.addOnBeat(S[workSound(kind, b.type)], x, z, this.ambient);
  };
  private readonly capture = new CaptureWatch();
  /** The capture drum loop, rendered after the other sounds. */
  private drumLoop: AudioBuffer | null = null;
  /** What the human sees through the fog of war: what they hear. */
  private readonly fog: FogFilter;
  /** Armies, generals, field works, objectives, events and countdowns. */
  private readonly campaign: CampaignAudio;
  private readonly sink: SoundSink = {
    at: (sound, x, z, weight, floor) => this.add(sound, x, z, weight, floor),
    ui: (sound, weight) => this.addUi(sound, weight),
    beat: (sound, x, z, weight) => this.addOnBeat(sound, x, z, weight),
  };
  private readonly heard = new Int32Array(HEARD_CAP).fill(-1);
  private heardNext = 0;
  /** The human player: only their notices (age, research, refused orders) make a sound. */
  private readonly human: number;

  private lastSeq: number;
  /** Sim time work strokes were sampled up to. */
  private workT: number;
  /** The last sim tick seen, the audio clock when it came, and the smoothed wall seconds per tick. */
  private seenTick = -1;
  private tickAt = 0;
  private tickWall = SIM_DT;
  /** Ambient level factor for this frame's work strokes. */
  private ambient = 1;
  /** The mixer is muted now: settings.muted, or a mute the game shell holds (setMuted). */
  private mutedFlag = false;
  /** A mute held on top of the setting (menus, a volume at 0), or false. */
  private held = false;
  private disposed = false;
  private readonly onPointer = (): void => this.unlock();
  private readonly onKeyDown = (e: KeyboardEvent): void => this.onKey(e);
  private clock = 0;
  private lx = 0;
  private ly = 0;
  private lz = 0;
  private height = 60;
  /** Ground distance (m) past which placed sounds without a floor are silent (hearRange of the height). */
  private reach = hearRange(60);
  /** Camera yaw for stereo panning, or NaN when unknown (sounds play centred). */
  private yaw = Number.NaN;
  /** Per squad id: cavalry charging last frame, and when its hooves last rumbled. */
  private charging = new Uint8Array(256);
  private rumbleAt = new Float32Array(256).fill(-1e9);
  /** Clock time of each guard pack's last bark, by squad id. */
  private readonly barkAt = new Map<number, number>();
  /** Arrow ids that already whooshed past (keyed by id & 1023). */
  private readonly whooshed = new Int32Array(1024).fill(-1);
  /** Cannon shot and canister events of one gun in one tick make one boom. */
  private cannonShooter = -1;
  private cannonTick = -1;
  private canisterShooter = -1;
  private canisterTick = -1;
  /** Clock of the last torch landing thud, and of the last crackle sampling. */
  private torchThudAt = -1e9;
  private fireAt = -1e9;
  /** Recorded files from public/sfx/manifest.json (none: the synth sounds play as before). */
  private readonly bank = new SampleBank();
  /** Rate limits of the voices and volleys (armyCues.ts). */
  private readonly deathPacer = new VoicePacer(DEATH_CRY);
  private readonly groanPacer = new VoicePacer(GROAN);
  private readonly yellPacer = new VoicePacer(KILL_YELL);
  /** One war cry per attack at most, rarely (armyCues WAR_CRY_*). */
  private readonly cryPacer = new WarCryPacer();
  private readonly volleyPacer = new SquadPacer(VOLLEY);
  // Pace rank reports in sim time, so even at high speed both volleys get a distinct beat.
  private readonly rankPacer = new SquadPacer({ ...VOLLEY, gap: 0.75 });
  /** Blows near the listener since the last frame, and their smoothed rate per second (the battle bed). */
  private bedHits = 0;
  private bedRate = 0;
  /** Per squad id: charging last frame (any squad, for the war cry). */
  private rushing = new Uint8Array(256);

  constructor(world: World) {
    this.world = world;
    this.finder = new SoldierFinder(world);
    // Play-test round 15: farmers' hoes are heard too (the work effects still leave farms quiet).
    this.work = new WorkScan(world, true);
    let human = 0;
    for (const p of world.players) {
      if (p.isHuman) {
        human = p.id;
        break;
      }
    }
    this.human = human;
    this.fog = new FogFilter(world, human);
    this.campaign = new CampaignAudio(world, human, this.fog, this.sink);
    this.mutedFlag = settings.muted;
    this.lastSeq = world.events.lastSeq;
    this.workT = world.time;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onPointer, true);
      window.addEventListener('keydown', this.onKeyDown, true);
    }
    // The menu's Start click already allows audio. Don't make the first pan
    // key wait for device and mixer setup. Direct entry still waits for input.
    if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) this.unlock();
  }

  /** Listener at the camera target; `height` is the camera height (far views get quieter). */
  update(x: number, y: number, z: number, height: number, dt: number): void {
    this.clock += dt;
    this.lx = x;
    this.ly = y;
    this.lz = z;
    this.height = height;
    this.reach = hearRange(height);
    this.syncMute();
    if (this.mixer !== null) {
      this.mixer.setVolume(volumeOf());
      this.warm();
    }
    if (this.mixer === null || this.mutedFlag || this.ctx!.state !== 'running') {
      // Nothing to hear: skip the backlog so unmuting does not replay it. A context that is not
      // running yet (or was suspended) has a frozen clock: sounds queued now would all burst out
      // together when it resumes.
      this.lastSeq = this.world.events.lastSeq;
      this.workT = this.shownTime();
      this.watchCharges(false);
      this.watchCapture(false);
      this.watchBed(false, dt);
      return;
    }
    this.fog.update(this.world.projectiles);
    this.lastSeq = this.world.events.forEachSince(this.lastSeq, this.onEvent);
    // Work blows are heard at the sim time the units are drawn at, so they land with the blows seen.
    const t0 = this.workT;
    const shown = this.shownTime();
    const t1 = shown > t0 ? shown : t0;
    this.workT = t1;
    this.watchCharges(true);
    this.watchArrows();
    this.watchWork(t0, t1);
    this.watchFires();
    this.campaign.watch(t0, t1, this.lx, this.lz, this.height);
    this.watchCapture(true);
    this.watchBed(true, dt);
    this.flush();
  }

  /**
   * The sim time the renderer draws this frame: it shows the units between the last two ticks, so
   * about (1 - alpha) of a tick behind the sim. Alpha is estimated from how long ago (on this clock)
   * the last tick came, over the smoothed wall time per tick (game speed included).
   */
  private shownTime(): number {
    const w = this.world;
    if (w.tick !== this.seenTick) {
      const n = w.tick - this.seenTick;
      if (this.seenTick >= 0 && n > 0) {
        const per = (this.clock - this.tickAt) / n;
        if (per > 0) this.tickWall += (Math.min(per, 4 * SIM_DT) - this.tickWall) * 0.25;
      }
      this.seenTick = w.tick;
      this.tickAt = this.clock;
    }
    const since = this.clock - this.tickAt;
    const alpha = since >= this.tickWall ? 1 : since / this.tickWall;
    return w.time - (1 - alpha) * SIM_DT;
  }

  /** Muted: by the setting (settings.muted, which M toggles) or by setMuted. */
  get muted(): boolean {
    return settings.muted || this.held;
  }

  /** Mute or unmute for now (the game shell: menus, a volume at 0). settings.muted mutes as well. */
  setMuted(muted: boolean): void {
    this.held = muted;
    this.syncMute();
  }

  /** Stop for good: let go of the keys and close the audio context. */
  dispose(): void {
    this.disposed = true;
    this.stopWorker();
    this.fallback = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onPointer, true);
      window.removeEventListener('keydown', this.onKeyDown, true);
    }
    const ctx = this.ctx;
    this.mixer = null;
    this.ctx = null;
    if (ctx !== null) void ctx.close().catch(() => undefined);
  }

  /** Camera yaw (facing convention) for stereo panning. Without it sounds play centred. */
  setListenerYaw(yaw: number): void {
    this.yaw = yaw;
  }

  // ---- Start-up and keys ----

  private onKey(e: KeyboardEvent): void {
    this.unlock();
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    // M toggles the setting; unmuting also lets go of a held mute, so one press always brings sound back.
    const mute = !this.muted;
    settings.muted = mute;
    if (!mute) this.held = false;
    this.syncMute();
  }

  /** Follow settings.muted and the held mute. */
  private syncMute(): void {
    const mute = settings.muted || this.held;
    if (mute !== this.mutedFlag) this.applyMute(mute);
  }

  /** Silence (or restore) the mixer and drop what was waiting to play. */
  private applyMute(muted: boolean): void {
    this.mutedFlag = muted;
    this.mixer?.setMuted(muted);
    if (muted) for (const b of this.buckets) clearBucket(b);
  }

  /** Create or resume the AudioContext (only works inside a user gesture). */
  private unlock(): void {
    if (this.disposed) return;
    if (this.ctx === null) {
      if (typeof AudioContext === 'undefined') return;
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.mixer = new Mixer(this.ctx, volumeOf(), this.noise);
      if (this.mutedFlag) this.mixer.setMuted(true);
      this.startWorker(this.ctx.sampleRate);
      if (typeof fetch !== 'undefined') void this.bank.load(this.ctx, fetch, base(), (m) => console.warn(m)).catch(() => undefined);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private startWorker(rate: number): void {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./effectWorker.ts', import.meta.url), { type: 'module' });
      this.effectWorker = worker;
      worker.onmessage = (e: MessageEvent<EffectSamples>) => this.storeEffect(e.data);
      worker.onerror = worker.onmessageerror = () => this.stopWorker();
      worker.postMessage(rate);
    } catch {
      this.stopWorker();
    }
  }

  private stopWorker(): void {
    const worker = this.effectWorker;
    if (!worker) return;
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
    this.effectWorker = null;
  }

  private storeEffect({ sound, data, rate }: EffectSamples): void {
    if (!this.ctx) return;
    const buf = this.ctx.createBuffer(1, data.length, rate);
    buf.getChannelData(0).set(data);
    if (sound === 'drums') {
      this.drumLoop = buf;
      this.stopWorker();
      this.fallback = null;
    } else {
      this.buffers[sound]!.push(buf);
    }
  }

  /** Only needed if the worker was unavailable or failed during synthesis. */
  private warm(): void {
    if (this.effectWorker || this.drumLoop) return;
    const job = this.fallback ??= renderEffects(this.ctx!.sampleRate, this.buffers.map(list => list.length));
    const deadline = performance.now() + WARM_MS;
    do {
      const sample = job.next();
      if (sample.done) break;
      this.storeEffect(sample.value);
    } while (!this.drumLoop && performance.now() < deadline);
  }

  // ---- Events to sounds ----

  private handle(e: SimEvent): void {
    // Sounds of enemies the human cannot see are not heard (their own always are).
    if (!this.fog.seen(e)) return;
    switch (e.kind) {
      case 'shot': {
        const kind = projectileOf(e.weapon);
        if (kind === 'sling' || kind === 'firepot' || kind === 'bolt' || kind === 'stone') {
          this.addCues(shotCues(kind, e.weapon), e.x, e.z);
        } else if (kind === 'arrow') {
          this.add(S.twang, e.x, e.z, 1);
          this.add(S.whoosh, e.x, e.z, 0.45);
          this.volley(S.volley, e.squad, e.x, e.z);
        } else if (kind === 'bullet') {
          this.add(S.crack, e.x, e.z, 1);
          this.volley(S.gunVolley, e.squad, e.x, e.z);
        } else if (kind === 'roundshot') {
          this.cannonShooter = e.shooter;
          this.cannonTick = e.tick;
          if (e.shooter !== this.canisterShooter || e.tick !== this.canisterTick) this.add(S.boom, e.x, e.z, 1);
        }
        break;
      }
      case 'canister':
        this.canisterShooter = e.shooter;
        this.canisterTick = e.tick;
        this.add(S.roar, e.x, e.z, 1);
        if (e.shooter !== this.cannonShooter || e.tick !== this.cannonTick) this.add(S.boom, e.x, e.z, 1);
        break;
      case 'impact':
        this.onImpact(e);
        break;
      case 'bounce':
        this.add(S.shotThud, e.x, e.z, 1);
        break;
      case 'swing':
        this.onSwing(e);
        break;
      case 'chargeImpact':
        this.onCharge(e);
        break;
      case 'death':
        // Canister strikes men without an 'impact' event (round shot has its own impacts).
        if (e.cause === 'canister' && this.finder.place(e.soldier, 1)) {
          this.add(S.hit, this.finder.x, this.finder.z, 1.1);
        }
        this.voice(deathVoice(e.cause), e.soldier, this.deathPacer);
        break;
      case 'wound':
        this.voice(woundVoice(e.cause), e.soldier, this.groanPacer);
        break;
      case 'knockdown':
        if (this.finder.place(e.soldier, 1)) this.add(S.hit, this.finder.x, this.finder.z, 0.6);
        break;
      case 'rankUp':
        this.atSquad(S.bell, e.squad);
        break;
      case 'buildingPlaced':
      case 'buildingDone':
      case 'tradeArrived':
      case 'unitTrained':
      case 'ageUp':
      case 'researchDone':
      case 'lineUpgraded':
      case 'refused':
      case 'marketTraded':
        this.onEconomy(e);
        break;
      case 'structureHit': {
        if (e.cause === 'fire') break;
        if (e.cause === 'torch') {
          if (this.clock - this.torchThudAt < TORCH_THUD_GAP) break;
          this.torchThudAt = this.clock;
        }
        const b = this.world.getBuilding(e.building);
        const cues = structureHitCues(e.cause, b !== undefined ? materialOf(b) : 'stone', b !== undefined && b.type === 'gate');
        this.addCues(cues, e.x, e.z);
        break;
      }
      case 'buildingRazed': {
        const b = this.world.getBuilding(e.building);
        const structure = b === undefined || BUILDINGS[b.type].kind !== 'normal' || b.type === 'town_hall';
        this.addCues(razedCues(structure), e.x, e.z);
        break;
      }
      case 'buildingDeleted':
        // Play-test round 11: a deleted building comes down with the crash of a razed house (sim/demolish).
        this.addCues(razedCues(false), e.x, e.z);
        break;
      case 'structureShot': {
        const kind = projectileOf(e.weapon);
        if (kind === 'roundshot') {
          // A tower's canister follows as a 'canister' event with no shooter: one boom for both.
          this.cannonShooter = -1;
          this.cannonTick = e.tick;
        }
        this.addCues(towerShotCues(kind), e.x, e.z);
        break;
      }
      case 'trapFired':
        this.addCues(TRAP_CUES[trapLookOf(e.trapType)], e.x, e.z);
        break;
      case 'torchThrown': {
        const dx = e.x - this.lx;
        const dz = e.z - this.lz;
        if (this.height <= FIRE_TOP && dx * dx + dz * dz <= TORCH_HEAR * TORCH_HEAR) this.add(S.torchWhoosh, e.x, e.z, 1);
        break;
      }
      case 'signaturePower':
        // Play-test round 10b: the legion musters to a horn at the castra (when the human sees it).
        if (e.power === 'legionMuster' && (this.fog.friendly(e.owner) || this.fog.at(e.x, e.z))) this.add(S.chargeHorn, e.x, e.z, 1);
        else this.campaign.handle(e);
        break;
      case 'waterCut':
      case 'victory':
      case 'playerDefeated':
        this.onNotice(e);
        break;
      default:
        this.campaign.handle(e);
        break;
    }
  }

  /** Alarms and outcomes for the human player (gong, victory and defeat stings). */
  private onNotice(e: SimEvent): void {
    const n = noticeCue(e, this.human);
    if (n !== null) this.addUi(S[n.sound], n.weight);
  }

  /** Count every sound of `cues` at (x, z). */
  private addCues(cues: readonly Cue[], x: number, z: number): void {
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i]!;
      this.add(S[c.sound], x, z, c.weight);
    }
  }

  /** True the first time projectile `id`'s impact is heard (stones and pots end once, whoever they hit). */
  private firstHeard(id: number): boolean {
    for (let i = 0; i < HEARD_CAP; i++) if (this.heard[i] === id) return false;
    this.heard[this.heardNext] = id;
    this.heardNext = (this.heardNext + 1) % HEARD_CAP;
    return true;
  }

  /** Economy events: notices for the human player, and coins wherever trade arrives. */
  private onEconomy(e: SimEvent): void {
    const cue = economyCue(e, this.human);
    if (cue === null) return;
    const index = S[cue.sound];
    let weight = cue.weight;
    if (cue.mode === 'ui') {
      this.addUi(index, weight);
      return;
    }
    let x = 0;
    let z = 0;
    let placed = false;
    switch (e.kind) {
      case 'buildingPlaced':
      case 'buildingDone': {
        const b = this.world.getBuilding(e.building);
        // Wall, gate and tower pieces and ditches finish one after another: no chime (play-test round 5).
        if (e.kind === 'buildingDone' && b !== undefined && SILENT_DONE.has(BUILDINGS[b.type].kind)) return;
        if (b !== undefined) {
          x = b.x;
          z = b.z;
          placed = true;
        }
        break;
      }
      case 'unitTrained': {
        const sq = this.world.getSquad(e.squad);
        if (sq !== undefined && sq.type.role !== 'military') weight *= CIVIL_TRAINED_WEIGHT;
        const b = this.world.getBuilding(e.building);
        if (b !== undefined) {
          x = b.x;
          z = b.z;
          placed = true;
        } else if (sq !== undefined) {
          x = sq.anchor.x;
          z = sq.anchor.z;
          placed = true;
        }
        break;
      }
      case 'tradeArrived':
        x = e.x;
        z = e.z;
        placed = true;
        break;
      default:
        break;
    }
    if (placed) this.add(index, x, z, weight, cue.floor);
    else if (cue.mode === 'near') this.addUi(index, weight);
  }

  private onImpact(e: Ev<'impact'>): void {
    const miss = e.target < 0 || e.result === 'miss';
    const x = e.x;
    const z = e.z;
    switch (e.projectileKind) {
      case 'arrow': {
        // By what it struck; the sample-only ones fall back to thud, knock and hit until files exist.
        const sound = arrowHitSound(miss, e.result);
        this.add(S[sound], x, z, miss ? 1 : e.result === 'shield' ? 0.65 : e.result === 'armor' ? 0.9 : 0.7);
        break;
      }
      case 'bullet':
        if (miss) this.add(S.thud, x, z, 0.25);
        else if (e.result === 'shield') this.add(S.knock, x, z, 0.8);
        else if (e.result === 'armor') this.add(S.tick, x, z, 1);
        else this.add(S.hit, x, z, 0.8);
        break;
      case 'roundshot':
        if (e.target < 0) this.add(S.shotThud, x, z, 1);
        else this.add(S.hit, x, z, 1.2);
        break;
      case 'sling':
        this.addCues(impactCues(e.projectileKind, miss, e.result), x, z);
        break;
      case 'bolt':
        // One that ended on a structure's face is heard through its 'structureHit'.
        if (!miss || !onFace(this.world, x, e.y, z)) this.addCues(impactCues(e.projectileKind, miss, e.result), x, z);
        break;
      case 'stone':
      case 'firepot':
        if (this.firstHeard(e.projectile) && !onFace(this.world, x, e.y, z)) this.addCues(impactCues(e.projectileKind, miss, e.result), x, z);
        break;
    }
  }

  private onSwing(e: Ev<'swing'>): void {
    this.beastCry(e.attacker);
    const f = this.finder;
    if (!f.place(e.target, 1) && !f.place(e.attacker, 1)) return;
    // Steel on steel, on shields, on armour, into men (the last three fall back to knock, tick and hit until files exist).
    this.add(S[meleeSound(e.result)], f.x, f.z, 1);
    const bx = f.x - this.lx;
    const bz = f.z - this.lz;
    if (bx * bx + bz * bz < BED_RANGE * BED_RANGE) this.bedHits++;
    if (e.result === 'kill') this.voice('yell', e.attacker, this.yellPacer);
  }

  /** A man's voice (sample-only): rate limited by `pacer`, near the listener only, silent without files. */
  private voice(sound: SoundId | null, soldier: number, pacer: VoicePacer): void {
    if (sound === null) return;
    const index = S[sound];
    if (this.bank.route(index) < 0 || !this.finder.place(soldier, 1)) return;
    const x = this.finder.x;
    const z = this.finder.z;
    if (pacer.allow(this.clock, x - this.lx, z - this.lz, this.height, this.noise.unit())) this.add(index, x, z, 1);
  }

  /** A squad's volley (sample-only): the first shot of a loose, squads of VOLLEY_MIN men or more. */
  private volley(index: number, squadId: number, x: number, z: number): void {
    if (this.bank.route(index) < 0) return;
    const sq = this.world.getSquad(squadId);
    if (sq === undefined || sq.soldiers.length < VOLLEY_MIN) return;
    const guns = index === S.gunVolley;
    const pacer = guns ? this.rankPacer : this.volleyPacer;
    if (pacer.allow(squadId, guns ? this.world.time : this.clock, x - this.lx, z - this.lz, this.height)) this.add(index, x, z, 1);
  }

  /** A guard animal bites: its pack barks (a lion growls), quietly and at most once every BARK_GAP s. */
  private beastCry(attacker: number): void {
    const sq = this.world.squadOfSoldier(attacker);
    if (sq === undefined || sq.type.role !== 'guard') return;
    if (this.clock - (this.barkAt.get(sq.id) ?? -1e9) < BARK_GAP || !this.finder.place(attacker, 1)) return;
    this.barkAt.set(sq.id, this.clock);
    this.add(sq.type.melee === 'claw' ? S.growl : S.bark, this.finder.x, this.finder.z, 0.8);
  }

  private onCharge(e: Ev<'chargeImpact'>): void {
    const sq = this.world.getSquad(e.squad);
    const cavalry = sq !== undefined ? sq.type.mount === 'horse' : e.force >= 2;
    // The crash of the lines meeting: layered knocks and thumps, heavier for horse.
    const crash = cavalry ? 1.2 : 0.8;
    for (let k = 0; k < 3; k++) {
      this.add(S.knock, e.x, e.z, crash);
      this.add(S.hit, e.x, e.z, crash * 0.8);
    }
    if (!cavalry) return;
    if (e.squad >= 0 && e.squad < this.rumbleAt.length && this.clock - this.rumbleAt[e.squad]! < RUMBLE_GAP) return;
    this.add(S.hooves, e.x, e.z, 1);
    if (e.squad >= 0) {
      this.grow(e.squad);
      this.rumbleAt[e.squad] = this.clock;
    }
  }

  private atSquad(sound: number, squadId: number): void {
    const sq = this.world.getSquad(squadId);
    if (sq === undefined) return;
    this.add(sound, sq.anchor.x, sq.anchor.z, 1);
  }

  /**
   * Cavalry starting a charge: the rumble of hooves; squads starting one: a war cry, at most one per
   * attack and rarely (WarCryPacer; sample-only, silent without files). Only squads the human can see.
   */
  private watchCharges(play: boolean): void {
    const squads = this.world.squads;
    const cry = play && this.bank.route(S.warCry) >= 0;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      const id = sq.id;
      this.grow(id);
      const now = sq.charging && sq.type.mount === 'horse';
      if (play && now && this.charging[id] === 0 && this.clock - this.rumbleAt[id]! >= RUMBLE_GAP && this.fog.squad(sq)) {
        this.add(S.hooves, sq.anchor.x, sq.anchor.z, 1);
        this.rumbleAt[id] = this.clock;
      }
      this.charging[id] = now ? 1 : 0;
      if (cry && sq.charging && this.rushing[id] === 0 && this.fog.squad(sq)) {
        const x = sq.anchor.x;
        const z = sq.anchor.z;
        // Japan's Kirikomi (round 16): the men cutting in always shout (the cry's pace still holds).
        if (this.cryPacer.allow(this.clock, x - this.lx, z - this.lz, this.height, kirikomiOn(sq) ? 0 : this.noise.unit())) this.add(S.warCry, x, z, 1);
      }
      this.rushing[id] = sq.charging ? 1 : 0;
    }
  }

  /** Arrows flying close past the listener whoosh (not those hidden by the fog). */
  private watchArrows(): void {
    const list = this.world.projectiles;
    const mask = this.fog.mask;
    const r2 = WHOOSH_DIST * WHOOSH_DIST;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (p.kind !== 'arrow' || mask[i] === 0) continue;
      const dx = p.x - this.lx;
      const dz = p.z - this.lz;
      if (dx * dx + dz * dz > r2 || p.y - this.ly > WHOOSH_HEIGHT) continue;
      const slot = p.id & 1023;
      if (this.whooshed[slot] === p.id) continue;
      this.whooshed[slot] = p.id;
      this.add(S.whoosh, p.x, p.z, 0.8);
    }
  }

  /** Axes, picks and hammers at work sites near the listener, on the beat effects use for chips and dust. */
  private watchWork(t0: number, t1: number): void {
    if (!(t1 > t0) || this.height > WORK_TOP) return;
    this.ambient = ambientGain(this.height);
    this.work.scan(t0, t1, this.lx, this.lz, WORK_RANGE, this.onStroke, WORK_MAX);
  }

  /** Burning buildings near the listener crackle (each sampling plays a burst; the bursts overlap). */
  private watchFires(): void {
    if (this.clock - this.fireAt < FIRE_GAP || this.height > FIRE_TOP) return;
    this.fireAt = this.clock;
    const list = this.world.buildings;
    const r2 = FIRE_RANGE * FIRE_RANGE;
    let n = 0;
    for (let i = 0; i < list.length && n < FIRE_MAX; i++) {
      const b = list[i]!;
      const dx = b.x - this.lx;
      const dz = b.z - this.lz;
      if (dx * dx + dz * dz > r2) continue;
      const lv = burnLevel(this.world, b);
      if (lv <= 0 || !this.fog.building(b)) continue;
      this.add(S.crackle, b.x, b.z, 0.35 + 0.65 * lv);
      n++;
    }
  }

  /**
   * War drums while a capture bar the human player cares about is filling; they fade when it stops.
   * The bars are watched even while nothing can be heard, so unmuting does not take an old bar for a rising one.
   */
  private watchCapture(play: boolean): void {
    const mixer = this.mixer;
    const cw = this.capture;
    const filling = cw.update(this.world.cities, this.human, this.clock, this.lx, this.lz);
    if (mixer === null) return;
    const on = play && filling && this.drumLoop !== null;
    if (!on) {
      mixer.stopLoop(DRUM_STRIP);
      return;
    }
    const d = listenerDistance(cw.x - this.lx, cw.z - this.lz, this.height);
    const level = DRUM_GAIN * (DRUM_FLOOR + (1 - DRUM_FLOOR) * distanceGain(d, DRUM_REF));
    mixer.loop(this.drumLoop!, level, DRUM_STRIP);
  }

  /** The battle bed: faded in under a large melee near the listener, out as it ends (BED_* above). */
  private watchBed(play: boolean, dt: number): void {
    const rate = dt > 0 ? this.bedHits / dt : 0;
    this.bedHits = 0;
    if (dt > 0) {
      const tau = rate > this.bedRate ? BED_RISE : BED_FALL;
      this.bedRate += (rate - this.bedRate) * (1 - Math.exp(-dt / tau));
    }
    const mixer = this.mixer;
    if (mixer === null) return;
    const files = this.bank.buffers[S.battleBed]!;
    const share = Math.min(1, Math.max(0, (this.bedRate - BED_START) / (BED_FULL - BED_START)));
    const level = BED_GAIN * share * Math.min(1, 2 * ambientGain(this.height));
    if (!play || files.length === 0 || this.height > BED_TOP || level < 0.01) {
      mixer.stopLoop(BED_STRIP);
      return;
    }
    mixer.loop(files[0]!, level, BED_STRIP);
  }

  /** Make the per-squad arrays hold `id` (rare growth). */
  private grow(id: number): void {
    if (id < this.charging.length) return;
    let n = this.charging.length;
    while (n <= id) n *= 2;
    const c = new Uint8Array(n);
    c.set(this.charging);
    const r = new Float32Array(n).fill(-1e9);
    r.set(this.rumbleAt);
    const u = new Uint8Array(n);
    u.set(this.rushing);
    this.charging = c;
    this.rumbleAt = r;
    this.rushing = u;
  }

  // ---- Merging and playing ----

  /**
   * Count one event of sound `index` at (x, z), `weight` times its normal level. Distance and camera
   * height never bring it below `floor` times that level (alarms stay audible anywhere); a sound with
   * no floor is silent past the reach.
   */
  private add(sound: number, x: number, z: number, weight: number, floor = 0): void {
    // A sample-only sound without files plays its fallback synth sound, or nothing.
    const index = this.bank.route(sound);
    if (index < 0) return;
    const def = AUDIO_LIST[index]!;
    const dx = x - this.lx;
    const dz = z - this.lz;
    let d = listenerDistance(dx, dz, this.height);
    let fall = distanceGain(d, def.ref) * heightGain(this.height);
    if (floor <= 0) {
      fall *= reachGain(Math.sqrt(dx * dx + dz * dz), this.reach);
      if (fall <= 0) return;
    }
    const g = def.gain * weight * (fall > floor ? fall : floor);
    if (!(g >= MIN_LEVEL)) return;
    if (floor > 0 && d > NEAR_FAR) d = NEAR_FAR;
    this.count(index, g, d, dx, dz);
  }

  /**
   * Count a work blow (on the shared work beat, render/workBeat.ts) only when its sound can play this
   * frame: one held back by its sound's minGap would be heard off the blow, so it is dropped instead.
   */
  private addOnBeat(sound: number, x: number, z: number, weight: number): void {
    const index = this.bank.route(sound);
    if (index < 0 || this.clock - this.buckets[index]!.last < AUDIO_LIST[index]!.minGap) return;
    this.add(index, x, z, weight);
  }

  /** Count one UI sound: centred and dry, at `weight` times its level wherever the camera is. */
  private addUi(sound: number, weight: number): void {
    const index = this.bank.route(sound);
    if (index < 0) return;
    const g = AUDIO_LIST[index]!.gain * weight;
    if (g >= MIN_LEVEL) this.count(index, g, 0, 0, 0);
  }

  /** Put one event of level `g`, heard from distance `d` and offset (dx, dz), in its sound's bucket. */
  private count(index: number, g: number, d: number, dx: number, dz: number): void {
    const b = this.buckets[index]!;
    b.count++;
    b.sumSq += g * g;
    if (g > b.best) {
      b.best = g;
      b.bestD = d;
      b.bestDx = dx;
      b.bestDz = dz;
    }
  }

  /** Turn waiting buckets into voices (each sound at most once per its minGap). */
  private flush(): void {
    const mixer = this.mixer!;
    const p = this.params;
    for (let i = 0; i < this.buckets.length; i++) {
      const b = this.buckets[i]!;
      if (b.count === 0) continue;
      const def = AUDIO_LIST[i]!;
      if (this.clock - b.last < def.minGap) continue;
      // Recorded files of this sound when it has them, else its synth variants (as they render).
      const samples = this.bank.buffers[i]!;
      const variants = samples.length > 0 ? samples : (this.buffers[i] ?? NO_BUFFERS);
      if (variants.length > 0) {
        const layers = Math.min(def.maxLayers, b.count, MAX_LAYERS);
        const level = mergedLevel(b.sumSq, b.best);
        p.level = level / Math.sqrt(layers);
        p.cutoff = airCutoff(b.bestD);
        p.pan = Number.isNaN(this.yaw) ? 0 : panFor(b.bestDx, b.bestDz, this.yaw);
        p.wet = reverbSend(b.bestD, def.reverb);
        p.layers = layers;
        p.spread = def.spread;
        p.rate = 1;
        p.rateJitter = def.pitchJitter;
        p.priority = def.priority * level;
        mixer.play(variants, p);
        b.last = this.clock;
      }
      clearBucket(b);
    }
  }
}
