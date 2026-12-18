import { MAP_KINDS, MAPS } from '../data/maps';
import { el } from '../ui/dom';
import { resolveMap, type LobbyState, type MapChoice } from './lobby';

const artwork = import.meta.glob('../assets/maps/*.webp', { eager: true, query: '?url', import: 'default' });
const name = (map: MapChoice): string => map === 'random' ? 'Random map' : MAPS[map].name;

/** Browsing a landscape never changes the seed, lobby or minimap until the selection is confirmed. */
export class BattlefieldPicker {
  readonly root = el('div', 'rw-setup-map-heading');
  private readonly dialog = el('dialog', 'rw-battlefield-picker');
  private readonly trigger = el('button', 'rw-input rw-setup-map');

  constructor(state: LobbyState, change: (map: MapChoice) => void) {
    const { trigger, dialog } = this;
    const illustration = el('img');
    illustration.alt = '';
    const title = el('strong');
    const hook = el('p');
    const art = el('div', 'rw-landscape');
    art.append(illustration, title, hook);
    const preview = (choice: MapChoice) => {
      const kind = resolveMap(choice, Number.isFinite(state.seed) ? state.seed : 0);
      illustration.src = artwork[`../assets/maps/${kind}.webp`] as string;
      title.textContent = name(choice);
      hook.textContent = choice === 'random' ? 'The map seed determines your battlefield.' : MAPS[kind].hook;
    };
    const list = el('div', 'rw-battlefields');
    const choices: MapChoice[] = [...MAP_KINDS, 'random'];
    const buttons = choices.map((kind, i) => {
      const b = el('button', 'rw-battlefield', name(kind));
      b.type = 'button';
      b.addEventListener('pointerenter', () => preview(kind));
      b.addEventListener('focus', () => preview(kind));
      b.addEventListener('click', () => {
        this.dismiss();
        change(kind);
        sync();
      });
      b.addEventListener('keydown', (e) => {
        const n = choices.length;
        const next = { ArrowUp: (i + n - 1) % n, ArrowDown: (i + 1) % n, Home: 0, End: n - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        buttons[next]?.focus();
      });
      list.append(b);
      return b;
    });
    const sync = () => {
      trigger.textContent = name(state.map);
      buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(choices[i] === state.map)));
    };
    sync();
    dialog.setAttribute('aria-label', 'Choose a battlefield');
    dialog.append(art, list);
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) this.dismiss();
    });
    dialog.addEventListener('close', () => trigger.setAttribute('aria-expanded', 'false'));
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', () => {
      const anchor = trigger.getBoundingClientRect();
      dialog.style.setProperty('--anchor-y', `${anchor.bottom + 7}px`);
      dialog.style.setProperty('--anchor-x', `${window.innerWidth - anchor.right}px`);
      dialog.showModal();
      trigger.setAttribute('aria-expanded', 'true');
      buttons[choices.indexOf(state.map)]?.focus();
      preview(state.map);
    });
    this.root.append(trigger, dialog);
  }

  dismiss(): boolean {
    if (!this.dialog.open) return false;
    this.dialog.close();
    return true;
  }
}
