// The load list (docs/TECH.md section 17): every save on this device, newest first, with its name, when it
// was saved and its summary, and Load and Delete buttons (each with a confirm when it costs something).
// Used by the main menu's Load Game and the in-game menu's Load.

import { deleteSave, listSaves, refreshSaves, saveStorageKind, savedAtText, slotOutdated, type SaveSlot } from '../save';
import { el, setText } from '../ui/dom';

export interface LoadListDeps {
  /** Load this save. Resolves '' once loading has started, else why it cannot (shown in the list). */
  onLoad(slot: SaveSlot): Promise<string>;
  onBack(): void;
  /** In a match: loading asks first, with this question. */
  confirmLoad?: string;
}

type RowMode = 'idle' | 'delete' | 'load';

export class LoadList {
  readonly root: HTMLDivElement;
  private readonly deps: LoadListDeps;
  private readonly status: HTMLDivElement;
  private readonly rows: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private slots: SaveSlot[] = [];
  /** The row asking for a confirm, and what for. */
  private asking: { id: string; mode: RowMode } | null = null;
  private busy = false;
  private disposed = false;
  /** True once the store has answered (until then an empty list is not "no saves"). */
  private loaded = false;

  constructor(parent: HTMLElement, deps: LoadListDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-menu-page rw-loadlist');
    this.root.append(el('h2', 'rw-menu-heading', 'Load Game'));
    this.status = el('div', 'rw-loadlist-status');
    this.status.hidden = true;
    this.rows = el('div', 'rw-loadlist-rows');
    this.note = el('div', 'rw-settings-note rw-loadlist-note');
    this.note.hidden = true;
    const actions = el('div', 'rw-menu-actions');
    const back = el('button', 'rw-menu-btn', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => deps.onBack());
    actions.append(back);
    this.root.append(this.status, this.rows, this.note, actions);
    parent.append(this.root);

    // The cached list at once, then a fresh read.
    this.slots = listSaves();
    this.render();
    if (this.slots.length === 0) this.setStatus('Reading saves...');
    void this.reload();
    void saveStorageKind().then(
      (kind) => {
        if (this.disposed || kind !== 'memory') return;
        this.note.hidden = false;
        setText(this.note, 'This browser does not allow saving to disk: saves last until the page closes.');
      },
      () => undefined,
    );
  }

  /** The first button to focus (Load of the newest save, else Back). */
  get firstButton(): HTMLButtonElement | null {
    return this.root.querySelector<HTMLButtonElement>('button:not([disabled])');
  }

  dispose(): void {
    this.disposed = true;
    this.root.remove();
  }

  private async reload(): Promise<void> {
    try {
      const list = await refreshSaves();
      if (this.disposed) return;
      this.slots = list;
      this.loaded = true;
      if (!this.busy) this.setStatus('');
      // Focus moves to the newest save when it was on Back (nothing was listed yet).
      const onBack = document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement) && !this.rows.contains(document.activeElement);
      this.render();
      if (onBack) this.firstButton?.focus({ preventScroll: true });
    } catch (err) {
      if (this.disposed) return;
      this.loaded = true;
      console.warn('Saves could not be listed:', err);
      this.setStatus('The saves could not be read in this browser.', true);
      this.render();
    }
  }

  private setStatus(text: string, bad = false): void {
    setText(this.status, text);
    this.status.hidden = text === '';
    this.status.classList.toggle('bad', bad);
  }

  private render(): void {
    const focused = document.activeElement instanceof HTMLElement && this.rows.contains(document.activeElement);
    this.rows.replaceChildren();
    if (this.slots.length === 0) {
      if (this.loaded) this.rows.append(el('div', 'rw-loadlist-empty', 'No saved games yet. Save from the game menu (Escape) during a match.'));
      return;
    }
    for (const slot of this.slots) this.rows.append(this.row(slot));
    if (focused) this.firstButton?.focus({ preventScroll: true });
  }

  private row(slot: SaveSlot): HTMLDivElement {
    const row = el('div', 'rw-loadlist-row');
    const info = el('div', 'rw-loadlist-info');
    const title = el('div', 'rw-loadlist-name', slot.name);
    if (slot.autosave) title.append(el('span', 'rw-loadlist-tag', 'Autosave'));
    const outdated = slotOutdated(slot);
    const meta = el('div', 'rw-loadlist-meta', [savedAtText(slot.savedAt), slot.summary].filter((t) => t !== '').join(' · '));
    info.append(title, meta);
    if (outdated) info.append(el('div', 'rw-loadlist-old', 'Made by another version of the game: it cannot be loaded.'));
    row.append(info);

    const buttons = el('div', 'rw-loadlist-buttons');
    const mode = this.asking !== null && this.asking.id === slot.id ? this.asking.mode : 'idle';
    if (mode === 'idle') {
      const load = this.button('Load', 'rw-menu-btn-primary', () => {
        if (this.deps.confirmLoad !== undefined) this.ask(slot.id, 'load');
        else void this.load(slot);
      });
      load.disabled = outdated || this.busy;
      if (outdated) load.title = 'Made by another version of the game';
      const del = this.button('Delete', 'rw-menu-btn-danger', () => this.ask(slot.id, 'delete'));
      del.disabled = this.busy;
      buttons.append(load, del);
    } else {
      row.classList.add('asking');
      const question = mode === 'delete' ? 'Delete this save?' : (this.deps.confirmLoad ?? 'Load this save?');
      buttons.append(el('span', 'rw-loadlist-ask', question));
      const yes = this.button(mode === 'delete' ? 'Delete' : 'Load', mode === 'delete' ? 'rw-menu-btn-danger' : 'rw-menu-btn-primary', () => {
        this.asking = null;
        if (mode === 'delete') void this.remove(slot);
        else void this.load(slot);
      });
      const no = this.button(mode === 'delete' ? 'Keep' : 'Cancel', '', () => {
        this.asking = null;
        this.render();
      });
      yes.disabled = this.busy;
      buttons.append(no, yes);
      queueMicrotask(() => {
        if (!this.disposed && yes.isConnected) no.focus({ preventScroll: true });
      });
    }
    row.append(buttons);
    return row;
  }

  private ask(id: string, mode: RowMode): void {
    this.asking = { id, mode };
    this.render();
  }

  private async load(slot: SaveSlot): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.setStatus(`Loading ${slot.name}...`);
    this.render();
    let problem: string;
    try {
      problem = await this.deps.onLoad(slot);
    } catch (err) {
      problem = err instanceof Error ? err.message : 'The save could not be loaded.';
    }
    if (this.disposed) return;
    this.busy = false;
    this.setStatus(problem, problem !== '');
    this.render();
  }

  private async remove(slot: SaveSlot): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await deleteSave(slot.id);
      if (this.disposed) return;
      this.slots = this.slots.filter((s) => s.id !== slot.id);
      this.setStatus('');
    } catch (err) {
      if (this.disposed) return;
      this.setStatus(err instanceof Error ? err.message : 'The save could not be deleted.', true);
    }
    this.busy = false;
    this.render();
  }

  private button(text: string, extra: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', `rw-menu-btn rw-loadlist-btn ${extra}`.trim(), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
}
