// The game shell's flow (docs/TECH.md sections 28.1 and 17): the main menu over its animated backdrop, a
// match, the post-match screen, Rematch and back to the menu; loading a save (a replay under a progress
// card, then the match) from the main menu or in game, and the autosave when a match is left. One Game at
// a time; each gets a fresh canvas (the last one's WebGL context is dropped) and the shared #ui root.

import { Music } from '../audio/music/Music';
import { MAPS } from '../data/maps';
import { Backdrop } from '../menu/Backdrop';
import { MainMenu } from '../menu/MainMenu';
import { Multiplayer } from '../multiplayer/Multiplayer';
import { PostMatch } from '../menu/PostMatch';
import { ReplayOverlay } from '../menu/ReplayOverlay';
import { checkSave, readSave, type SaveGame, type SaveSlot } from '../save';
import { clonePlain } from '../save/clone';
import { el } from '../ui/dom';
import { DevReplayCheck } from './devReplayCheck';
import { Game, type GameExit, type GameOptions } from './Game';
import { MatchLoad } from './load';
import { summarize, type MatchSummary } from './summary';

export interface AppHosts {
  /** Holds the game canvas (#app). */
  app: HTMLElement;
  /** The game's UI root (#ui). */
  ui: HTMLElement;
  /** The menu layer (#menu), over the game. */
  menu: HTMLElement;
}

/** Seeds for the menu backdrop, one per visit in turn. */
const BACKDROP_SEEDS: readonly number[] = [4207, 1337, 90210, 2718, 31415];

/** Dev tools from the URL. */
export interface AppDev {
  /** ?replaycheck=1: check that the running match replays true (TECH 17). */
  replayCheck?: boolean;
  /** Initial lobby seed, including an explicit ?seed=0; omitted callers get a fresh seed. */
  initialSeed?: number;
}

export class App {
  private readonly hosts: AppHosts;
  private readonly mainMenu: MainMenu;
  private readonly multiplayer: Multiplayer;
  private firstVisit = true;
  private readonly debug: boolean;
  private readonly devCheck: DevReplayCheck | null;
  private game_: Game | null = null;
  private backdrop: Backdrop | null = null;
  private menuMusic: Music | null = null;
  private post: PostMatch | null = null;
  private loading: HTMLDivElement | null = null;
  /** A save being replayed (before its Game is built), or null. */
  private matchLoad: MatchLoad | null = null;
  private visits = 0;

  constructor(hosts: AppHosts, debug: boolean, dev: AppDev = {}) {
    this.hosts = hosts;
    this.debug = debug;
    this.mainMenu = new MainMenu(hosts.menu, (options) => this.requestStart(options), (slot) => this.loadSlot(slot), dev.initialSeed);
    this.mainMenu.debug = debug;
    this.multiplayer = new Multiplayer({
      ui: hosts.ui,
      start: (options, play, loaded) => {
        this.endGame();
        this.mainMenu.hide();
        this.dropBackdrop();
        const game = new Game(this.freshCanvas(), hosts.ui, options, loaded, play);
        this.adopt(game);
        game.start();
        return game;
      },
      fail: message => {
        this.multiplayer.leave();
        this.showMenu();
        this.mainMenu.notice(message);
      },
    });
    this.mainMenu.onMultiplayer = (card,back) => this.multiplayer.open(card,back);
    this.devCheck = dev.replayCheck === true ? new DevReplayCheck(() => this.game_) : null;
  }

  /** The match being played, or null. */
  get game(): Game | null {
    return this.game_;
  }

  /** The main menu over the backdrop. */
  showMenu(): void {
    this.cancelLoad();
    this.endGame();
    this.closePost();
    this.ensureBackdrop();
    this.mainMenu.show();
    if (this.firstVisit) {
      this.firstVisit = false;
      if (this.multiplayer.autoOpen()) this.mainMenu.openMultiplayer();
    }
  }

  /**
   * Start a match after a loading card has painted (building a match takes a moment): used by the
   * menu's Start and by Rematch.
   */
  requestStart(options: GameOptions): void {
    if (this.loading !== null) return;
    const card = el('div', 'rw-loading');
    const map = options.rules !== undefined ? MAPS[options.rules.map]?.name : undefined;
    card.append(el('div', 'rw-loading-title', 'Preparing the battlefield'), el('div', 'rw-loading-sub', map ?? 'Skirmish'));
    this.hosts.menu.append(card);
    this.loading = card;
    // Two frames: the card paints first, then the match is built.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.loading?.remove();
        this.loading = null;
        this.startGame(options);
      }),
    );
  }

  /** Start a match (the menu, backdrop and post-match screen go). Null when it could not start. */
  startGame(options: GameOptions): Game | null {
    this.cancelLoad();
    this.endGame();
    this.closePost();
    this.mainMenu.hide();
    this.dropBackdrop();
    let game: Game;
    try {
      game = new Game(this.freshCanvas(), this.hosts.ui, options);
    } catch (err) {
      console.error('The match could not start:', err);
      this.showMenu();
      this.mainMenu.notice('The match could not start. See the browser console for details.');
      return null;
    }
    this.adopt(game);
    this.mainMenu.notice('');
    game.start();
    return game;
  }

  /**
   * Load the save in `slot` (TECH 17), from the main menu or in game (the match being played is
   * autosaved first). Resolves '' once loading has started, else why it cannot.
   */
  async loadSlot(slot: SaveSlot): Promise<string> {
    if (this.loading !== null) return 'A match is already loading.';
    let save: SaveGame | null;
    try {
      save = await readSave(slot.id);
    } catch (err) {
      console.warn('The save could not be read:', err);
      return 'The save could not be read.';
    }
    if (save === null) return 'This save no longer exists.';
    const problem = checkSave(save);
    if (problem !== '') return problem;
    if (this.loading !== null) return 'A match is already loading.';
    this.game_?.autosave();
    this.startLoad(save);
    return '';
  }

  /**
   * Build a match from a save's options and replay its record under a progress card (./load), then build
   * the Game on the loaded world and play it.
   */
  private startLoad(save: SaveGame): void {
    this.endGame();
    this.closePost();
    this.mainMenu.hide();
    this.dropBackdrop();
    const overlay = new ReplayOverlay(this.hosts.menu, save.name);
    this.loading = overlay.root;
    const options: GameOptions = { ...clonePlain(save.options), debug: this.debug };
    const job = new MatchLoad(options, save, (p) => overlay.set(p));
    this.matchLoad = job;
    /** The card goes; false when this load was cancelled meanwhile. */
    const done = (): boolean => {
      overlay.dispose();
      if (this.loading === overlay.root) this.loading = null;
      if (this.matchLoad !== job) return false;
      this.matchLoad = null;
      return true;
    };
    job.promise.then(
      (loaded) => {
        if (!done() || loaded === null) return;
        let game: Game;
        try {
          game = new Game(this.freshCanvas(), this.hosts.ui, options, loaded);
        } catch (err) {
          this.loadFailed('The save could not be loaded', err);
          return;
        }
        this.adopt(game);
        this.mainMenu.notice('');
        game.start();
      },
      (err: unknown) => {
        if (done()) this.loadFailed('The save could not be replayed', err);
      },
    );
  }

  /** Back to the menu with a note after a load failed. */
  private loadFailed(what: string, err: unknown): void {
    console.error(`${what}:`, err);
    this.showMenu();
    this.mainMenu.notice(`${what}. See the browser console for details.`);
  }

  /** Stop a load that is still replaying (its card goes with it). */
  private cancelLoad(): void {
    const job = this.matchLoad;
    if (job === null) return;
    this.matchLoad = null;
    job.cancel();
  }

  /** Make `game` the match being played. */
  private adopt(game: Game): void {
    game.onExit = (how) => this.leave(game, how);
    if (!game.online) game.onLoad = (slot) => this.loadSlot(slot);
    this.game_ = game;
    expose(game);
  }

  /** The post-match screen for a summary (over the backdrop). */
  showPostMatch(summary: MatchSummary, online = false): void {
    this.endGame();
    this.mainMenu.hide();
    this.closePost();
    this.ensureBackdrop();
    this.post = new PostMatch(this.hosts.menu, summary, {
      onMenu: () => this.showMenu(),
      online,
      onRematch: () => {
        if (!online) return this.requestStart({ ...summary.options, openingWealth: 0 });
        this.showMenu();
        this.mainMenu.openMultiplayer();
      },
    });
  }

  private leave(game: Game, how: GameExit): void {
    if (game !== this.game_) return;
    if (game.online) this.multiplayer.leave();
    if (how === 'postMatch') this.showPostMatch(summarize(game.world, game.options, game.humanPlayer), !!game.online);
    else {
      // Quit to Menu keeps the match as an autosave (none once it is over, or in a tutorial).
      game.autosave();
      this.showMenu();
    }
  }

  private endGame(): void {
    const g = this.game_;
    if (g === null) return;
    this.game_ = null;
    g.onExit = null;
    g.onLoad = null;
    g.dispose();
    expose(null);
  }

  private closePost(): void {
    this.post?.dispose();
    this.post = null;
  }

  /** The animated backdrop and the menu music on it (the menu still works without WebGL). */
  private ensureBackdrop(): void {
    if (this.backdrop !== null) return;
    const seed = BACKDROP_SEEDS[this.visits++ % BACKDROP_SEEDS.length]!;
    let b: Backdrop;
    try {
      b = new Backdrop(this.hosts.menu, seed);
    } catch (err) {
      console.warn('Menu backdrop unavailable:', err);
      return;
    }
    this.backdrop = b;
    try {
      const music = new Music(b.world, 0, 'menu');
      b.onFrame = (dt) => music.update(dt);
      this.menuMusic = music;
    } catch (err) {
      // The backdrop still runs without its music.
      console.warn('Menu music unavailable:', err);
    }
    b.start();
  }

  private dropBackdrop(): void {
    this.menuMusic?.dispose();
    this.menuMusic = null;
    this.backdrop?.dispose();
    this.backdrop = null;
  }

  /** A new #view canvas in place of the old one (a lost WebGL context cannot be reused). */
  private freshCanvas(): HTMLCanvasElement {
    const old = document.getElementById('view');
    const canvas = document.createElement('canvas');
    canvas.id = 'view';
    if (old !== null && old.parentElement !== null) old.replaceWith(canvas);
    else this.hosts.app.prepend(canvas);
    return canvas;
  }
}

/** window.game for debugging in the browser console. */
function expose(game: Game | null): void {
  const w = window as unknown as { game?: Game | null };
  w.game = game;
}
