// Owns the sim, renderer, input and UI, and runs the main loop (docs/TECH.md section 3). Milestone 9
// (TECH 28): active pause, game speed, the in-game menu, surrender, the outcome overlay's Post-match
// and Main Menu buttons, settings and a clean dispose for Quit to Menu. TECH 17: saves (in-game Save,
// autosaves); a loaded match is replayed first (./load) and the Game is built on it at the save tick.

import type { Object3D } from 'three';
import { GameAudio } from '../audio/GameAudio';
import { Music } from '../audio/music/Music';
import { ARMY_ORDERS } from '../data/armies';
import type { GameRules } from '../data/maps';
import type { PlayerInfo } from '../data/players';
import { MatchCursor } from '../input/MatchCursor';
import { InputController } from '../input/InputController';
import { Selection } from '../input/Selection';
import { isTypingTarget, RTSCamera } from '../render/camera/RTSCamera';
import { Effects } from '../render/effects/Effects';
import { ArmyOverlay } from '../render/armies/ArmyOverlay';
import { FieldworkRenderer } from '../render/fieldworks/FieldworkRenderer';
import { SiegeGearRenderer } from '../render/fieldworks/SiegeGearRenderer';
import { FogView } from '../render/fog/FogView';
import { ObjectiveRenderer } from '../render/objectives/ObjectiveRenderer';
import { RareRenderer } from '../render/rares/RareRenderer';
import { Markers } from '../render/Markers';
import { GameRenderer } from '../render/Renderer';
import { StrategicView } from '../render/StrategicView';
import { TerrainView } from '../render/TerrainView';
import { BuildingRenderer } from '../render/buildings/BuildingRenderer';
import { TerritoryView } from '../render/territory/TerritoryView';
import { GunRenderer } from '../render/units/artillery/GunRenderer';
import { UnitRenderer } from '../render/units/UnitRenderer';
import { GameMenu } from '../menu/GameMenu';
import { AUTOSAVE_NAME, AUTOSAVE_PERIOD, makeSave, placeName, suggestName, writeSave, type SaveGame, type SaveSlot } from '../save';
import { collectSubscriptions, onSettingsChange, settings, updateSettings } from '../settings/settings';
import { defeat } from '../sim/capture';
import { hostile } from '../sim/cities/sides';
import { TUTORIALS, TutorialHud } from '../tutorial';
import { startNote } from '../ui/startCard';
import type { Command } from '../sim/types';
import type { MapGeneration } from '../sim/map/types';
import { takeRaisedGround } from '../sim/forts/earthwork';
import { SIM_DT, type World } from '../sim/World';
import { Hud } from '../ui/Hud';
import { PausedProduction } from '../ui/pausedProduction';
import { Minimap } from '../ui/Minimap';
import { ObjectiveHud } from '../ui/objectives/ObjectiveHud';
import { MAX_FRAME_DT, SimClock } from './clock';
import { FramePacing } from './framePacing';
import { disposeScene } from './dispose';
import { applyQuality } from './graphics';
import { ListenerScope } from './listeners';
import type { LoadedMatch } from './load';
import { createMatch } from './match';
import { TimeControls } from './TimeControls';
import { setViewer } from './viewer';
import { replicaAlpha } from '../multiplayer/replica';

export interface OnlinePlay {
  seat: number;
  host: boolean;
  waiting: boolean;
  order(command: Command): void;
  surrender(): void;
}

export interface GameOptions {
  seed: number;
  /** Unscaled opening balance retained when continuing a recorded skirmish. */
  openingWealth?: 0 | 100;
  /** Omitted in existing saves: preserve their original map and replay. */
  mapGeneration?: MapGeneration;
  debug: boolean;
  /** 'skirmish': a normal start (milestone 3). 'battle': the milestone 2 battle sandbox. */
  mode: 'skirmish' | 'battle';
  /** Lobby rules (milestone 9); DEFAULT_RULES when omitted. */
  rules?: GameRules;
  /** Lobby players (human and AIs, not the neutral side); the sandbox pair when omitted. */
  players?: PlayerInfo[];
  /** A tutorial id (src/tutorial): a scripted skirmish with the tutorial card (TECH 29). */
  tutorial?: string;
}

/** How the player left a match: to the main menu, or to the post-match screen. */
export type GameExit = 'menu' | 'postMatch';

/** UI refresh period for the shell's own widgets (s). */
const SHELL_REFRESH = 0.1;
/** Selection pruning runs once per this many ticks. */
const PRUNE_TICKS = 20;

export class Game {
  readonly world: World;
  readonly renderer: GameRenderer;
  readonly camera: RTSCamera;
  readonly selection = new Selection();
  readonly humanPlayer: number;
  readonly options: GameOptions;
  /** Pause and speed (TECH 28.2). */
  readonly clock = new SimClock(SIM_DT);
  /** Called when the player leaves the match from its menus or the outcome overlay. */
  onExit: ((exit: GameExit) => void) | null = null;
  /**
   * In-game Load (TECH 17): App loads the save in this slot, which ends this game. Resolves '' once the
   * load has started, else why it cannot (shown in the menu).
   */
  onLoad: ((slot: SaveSlot) => Promise<string>) | null = null;
  /** Commands the match setup issued (TECH 17: a replay must not issue them twice). */
  readonly setupQueued: number;
  /** Where the match is played, for save summaries: the map, the tutorial or the sandbox. */
  readonly place: string;

  private readonly terrain: TerrainView;
  private readonly units: UnitRenderer;
  private readonly guns: GunRenderer;
  private readonly buildings: BuildingRenderer;
  private readonly territory: TerritoryView;
  private readonly effects: Effects;
  private readonly audio: GameAudio;
  private readonly strategic: StrategicView;
  private readonly markers: Markers;
  private readonly input: InputController;
  private readonly hud: Hud;
  private readonly minimap: Minimap;
  private readonly fog: FogView;
  private readonly armyOverlay: ArmyOverlay;
  private readonly fieldworks: FieldworkRenderer;
  /** Round 16 (siegelook): mantlets, improvised ladders and arrows in suppressed towers. */
  private readonly siegeGear: SiegeGearRenderer;
  private readonly objectives: ObjectiveRenderer;
  private readonly rares: RareRenderer;
  private readonly objectiveHud: ObjectiveHud;
  /** The tutorial card when this match is a tutorial (TECH 29), else null. */
  private readonly tutorialHud: TutorialHud | null;
  private readonly music: Music;
  private readonly cursor: MatchCursor;
  private readonly controls: TimeControls;
  private readonly menu: GameMenu;

  private readonly uiRoot: HTMLElement;
  /** uiRoot children that were there before this game (the rest is removed on dispose). */
  private readonly uiBefore: Set<Element>;
  private readonly listeners = new ListenerScope();
  private readonly resizer: ResizeObserver | null;
  /** Settings subscriptions of the game's parts and its own (dropped on dispose). */
  private readonly settingsSubs: (() => void)[] = [];

  private last = 0;
  private activeUntil = 0;
  private time = 0;
  private fps = 60;
  private simMs = 0;
  private raf = 0;
  private backgroundTimer?: number;
  private running = false;
  private disposed = false;
  private shellAcc = SHELL_REFRESH;
  private pruneBlock = -1;
  /** settings.muted as last seen (the effects audio's M key flips it: the shell saves it). */
  private lastMuted = settings.muted;
  /** Escape bookkeeping: what the key changed on its way through the game's own handlers. */
  private escIdle = false;
  private escChanged = false;
  private pointerButtons = 0;
  /** Selection pruning test (made once: no closure per prune). */
  private readonly squadAlive = (id: number): boolean => this.world.getSquad(id) !== undefined;
  /** Orders issued since the last tick (applied at the next one): a save keeps them (TECH 17). */
  private readonly waiting: Command[] = [];
  /** Sim time of the next autosave. */
  private nextAutosave = AUTOSAVE_PERIOD;

  /**
   * A new match from `options`, or a loaded one (TECH 17): `loaded` is the match already replayed to its
   * save tick (./load), so every part below starts from the loaded state.
   */
  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, options: GameOptions, loaded: LoadedMatch | null = null, readonly online?: OnlinePlay) {
    this.options = options;
    this.uiRoot = uiRoot;
    this.uiBefore = new Set(Array.from(uiRoot.children));
    // The map, players and start; every applied command is recorded from the first tick (TECH 17).
    const match = loaded ?? createMatch(options);
    this.world = match.world;
    this.humanPlayer = online?.seat ?? 0;
    setViewer(this.world, this.humanPlayer);
    this.setupQueued = match.setupQueued;
    const map = this.world.map;
    const tutorial = options.tutorial !== undefined ? TUTORIALS.find((t) => t.id === options.tutorial) : undefined;
    this.place = placeName(this.world, options, tutorial?.name);

    // Everything below binds listeners (window, document, canvas) that dispose removes again. Parts made
    // so far go in `made`, so a build that fails part way frees their GPU and audio again.
    const made: unknown[] = [];
    const built = this.build(made, () => collectSubscriptions(() => this.listeners.capture(() => {
      // First, so it runs before every other game key handler (the effects audio's M key included).
      window.addEventListener('keydown', (e) => this.onKeyCapture(e), true);
      const renderer = new GameRenderer(canvas);
      made.push(renderer);
      const camera = new RTSCamera(canvas, map);
      const home = map.starts[this.humanPlayer]!;
      camera.focus(home.x, home.z, true);

      const scene = renderer.scene;
      const world = this.world;
      const human = this.humanPlayer;
      const terrain = new TerrainView(scene, map, world);
      terrain.setDebugNav(options.debug);
      const buildings = new BuildingRenderer(scene, world);
      buildings.setViewer(human);
      const markers = new Markers(scene, world);
      const issue = (cmd: Command): void => this.issueOrder(cmd);
      const production = new PausedProduction(world, human);
      // The two that may hold an AudioContext.
      const audio = new GameAudio(world);
      made.push(audio);
      const music = new Music(world, human);
      made.push(music);
      const parts = {
        renderer,
        camera,
        terrain,
        units: new UnitRenderer(scene, world),
        guns: new GunRenderer(scene, world),
        buildings,
        territory: new TerritoryView(scene, world),
        effects: new Effects(scene, world),
        audio,
        strategic: new StrategicView(scene, world),
        markers,
        fog: new FogView(scene, world, human),
        armyOverlay: new ArmyOverlay(scene, world, human),
        fieldworks: new FieldworkRenderer(scene, world),
        siegeGear: new SiegeGearRenderer(scene, world),
        objectives: new ObjectiveRenderer(scene, world, human),
        rares: new RareRenderer(scene, world, human),
        music,
        input: new InputController({
          production,
          dom: canvas,
          overlay: uiRoot,
          world,
          camera,
          selection: this.selection,
          markers,
          humanPlayer: human,
          issue,
          buildings,
        }),
        hud: new Hud(uiRoot, {
          production,
          world,
          selection: this.selection,
          camera,
          humanPlayer: human,
          issue,
          debug: options.debug,
          // Post-match and Main Menu on the victory and defeat overlay (TECH 28.1).
          outcome: { postMatch: () => this.exit('postMatch'), mainMenu: () => this.exit('menu') },
          // The idle citizen button shares the period key's cycle (play-test round 4).
          nextIdleCitizen: () => this.input.nextIdle(),
        }),
        objectiveHud: new ObjectiveHud(uiRoot, { world, selection: this.selection, camera, humanPlayer: human, issue, production }),
        tutorialHud:
          options.tutorial !== undefined
            ? new TutorialHud(uiRoot, options.tutorial, { world, selection: this.selection, camera, humanPlayer: human, issue, onExit: () => this.exit('menu') })
            : null,
        minimap: new Minimap(uiRoot, { world, selection: this.selection, camera, humanPlayer: human, issue, markers }),
      };
      // Last, so these see what the input controller's handlers did with a key.
      window.addEventListener('keydown', (e) => this.onKeyAfter(e));
      const wake = (): void => {
        if (this.clock.stopped) this.activeUntil = performance.now() + 750;
      };
      window.addEventListener('pointermove', wake, true);
      window.addEventListener('wheel', wake, true);
      window.addEventListener('keydown', wake, true);
      const buttons = (e: PointerEvent): void => {
        this.pointerButtons = e.buttons;
        wake();
      };
      window.addEventListener('pointerdown', buttons, true);
      window.addEventListener('pointerup', buttons, true);
      window.addEventListener('pointercancel', buttons, true);
      window.addEventListener('blur', () => {
        this.pointerButtons = 0;
      });
      return parts;
    }), this.settingsSubs));
    this.renderer = built.renderer;
    this.camera = built.camera;
    this.terrain = built.terrain;
    this.units = built.units;
    this.guns = built.guns;
    this.buildings = built.buildings;
    this.territory = built.territory;
    this.effects = built.effects;
    this.audio = built.audio;
    this.strategic = built.strategic;
    this.markers = built.markers;
    this.fog = built.fog;
    this.armyOverlay = built.armyOverlay;
    this.fieldworks = built.fieldworks;
    this.siegeGear = built.siegeGear;
    this.objectives = built.objectives;
    this.rares = built.rares;
    this.music = built.music;
    this.input = built.input;
    this.hud = built.hud;
    this.objectiveHud = built.objectiveHud;
    this.tutorialHud = built.tutorialHud;
    this.minimap = built.minimap;

    this.controls = new TimeControls(uiRoot, {
      guest: online && !online.host,
      togglePause: () => this.togglePause(),
      stepSpeed: (dir) => this.stepSpeed(dir),
      openMenu: () => this.openMenu(),
    });
    this.cursor = new MatchCursor(uiRoot, this.controls.mouseLock, message => this.controls.flash(message));
    this.menu = new GameMenu(uiRoot, {
      online: !!online,
      onClose: () => {
        this.clock.held = false;
      },
      onSurrender: () => this.surrender(),
      onQuit: () => this.exit('menu'),
      onPostMatch: () => this.exit('postMatch'),
      surrenderBlock: () => this.surrenderBlock(),
      matchOver: () => this.matchOver,
      saveBlock: () => this.saveBlock(),
      saveName: () => suggestName(this.world, this.place),
      onSave: async (name) => {
        await this.save(name);
        this.controls.flash('Game saved');
      },
      onLoad: (slot) => this.requestLoad(slot),
    });

    // The nation's own start (data/starts.ts): its card, and the Great Tent's wagon ready for its order.
    if (this.world.time < 1 && options.mode !== 'battle' && !tutorial) {
      this.hud.notifications.add(startNote(this.world, this.humanPlayer));
      const camp = this.world.cities.find((c) => c.owner === this.humanPlayer && c.migration?.start);
      if (camp) this.selection.select([camp.migration!.cart]);
    }

    this.selection.onChange(() => {
      this.escChanged = true;
    });
    this.selection.ui.onChange(() => {
      this.escChanged = true;
    });

    // The effects audio and the music read volumes and mute from the settings themselves.
    applyQuality(this.renderer, settings.quality, this.units);
    this.settingsSubs.push(
      onSettingsChange(() => {
        this.lastMuted = settings.muted;
        applyQuality(this.renderer, settings.quality, this.units);
      }),
    );

    const resize = (): void => {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      this.renderer.resize(w, h);
      this.camera.resize(w, h);
      this.strategic.setViewportSize(w, h);
    };
    this.resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    this.resizer?.observe(canvas);
    resize();
    if (loaded !== null) this.afterLoad(loaded.waiting);

    // Queue only the extra programs used by the map before the first normal
    // draw. WebGL can link them alongside the opening scene, without a hidden
    // render, a second simulation update or a stall on the first zoom.
    const compile = (object: Object3D): void => {
      this.renderer.renderer.compile(object, this.camera.camera, this.renderer.scene);
    };
    this.strategic.prepareZoom(compile, this.renderer.renderer);
    this.territory.prepareZoom(compile);
    this.buildings.prepareZoom(compile);
  }

  /**
   * Run the build; when a part fails, what was bound and added so far is taken down before the error
   * goes on: listeners, subscriptions, UI nodes, the audio contexts and the WebGL context in `made`.
   */
  private build<T>(made: unknown[], make: () => T): T {
    try {
      return make();
    } catch (err) {
      this.listeners.release();
      for (const off of this.settingsSubs) off();
      this.settingsSubs.length = 0;
      for (const c of Array.from(this.uiRoot.children)) if (!this.uiBefore.has(c)) c.remove();
      for (const part of made) {
        if (part instanceof GameRenderer) {
          part.renderer.dispose();
          part.renderer.forceContextLoss();
        } else if (part instanceof GameAudio) {
          closeEffectsAudio(part);
        } else {
          tryDispose(part);
        }
      }
      throw err;
    }
  }

  /** True when the match is over for the human (decided, or the human is defeated). */
  get matchOver(): boolean {
    return this.world.outcome !== null || this.world.playerStates[this.humanPlayer]?.defeated === true;
  }

  /** True while the in-game menu is open. */
  get menuOpen(): boolean {
    return this.menu.isOpen;
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    let drawn = this.last;
    const pacing = new FramePacing();
    const frame = (now: number): void => {
      if (!this.running) return;
      // Book the next frame first: an error below must not stop the game for good.
      this.raf = requestAnimationFrame(frame);
      // Only pace the view. Commands and the fixed simulation clock keep every
      // callback, including in an online match behind the in-game menu.
      if (!document.hidden) {
        this.advanceSimulation(Math.min(MAX_FRAME_DT, Math.max(0, (now - this.last) / 1000)));
        this.last = now;
        const idle = this.clock.stopped && now > this.activeUntil && !this.pointerButtons && !this.camera.moving;
        const limit = this.menu.isOpen || idle ? 10 : settings.frameLimit;
        if (pacing.due(now, limit)) {
          this.frame(Math.min(MAX_FRAME_DT, Math.max(0, (now - drawn) / 1000)));
          drawn = now;
        }
      }
    };
    this.raf = requestAnimationFrame(frame);
    if (this.online?.host) {
      // Browsers stop drawing a hidden tab. Keep the host clock moving while a player
      // checks another window. Cap catch-up after sleep so there is no burst of orders.
      this.backgroundTimer = window.setInterval(() => {
        if (!document.hidden || !this.running) return;
        const now = performance.now();
        let elapsed = Math.min(1.25, (now - this.last) / 1000);
        this.last = now;
        while (elapsed > 0) {
          this.advanceSimulation(Math.min(MAX_FRAME_DT, elapsed));
          elapsed -= MAX_FRAME_DT;
        }
      }, 100);
    }
  }

  /** P or Pause: the sim stops; camera, selection and orders still work (orders apply on resume). */
  togglePause(): void {
    if (this.online && !this.online.host) return;
    this.clock.togglePause();
    this.controls.sync(this.clock);
    if (this.clock.paused) this.showWaiting();
  }

  private showWaiting(): void {
    this.controls.showPending(this.waiting);
    this.hud.previewOrders(this.waiting);
  }

  /** + and -: the next or previous game speed. */
  stepSpeed(dir: 1 | -1): void {
    if (this.online && !this.online.host) return;
    this.clock.stepSpeed(dir);
    this.controls.sync(this.clock);
  }

  /** Open the in-game menu (the sim holds while it is open). */
  openMenu(): void {
    if (this.disposed) return;
    this.cursor.release();
    this.clock.held = !this.online;
    this.menu.open();
  }

  /** Why the human cannot surrender now ('' when they can). */
  surrenderBlock(): string {
    if (this.world.playerStates[this.humanPlayer]?.defeated === true) return 'You are already defeated';
    if (this.world.outcome !== null) return 'The match is over';
    return '';
  }

  /** The human gives up: defeated at once, through the capture module's defeat (TECH 28.1). */
  surrender(): void {
    if (this.surrenderBlock() !== '') return;
    if (this.online) return this.online.surrender();
    const world = this.world;
    let by = -1;
    for (const p of world.players) {
      if (p.neutral === true || !hostile(world, p.id, this.humanPlayer)) continue;
      if (world.playerStates[p.id]?.defeated === true) continue;
      by = p.id;
      break;
    }
    defeat(world, this.humanPlayer, by);
  }

  // ---- Save and load (TECH 17) ----

  /**
   * Why the match cannot be saved now ('' when it can). Not once it is over for the human: a surrender
   * changes the World outside the command record, so a save after it would not replay true.
   */
  saveBlock(): string {
    if (this.online) return 'Online matches cannot be saved locally';
    if (this.options.tutorial !== undefined) return 'Tutorials cannot be saved';
    if (this.world.replaying) return 'The match is still loading';
    if (this.world.recorder === null) return 'This match cannot be saved';
    if (this.matchOver) return 'The match is over';
    return '';
  }

  /** A save of the match now (orders waiting for the next tick included). Throws when it cannot be saved. */
  snapshot(name: string): SaveGame {
    const block = this.saveBlock();
    if (block !== '') throw new Error(`${block}.`);
    return makeSave({ options: this.options, world: this.world, humanPlayer: this.humanPlayer, waiting: this.waiting, place: this.place }, name);
  }

  /**
   * Save the match under `name` (an autosave keeps only the newest few). The snapshot is taken at once,
   * so the game may be disposed while it is written. Rejects with a message for the player.
   */
  save(name: string, autosave = false): Promise<SaveSlot> {
    let snap: SaveGame;
    try {
      snap = this.snapshot(name);
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
    return writeSave(snap, autosave);
  }

  /** An autosave of an ongoing match (none in tutorials or after the match is over); failures are logged. */
  autosave(): void {
    if (this.saveBlock() !== '') return;
    this.save(AUTOSAVE_NAME, true).then(
      () => {
        if (!this.disposed) this.controls.flash('Autosaved');
      },
      (err: unknown) => console.warn('Autosave failed:', err),
    );
  }

  /** The player picked a save in the in-game Load list (after its confirm). */
  private requestLoad(slot: SaveSlot): Promise<string> {
    const cb = this.onLoad;
    return cb !== null ? cb(slot) : Promise.resolve('Loading is not available here.');
  }

  /**
   * A loaded match: the orders that were waiting at the save are given again (they apply at the next
   * tick, as they would have), autosaves go on from its time, and the camera looks at the human's capital.
   */
  private afterLoad(waiting: readonly Command[]): void {
    for (const cmd of waiting) this.issueOrder(cmd);
    const world = this.world;
    this.nextAutosave = (Math.floor(world.time / AUTOSAVE_PERIOD) + 1) * AUTOSAVE_PERIOD;
    const capital = world.getCity(world.playerStates[this.humanPlayer]?.capital ?? -1);
    if (capital !== undefined) this.camera.focus(capital.x, capital.z, true);
    this.controls.sync(this.clock);
  }

  /** Every order from the game's UI goes through here: the World, and the waiting list for saves. */
  private issueOrder(cmd: Command): void {
    if (this.online) {
      if (this.online.waiting || this.matchOver) return;
      this.online.order(cmd);
    } else this.world.issue(cmd);
    this.waiting.push(cmd);
    if (this.clock.paused) this.showWaiting();
    if (this.clock.paused && (cmd.kind === 'armyOrder' || cmd.kind === 'sendAllArmies' || cmd.kind === 'attackArea') && cmd.player === this.humanPlayer) {
      const kind = cmd.kind === 'attackArea' ? 'attackRegion' : cmd.order.kind;
      this.selection.ui.toast(`${ARMY_ORDERS[kind].name} queued until play resumes`, 'info');
    }
  }

  /** Free the renderers, listeners, audio, DOM and the loop. The game cannot start again after this. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearInterval(this.backgroundTimer);
    this.cursor.dispose();
    this.listeners.release();
    this.resizer?.disconnect();
    for (const off of this.settingsSubs) off();
    this.settingsSubs.length = 0;
    const parts: unknown[] = [
      this.units,
      this.guns,
      this.buildings,
      this.territory,
      this.effects,
      this.terrain,
      this.fog,
      this.armyOverlay,
      this.fieldworks,
      this.siegeGear,
      this.objectives,
      this.rares,
      this.strategic,
      this.markers,
      this.music,
      // UI and input parts: the objective HUD drops its card hotkeys; the rest when they get a dispose.
      this.objectiveHud,
      this.tutorialHud,
      this.hud,
      this.minimap,
      this.input,
      this.camera,
    ];
    for (const p of parts) tryDispose(p);
    closeEffectsAudio(this.audio);
    disposeScene(this.renderer.scene);
    const gl = this.renderer.renderer;
    gl.dispose();
    gl.forceContextLoss();
    this.menu.dispose();
    for (const c of Array.from(this.uiRoot.children)) if (!this.uiBefore.has(c)) c.remove();
  }

  private exit(how: GameExit): void {
    if (this.disposed) return;
    const cb = this.onExit;
    if (cb !== null) cb(how);
  }

  private advanceSimulation(dt: number): void {
    const guest = this.online && !this.online.host;
    const steps = guest || this.online?.waiting ? 0 : this.clock.advance(dt);
    if (guest && !this.clock.paused && this.waiting.length) {
      this.waiting.length = 0;
      this.hud.clearPreview();
    }
    if (steps > 0) {
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) this.world.step(SIM_DT);
      this.simMs += ((performance.now() - t0) / steps - this.simMs) * 0.1;
      // The first tick applied every waiting order.
      if (this.waiting.length > 0) {
        this.waiting.length = 0;
        this.hud.clearPreview();
      }
      if (!this.online && this.world.time >= this.nextAutosave) {
        this.nextAutosave = (Math.floor(this.world.time / AUTOSAVE_PERIOD) + 1) * AUTOSAVE_PERIOD;
        this.autosave();
      }
    }
  }

  private frame(dt: number): void {
    this.time += dt;
    if (dt > 0) this.fps = 1 / (.95 / this.fps + .05 * dt);
    const alpha = this.online && !this.online.host ? replicaAlpha(this.world) : this.clock.alpha;

    const block = Math.floor(this.world.tick / PRUNE_TICKS);
    if (block !== this.pruneBlock) {
      this.pruneBlock = block;
      this.selection.prune(this.squadAlive);
    }

    // Camera and input (not while the game menu covers the screen).
    if (!this.menu.isOpen) {
      this.camera.update(dt);
      this.input.update(dt, alpha);
    }
    const st = this.camera.strategicT;
    const t = this.camera.target;

    // Render.
    this.renderer.setFocus(t.x, t.y, t.z);
    this.renderer.setStrategic(st);
    this.terrain.setStrategic(st);
    const raised = takeRaisedGround(this.world);
    if (raised?.length) {
      this.terrain.refreshGround(raised);
      this.buildings.refreshGround();
    }
    this.terrain.update(this.time, dt);
    this.units.sync(alpha, dt, this.camera.camera, st);
    this.guns.sync(alpha, dt, this.camera.camera, st);
    this.buildings.sync(alpha, dt, this.camera.camera, st);
    this.fieldworks.sync(alpha, dt, this.camera.camera, st);
    this.siegeGear.sync(alpha, dt, this.camera.camera, st);
    this.objectives.sync(alpha, dt, this.camera.camera, st);
    this.rares.sync(alpha, dt, this.camera.camera, st);
    // Play-test round 13: placing a Town Hall rings the ground where a new city may go.
    this.territory.update(dt, st, this.selection.ui.placing === 'town_hall', this.selection.ui.placing);
    this.effects.update(alpha, dt, this.camera.camera, st);
    if (this.effects.shake > 0) this.camera.addShake(this.effects.shake);
    this.strategic.sync(alpha, this.selection, st, this.camera.camera);
    this.markers.update(this.selection, alpha, dt, st);
    this.armyOverlay.update(dt, this.selection, st);
    this.fog.update(dt, st);
    this.terrain.view(this.camera.camera);
    this.renderer.render(this.camera.camera, dt);

    this.audio.setListenerYaw(this.camera.yaw);
    this.audio.update(t.x, t.y, t.z, this.camera.height, dt);
    this.watchMute();
    this.music.update(dt);

    // UI.
    this.hud.update(dt, this.fps, this.simMs);
    this.objectiveHud.update(dt);
    this.tutorialHud?.update(dt);
    this.minimap.update();
    this.shellAcc += dt;
    if (this.shellAcc >= SHELL_REFRESH) {
      this.shellAcc = this.shellAcc >= 2 * SHELL_REFRESH ? 0 : this.shellAcc - SHELL_REFRESH;
      this.controls.sync(this.clock);
      // The debug readout already shows the FPS.
      this.controls.setFps(settings.showFps && !this.options.debug, this.fps);
    }
  }

  /** The M key flips settings.muted in the effects audio: save it and tell the settings screen. */
  private watchMute(): void {
    if (settings.muted === this.lastMuted) return;
    this.lastMuted = settings.muted;
    updateSettings({ muted: settings.muted });
  }

  // ---- Keys ----

  private onKeyCapture(e: KeyboardEvent): void {
    if (this.menu.isOpen) {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.menu.back();
        return;
      }
      // Keys aimed at the page (not the menu's own controls) never reach the game under the menu.
      if (!this.menu.contains(e.target)) e.stopImmediatePropagation();
      return;
    }
    if ((e.code === 'F8' && !isTypingTarget(e.target)) || (e.code === 'Escape' && this.cursor.active)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.cursor.toggle();
      return;
    }
    if (e.code !== 'Escape') return;
    // Escape opens the game menu only when the game's own handlers find nothing to close or clear.
    const sel = this.selection;
    this.escIdle =
      !e.repeat &&
      !isTypingTarget(e.target) &&
      this.pointerButtons === 0 &&
      sel.size === 0 &&
      sel.building < 0 &&
      sel.trap < 0 &&
      sel.objective < 0;
    this.escChanged = false;
  }

  private onKeyAfter(e: KeyboardEvent): void {
    if (this.menu.isOpen || isTypingTarget(e.target)) return;
    const code = e.code;
    if (code === 'Escape') {
      const open = this.escIdle && !this.escChanged && !e.defaultPrevented && this.selection.objective < 0;
      this.escIdle = false;
      if (open) this.openMenu();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    switch (code) {
      case 'Pause':
        e.preventDefault();
        this.togglePause();
        return;
      case 'KeyP':
        // P is also a panel hotkey (the 9th button); a panel that took it marks the event.
        if (e.defaultPrevented) return;
        this.togglePause();
        return;
    }
    // + and - by key position, or by the character on other keyboard layouts (unless a handler used the key).
    if (e.defaultPrevented && code !== 'Equal' && code !== 'Minus' && code !== 'NumpadAdd' && code !== 'NumpadSubtract') return;
    if (code === 'Equal' || code === 'NumpadAdd' || e.key === '+') {
      e.preventDefault();
      this.stepSpeed(1);
    } else if (code === 'Minus' || code === 'NumpadSubtract' || e.key === '-') {
      e.preventDefault();
      this.stepSpeed(-1);
    }
  }
}

/** Call `dispose` on a part that has one; a failing part never stops the rest. */
function tryDispose(part: unknown): void {
  const p = part as { dispose?: unknown } | null;
  if (p === null || typeof p.dispose !== 'function') return;
  try {
    (p.dispose as () => void).call(p);
  } catch (err) {
    console.warn('Game.dispose:', err);
  }
}

/** Stop the effects audio for good (its dispose; an older GameAudio without one gets its context closed). */
function closeEffectsAudio(audio: GameAudio): void {
  const a = audio as unknown as { dispose?: unknown; ctx?: unknown };
  try {
    if (typeof a.dispose === 'function') {
      (a.dispose as () => void).call(audio);
      return;
    }
    audio.setMuted(true);
    if (typeof AudioContext !== 'undefined' && a.ctx instanceof AudioContext) void a.ctx.close().catch(() => undefined);
  } catch (err) {
    console.warn('Game.dispose: audio', err);
  }
}
