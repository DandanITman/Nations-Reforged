// In-game menu (docs/TECH.md sections 28.1 and 17): Escape opens it when nothing else is open. Resume,
// Settings, Save Game (a name prompt), Load Game (the load list; loading asks first), Surrender and Quit to
// Menu (each with a confirm), and Post-match once the match is over for the player. The game holds the
// sim while it is open.

import { cleanSaveName, SAVE_NAME_MAX, type SaveSlot } from '../save';
import { el, isolatePointer, setIconLabel, setText, withIcon } from '../ui/dom';
import { LoadList } from './LoadList';
import { SettingsScreen } from './SettingsScreen';

export interface GameMenuDeps {
  online?: boolean;
  /** The menu closed (the game lets the sim run again). */
  onClose(): void;
  onSurrender(): void;
  onQuit(): void;
  onPostMatch(): void;
  /** Why surrender is not possible now ('' when it is). */
  surrenderBlock(): string;
  /** True when the match is over for the human (decided, or the human is defeated). */
  matchOver(): boolean;
  /** Why the match cannot be saved now ('' when it can). */
  saveBlock(): string;
  /** A suggested name for a new save. */
  saveName(): string;
  /** Save under `name`; rejects with an Error whose message is shown. */
  onSave(name: string): Promise<void>;
  /** Load a save (the player confirmed). Resolves '' once loading has started, else why it cannot. */
  onLoad(slot: SaveSlot): Promise<string>;
}

type View = 'main' | 'settings' | 'surrender' | 'quit' | 'save' | 'load';

export class GameMenu {
  readonly root: HTMLDivElement;
  private readonly deps: GameMenuDeps;
  private readonly card: HTMLDivElement;
  private readonly main: HTMLDivElement;
  private readonly mainNote: HTMLDivElement;
  private readonly confirm: HTMLDivElement;
  private readonly confirmText: HTMLDivElement;
  private readonly confirmYes: HTMLButtonElement;
  private readonly surrenderBtn: HTMLButtonElement;
  private readonly postMatchBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly savePage: HTMLDivElement;
  private readonly saveInput: HTMLInputElement;
  private readonly saveNote: HTMLDivElement;
  private readonly saveOk: HTMLButtonElement;
  private settings: SettingsScreen | null = null;
  private loadList: LoadList | null = null;
  private view: View = 'main';
  private saving = false;

  constructor(parent: HTMLElement, deps: GameMenuDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-gamemenu');
    this.root.hidden = true;
    this.card = el('div', 'rw-panel rw-menu-card rw-gamemenu-card');

    this.main = el('div', 'rw-menu-page');
    this.main.append(el('h2', 'rw-menu-heading', deps.online ? 'Online Match' : 'Game Menu'));
    const list = el('div', 'rw-menu-list');
    // Painted icons beside the labels (menu/*.png, hud/settings.png) where the files exist.
    list.append(withIcon(this.button('Resume', () => this.close(), 'rw-menu-btn-primary'), 'menu', 'resume'));
    this.postMatchBtn = withIcon(this.button('Post-match', () => deps.onPostMatch()), 'menu', 'postMatch');
    list.append(this.postMatchBtn);
    list.append(withIcon(this.button('Settings', () => this.show('settings')), 'hud', 'settings'));
    this.saveBtn = withIcon(this.button('Save Game', () => this.show('save')), 'menu', 'saveGame');
    if (!deps.online) list.append(this.saveBtn, withIcon(this.button('Load Game', () => this.show('load')), 'menu', 'loadGame'));
    this.surrenderBtn = withIcon(this.button('Surrender', () => this.show('surrender'), 'rw-menu-btn-danger'), 'menu', 'surrender');
    list.append(this.surrenderBtn);
    list.append(withIcon(this.button('Quit to Menu', () => this.show('quit')), 'menu', 'quit'));
    this.mainNote = el('div', 'rw-gamemenu-note');
    this.mainNote.hidden = true;
    this.main.append(list, this.mainNote);

    this.confirm = el('div', 'rw-menu-page rw-confirm');
    this.confirmText = el('div', 'rw-confirm-text');
    const actions = el('div', 'rw-menu-actions');
    this.confirmYes = this.button('', () => this.confirmed(), 'rw-menu-btn-danger');
    actions.append(this.button('Cancel', () => this.show('main')), this.confirmYes);
    this.confirm.append(this.confirmText, actions);

    // Save Game: a name, then Save.
    this.savePage = el('div', 'rw-menu-page rw-saveprompt');
    this.savePage.append(el('h2', 'rw-menu-heading', 'Save Game'));
    const label = el('label', 'rw-saveprompt-field');
    label.append(el('span', 'rw-settings-label', 'Name'));
    this.saveInput = el('input', 'rw-input rw-saveprompt-input');
    this.saveInput.type = 'text';
    this.saveInput.maxLength = SAVE_NAME_MAX;
    this.saveInput.spellcheck = false;
    this.saveInput.autocomplete = 'off';
    this.saveInput.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        void this.doSave();
      }
    });
    label.append(this.saveInput);
    this.saveNote = el('div', 'rw-saveprompt-note');
    this.saveNote.hidden = true;
    const saveActions = el('div', 'rw-menu-actions');
    this.saveOk = this.button('Save', () => void this.doSave(), 'rw-menu-btn-primary');
    saveActions.append(this.button('Cancel', () => this.show('main')), this.saveOk);
    this.savePage.append(label, this.saveNote, saveActions);

    this.card.append(this.main, this.confirm, this.savePage);
    this.root.append(this.card);
    isolatePointer(this.root);
    // Keys typed in the menu (sliders, buttons, the save name) never reach the game's hotkeys.
    this.root.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    parent.append(this.root);
    this.show('main');
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** True when `target` is inside the menu. */
  contains(target: EventTarget | null): boolean {
    return target instanceof Node && this.root.contains(target);
  }

  open(): void {
    if (this.isOpen) return;
    this.root.hidden = false;
    this.note('');
    this.show('main');
  }

  close(): void {
    if (!this.isOpen) return;
    this.closePages();
    this.root.hidden = true;
    this.deps.onClose();
  }

  /** Escape: back one level, or close from the first page. */
  back(): void {
    if (this.view === 'main') this.close();
    else this.show('main');
  }

  dispose(): void {
    this.closePages();
    this.root.remove();
  }

  private show(view: View): void {
    this.view = view;
    this.closePages();
    this.main.hidden = view !== 'main';
    this.confirm.hidden = view !== 'surrender' && view !== 'quit';
    this.savePage.hidden = view !== 'save';
    if (view === 'main') {
      const over = this.deps.matchOver();
      this.postMatchBtn.hidden = !over;
      const block = this.deps.surrenderBlock();
      this.surrenderBtn.disabled = block !== '';
      this.surrenderBtn.title = block;
      const saveBlock = this.deps.saveBlock();
      this.saveBtn.disabled = saveBlock !== '';
      this.saveBtn.title = saveBlock;
      this.focusFirst(this.main);
    } else if (view === 'settings') {
      this.settings = new SettingsScreen(this.card, () => this.show('main'));
      this.focusFirst(this.settings.root);
    } else if (view === 'save') {
      this.saving = false;
      this.saveOk.disabled = false;
      this.saveInput.disabled = false;
      this.saveInput.value = this.deps.saveName();
      this.setSaveNote('');
      this.saveInput.focus({ preventScroll: true });
      this.saveInput.select();
    } else if (view === 'load') {
      const keep = !this.deps.matchOver() && this.deps.saveBlock() === '';
      this.loadList = new LoadList(this.card, {
        confirmLoad: keep ? 'Load this save? The match being played is autosaved first.' : 'Load this save? The match being played will be lost.',
        onBack: () => this.show('main'),
        onLoad: (slot) => this.deps.onLoad(slot),
      });
      this.loadList.firstButton?.focus({ preventScroll: true });
    } else {
      const quit = view === 'quit';
      const over = this.deps.matchOver();
      this.confirmText.textContent = quit
        ? over
          ? 'Quit to the main menu?'
          : this.deps.online
            ? 'Leave the match? Your nation will surrender.'
          : this.deps.saveBlock() === ''
            ? 'Quit to the main menu? The match is autosaved first, so you can load it later.'
            : 'Quit to the main menu? This match will be lost.'
        : 'Surrender this match? Your nation is defeated at once.';
      setIconLabel(this.confirmYes, 'menu', quit ? 'quit' : 'surrender', quit ? 'Quit to Menu' : 'Surrender');
      this.focusFirst(this.confirm);
    }
  }

  private async doSave(): Promise<void> {
    if (this.saving || this.view !== 'save') return;
    // The name as it is stored (tidied), so the note below shows what the load list will.
    const name = cleanSaveName(this.saveInput.value) || this.deps.saveName();
    this.saving = true;
    this.saveOk.disabled = true;
    this.saveInput.disabled = true;
    this.setSaveNote('Saving...');
    try {
      await this.deps.onSave(name);
      if (this.view !== 'save') return;
      this.show('main');
      this.note(`Saved as "${name}".`);
    } catch (err) {
      if (this.view !== 'save') return;
      this.saving = false;
      this.saveOk.disabled = false;
      this.saveInput.disabled = false;
      this.setSaveNote(err instanceof Error && err.message !== '' ? err.message : 'The game could not be saved.', true);
      this.saveInput.focus({ preventScroll: true });
    }
  }

  private setSaveNote(text: string, bad = false): void {
    setText(this.saveNote, text);
    this.saveNote.hidden = text === '';
    this.saveNote.classList.toggle('bad', bad);
  }

  /** A line under the main page's buttons ('' hides it). */
  private note(text: string): void {
    setText(this.mainNote, text);
    this.mainNote.hidden = text === '';
  }

  private confirmed(): void {
    if (this.view === 'surrender') {
      this.close();
      this.deps.onSurrender();
    } else if (this.view === 'quit') {
      this.deps.onQuit();
    }
  }

  private closePages(): void {
    this.settings?.dispose();
    this.settings = null;
    this.loadList?.dispose();
    this.loadList = null;
  }

  private focusFirst(page: HTMLElement): void {
    const b = page.querySelector<HTMLButtonElement>('button:not([disabled]):not([hidden])');
    b?.focus({ preventScroll: true });
  }

  private button(text: string, onClick: () => void, extra = ''): HTMLButtonElement {
    const b = el('button', `rw-menu-btn ${extra}`.trim(), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
}
