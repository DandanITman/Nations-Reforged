// The load list (docs/TECH.md section 17): every save on this device, newest first, with its name, when it
// was saved and its summary, and Load and Delete buttons (each with a confirm when it costs something).
// Used by the main menu's Load Game and the in-game menu's Load.

import { deleteSave, listSaves, refreshSaves, saveStorageKind, savedAtText, slotOutdated, type SaveSlot } from '../save';
import { AGES } from '../data/ages';
import { el, setText, withIcon } from '../ui/dom';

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
  private selected = '';
  private readonly count = el('span');
  private readonly actions = el('footer', 'rw-menu-actions rw-loadlist-buttons');
  /** The row asking for a confirm, and what for. */
  private asking: { id: string; mode: RowMode } | null = null;
  private busy = false;
  private disposed = false;
  /** True once the store has answered (until then an empty list is not "no saves"). */
  private loaded = false;

  constructor(parent: HTMLElement, deps: LoadListDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-menu-page rw-loadlist');
    const header = el('header', 'rw-loadlist-heading');
    const heading = withIcon(el('h2', 'rw-menu-heading', 'Load Game'), 'menu', 'loadGame');
    const summary = el('div', 'rw-loadlist-summary');
    summary.append(this.count, el('span', '', 'Newest first'));
    this.status = el('div', 'rw-loadlist-status');
    this.status.hidden = true;
    this.rows = el('div', 'rw-loadlist-rows');
    this.note = el('div', 'rw-settings-note rw-loadlist-note');
    this.note.hidden = true;
    const back = el('button', 'rw-menu-btn', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => deps.onBack());
    header.append(heading, back);
    this.root.append(header, summary, this.status, this.rows, this.note, this.actions);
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

  /** Restore focus to the selected save, or Back if there are none. */
  get firstButton(): HTMLButtonElement | null {
    return this.rows.querySelector<HTMLButtonElement>('[aria-pressed=true]') ?? this.root.querySelector('button');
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
    this.count.textContent = `On this device · ${this.slots.length} ${this.slots.length === 1 ? 'save' : 'saves'}`;
    const slot = this.slots.find(s => s.id === this.selected) ?? this.slots[0];
    this.selected = slot?.id ?? '';
    if (this.asking?.id !== this.selected) this.asking = null;
    this.buttons(slot);
    if (!slot) {
      if (this.loaded) this.rows.append(el('div', 'rw-loadlist-empty', 'No saved games yet. Save from the game menu (Escape) during a match.'));
      return;
    }
    for (const item of this.slots) this.rows.append(this.row(item));
    if (focused) this.firstButton?.focus({ preventScroll: true });
  }

  private row(slot: SaveSlot): HTMLButtonElement {
    const row = el('button', 'rw-loadlist-row');
    row.type = 'button';
    row.disabled = this.busy;
    row.setAttribute('aria-pressed', String(this.selected === slot.id));
    const info = el('span', 'rw-loadlist-info');
    const title = el('span', 'rw-loadlist-name', slot.name);
    if (slot.autosave && slot.name !== 'Autosave') title.append(el('span', 'rw-loadlist-tag', 'Autosave'));
    // Older saves can have an arbitrary summary. Keep it intact if it has no clock suffix.
    const clock = /, (\d+:\d\d(?::\d\d)?)$/.exec(slot.summary);
    const detail = clock ? slot.summary.slice(0, clock.index) : slot.summary;
    const age = AGES.find(a => detail.endsWith(a.name));
    if (age) withIcon(row, 'ages', `age_${age.age}`);
    else withIcon(row, 'menu', 'loadGame');
    const outdated = slotOutdated(slot);
    const when = el('span', 'rw-loadlist-clock');
    when.append(outdated ? el('span', 'rw-loadlist-old', 'Version mismatch') : el('strong', '', clock?.[1] ?? ''),
      el('span', 'rw-loadlist-meta', savedAtText(slot.savedAt)));
    row.title = [slot.name, slot.summary, savedAtText(slot.savedAt)].join(' · ');
    info.append(title, el('span', 'rw-loadlist-meta', detail));
    row.append(info, when);
    row.addEventListener('click', () => {
      this.rows.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
      this.selected = slot.id;
      row.setAttribute('aria-pressed', 'true');
      this.asking = null;
      this.buttons(slot);
    });
    return row;
  }

  private buttons(slot?: SaveSlot): void {
    const buttons = this.actions;
    buttons.replaceChildren();
    const mode = this.asking?.mode ?? 'idle';
    if (mode === 'idle') {
      const load = this.button('Load Game', 'rw-menu-btn-primary', () => {
        if (!slot || slotOutdated(slot)) return;
        if (this.deps.confirmLoad !== undefined) this.ask(slot.id, 'load');
        else void this.load(slot);
      });
      load.disabled = !slot || slotOutdated(slot) || this.busy;
      if (slot && slotOutdated(slot)) load.title = 'Made by another version of the game';
      const del = this.button('Delete…', 'rw-menu-btn-danger', () => { if (slot) this.ask(slot.id, 'delete'); });
      del.disabled = !slot || this.busy;
      buttons.append(del, load);
    } else if (slot) {
      const question = mode === 'delete' ? `Delete “${slot.name}”?` : (this.deps.confirmLoad ?? 'Load this save?');
      buttons.append(el('span', 'rw-loadlist-ask', question));
      const yes = this.button(mode === 'delete' ? 'Delete' : 'Load', mode === 'delete' ? 'rw-menu-btn-danger' : 'rw-menu-btn-primary', () => {
        this.asking = null;
        if (mode === 'delete') void this.remove(slot);
        else void this.load(slot);
      });
      const no = this.button(mode === 'delete' ? 'Keep' : 'Cancel', '', () => {
        this.asking = null;
        this.buttons(slot);
        this.firstButton?.focus();
      });
      yes.disabled = this.busy;
      buttons.append(no, yes);
      no.focus({ preventScroll: true });
    }
  }

  private ask(id: string, mode: RowMode): void {
    this.asking = { id, mode };
    this.buttons(this.slots.find(s => s.id === id));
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
