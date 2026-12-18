// Main menu (docs/TECH.md sections 28.1, 17 and 29): the title, Skirmish, Tutorial, Load Game, Settings
// and Quit (back to the title screen; a browser tab cannot close itself). Skirmish opens the setup screen,
// whose Start hands GameOptions to `onStart`; Tutorial lists the tutorials; Load Game lists the saves and
// hands the chosen one to `onLoad`. It sits over the animated backdrop.

import type { GameOptions } from '../game/Game';
import { isTypingTarget } from '../render/camera/RTSCamera';
import type { SaveSlot } from '../save';
import { settings, updateSettings } from '../settings/settings';
import { el, withIcon } from '../ui/dom';
import LOGO_URL from '../assets/branding/nations-reforged-logo-web.webp?url';
import { defaultLobby, nextLobby, type LobbyState } from './lobby';
import { LoadList } from './LoadList';
import { SettingsScreen } from './SettingsScreen';
import { SkirmishSetup } from './SkirmishSetup';
import { TutorialList } from './TutorialList';

type View = 'home' | 'skirmish' | 'multiplayer' | 'settings' | 'title' | 'load' | 'tutorial';

interface MultiplayerPage {
  dispose(): void;
  escape(): void;
}

/** Load a save; resolves '' once loading has started, else why it cannot (shown in the list). */
export type LoadHandler = (slot: SaveSlot) => Promise<string>;

export class MainMenu {
  /** The lobby the setup screen opens with (kept between visits; a rematch starts the same). */
  lobby: LobbyState;
  /** Passed into the GameOptions the setup builds (?debug=1). */
  debug = false;
  onMultiplayer: ((card: HTMLElement, onBack: () => void) => MultiplayerPage) | null = null;

  private readonly root: HTMLElement;
  private readonly onStart: (options: GameOptions) => void;
  private readonly onLoad: LoadHandler;
  private readonly screen: HTMLDivElement;
  private readonly home: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private readonly sound = el('button', 'rw-menu-sound');
  private setup: SkirmishSetup | null = null;
  private multiplayer: MultiplayerPage | null = null;
  private settings: SettingsScreen | null = null;
  private loadList: LoadList | null = null;
  private tutorials: TutorialList | null = null;
  private view: View = 'home';
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);

  constructor(root: HTMLElement, onStart: (options: GameOptions) => void, onLoad: LoadHandler = () => Promise.resolve('Loading is not available.'), initialSeed?: number) {
    this.lobby = defaultLobby(initialSeed);
    this.root = root;
    this.onStart = onStart;
    this.onLoad = onLoad;
    this.screen = el('div', 'rw-menu-screen rw-mainmenu');
    this.screen.hidden = true;

    this.home = el('div', 'rw-menu-home');
    const list = el('div', 'rw-menu-list');
    list.append(
      this.button('Skirmish', 'menu', 'skirmish', () => this.open('skirmish'), 'rw-menu-btn-primary'),
      this.multiplayerButton(),
      this.button('Load Game', 'menu', 'loadGame', () => this.open('load')),
      this.button('Tutorial', 'menu', 'tutorial', () => this.open('tutorial')),
    );
    const secondary = el('div', 'rw-menu-secondary');
    secondary.append(
      this.button('Settings', 'hud', 'settings', () => this.open('settings')),
      this.button('Return to title', 'menu', 'quit', () => this.open('title')),
    );
    this.note = el('div', 'rw-menu-note');
    this.note.hidden = true;
    const footer = el('footer', 'rw-menu-links');
    const discord = el('a', 'rw-menu-discord', 'Join Our Discord');
    discord.href = 'https://discord.gg/xBcv72CBAM';
    discord.target = '_blank';
    discord.rel = 'noopener noreferrer';
    const credits = el('a', 'rw-menu-foot', 'Credits and licenses');
    credits.href = `${import.meta.env.BASE_URL}credits.html`;
    credits.target = '_blank';
    credits.rel = 'noopener';
    footer.append(discord, credits);
    this.sound.type = 'button';
    this.sound.setAttribute('aria-keyshortcuts', 'M');
    this.sound.addEventListener('click', () => this.toggleSound());
    this.home.append(this.logo(), list, this.note, secondary, footer, this.sound);

    this.title = el('div', 'rw-menu-title');
    this.title.append(this.logo(), el('div', 'rw-menu-prompt', 'Click or press any key'));


    this.card = el('div', 'rw-panel rw-menu-card rw-mainmenu-card');
    this.screen.append(this.home, this.title, this.card);
    // On the title screen a click anywhere goes back to the menu.
    // (Not the click on Quit that just opened it.)
    this.screen.addEventListener('click', (e) => {
      if (this.view === 'title' && !(e.target instanceof Node && this.home.contains(e.target))) this.open('home');
    });
    root.append(this.screen);
  }

  get visible(): boolean {
    return !this.screen.hidden;
  }

  /** The same entry point for the menu button, an invite link and a reconnect. */
  openMultiplayer(): void {
    if (this.onMultiplayer === null) {
      this.notice('Multiplayer is unavailable.');
      return;
    }
    this.show();
    this.open('multiplayer');
  }

  show(): void {
    if (this.visible) return;
    this.screen.hidden = false;
    window.addEventListener('keydown', this.onKey);
    this.open('home');
  }

  hide(): void {
    if (!this.visible) return;
    this.screen.hidden = true;
    window.removeEventListener('keydown', this.onKey);
    this.closePages();
  }

  /** A short message under the menu buttons (cleared by the next one, or '' to hide it). */
  notice(text: string): void {
    this.note.textContent = text;
    this.note.hidden = text === '';
  }

  private toggleSound(): void {
    updateSettings({ muted: !settings.muted });
    this.sound.textContent = settings.muted ? 'Unmute' : 'Mute';
  }

  private key(e: KeyboardEvent): void {
    if (this.view === 'title') {
      if (e.repeat) return;
      e.preventDefault();
      this.open('home');
      return;
    }
    // M mutes here too (in a match the effects audio owns the key), as the settings screen says.
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
      this.toggleSound();
      return;
    }
    if (e.code !== 'Escape') return;
    if (this.multiplayer !== null) {
      if (!this.card.querySelector('dialog[open]')) e.preventDefault();
      this.multiplayer.escape();
      return;
    }
    if (this.setup?.dismissOverlay()) return;
    // Escape steps back to the home page (the setup keeps its choices).
    if (this.setup !== null) this.lobby = this.setup.snapshot();
    if (this.view !== 'home') this.open('home');
  }

  private open(view: View): void {
    this.view = view;
    this.closePages();
    this.home.hidden = view !== 'home';
    this.title.hidden = view !== 'title';
    this.card.hidden = view === 'home' || view === 'title';
    if (view === 'skirmish') {
      this.setup = new SkirmishSetup(this.card, this.lobby, {
        debug: this.debug,
        onBack: (state) => {
          this.lobby = state;
          this.open('home');
        },
        onStart: (options, state) => {
          this.lobby = nextLobby(state);
          this.onStart(options);
        },
      });
    } else if (view === 'multiplayer') {
      this.multiplayer = this.onMultiplayer!(this.card, () => this.open('home'));
    } else if (view === 'settings') {
      this.settings = new SettingsScreen(this.card, () => this.open('home'));
    } else if (view === 'load') {
      this.loadList = new LoadList(this.card, { onLoad: this.onLoad, onBack: () => this.open('home') });
      this.loadList.firstButton?.focus({ preventScroll: true });
    } else if (view === 'tutorial') {
      this.tutorials = new TutorialList(this.card, { debug: this.debug, onStart: this.onStart, onBack: () => this.open('home') });
      this.tutorials.firstButton?.focus({ preventScroll: true });
    } else if (view === 'home') {
      this.sound.textContent = settings.muted ? 'Unmute' : 'Mute';
      this.home.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
    }
  }

  private closePages(): void {
    this.multiplayer?.dispose();
    this.multiplayer = null;
    this.setup?.dispose();
    this.setup = null;
    this.settings?.dispose();
    this.settings = null;
    this.loadList?.dispose();
    this.loadList = null;
    this.tutorials?.dispose();
    this.tutorials = null;
  }

  /** Shared by the home menu and title screen. */
  private logo(): HTMLDivElement {
    const logo = el('div', 'rw-logo');
    const img = el('img', 'rw-logo-img');
    img.src = LOGO_URL;
    img.alt = 'Nations Reforged';
    img.draggable = false;
    logo.append(img);
    return logo;
  }

  /** An embedded build can send players to the origin trusted by the lobby. */
  private multiplayerButton(): HTMLAnchorElement | HTMLButtonElement {
    const page = import.meta.env.VITE_MULTIPLAYER_PAGE;
    if (!page) return this.button('Multiplayer', 'hud', 'pop', () => this.openMultiplayer());
    const link = withIcon(el('a', 'rw-menu-btn', 'Multiplayer'), 'hud', 'pop');
    link.href = page;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = 'Open the multiplayer lobby in a new tab';
    return link;
  }

  /** A menu button with its painted icon (`category/id`) beside the label. */
  private button(text: string, category: string, id: string, onClick: () => void, extra = ''): HTMLButtonElement {
    const b = withIcon(el('button', `rw-menu-btn ${extra}`.trim(), text), category, id);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
}
