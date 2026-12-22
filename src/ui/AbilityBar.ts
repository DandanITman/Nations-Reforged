// Squad ability buttons (play-test round 10b, docs/IDEAS_round10.md sections 3 to 5): in the squad bar
// beside the stance buttons, one button per ability that a selected own squad has (data/abilities.ts),
// in the registry's order. A click uses it on every selected squad that has it (a toggle switches on, or
// off when all are on); a right click switches it for all matching squads (the "A" mark in the corner,
// as the general skills). The cooldown shows as the general skills' shade with the seconds left (the
// soonest of the squads); a toggle that is on lights up. The first two buttons take 0 and Shift + 0
// (ABILITY_KEYS). Icons: painted abilities/<id>.png, else the SVG below.

import { ABILITIES, type AbilityId, type AbilityMode } from '../data/abilities';
import type { Selection } from '../input/Selection';
import { keyLabel, shiftKey, type HotkeyAction } from '../input/UiState';
import { abilitiesOfSquad, abilityProblem, type AbilitySlot } from '../sim/abilities';
import type { Command, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { el, setText } from './dom';
import { formatDuration } from './econText';
import { iconOr } from './iconFiles';
import { iconButton, setKeyCap } from './panelKit';

/** Hotkey owner of the ability buttons. */
const ABILITY_KEYS_OWNER = 'abilities';
/**
 * Keys of the first two ability buttons: 0, then Shift + 0 (routed as panel keys by hotkeys.ts). Every
 * panel key and its Shift layer is taken in the squad view, and ] and / type + and - on common European
 * layouts (the speed keys), so the abilities take the one free key beside the group keys 1 to 9. Later
 * buttons have no key.
 */
export const ABILITY_KEYS: readonly string[] = ['Digit0', shiftKey('Digit0')];

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

/** Fallback icons (flat, currentColor) until the painted ones exist. */
const FALLBACK: Readonly<Record<AbilityId, string>> = {
  // A spear set at an angle, butt in the ground, over a ground line.
  setSpears: svg(
    '<path d="M3 13.6 12.6 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M11 3.2l3.8-1.4-1.4 3.8z" fill="currentColor"/>' +
      '<path d="M1.2 14.4h8.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/>',
  ),
  // Two forward chevrons behind a lance point.
  charge: svg(
    '<path d="M1.6 4l4 4-4 4M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>' +
      '<path d="M10.4 6.2 15 8l-4.6 1.8z" fill="currentColor"/>',
  ),
  // Three slanted stakes in the ground.
  plantStakes: svg(
    '<path d="M3 14 6.4 4M7.2 14 10.6 4M11.4 14 14.8 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M1 14.4h14" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>',
  ),
  // A gun barrel held back by a bar: hold, then all at once.
  holdVolley: svg(
    '<path d="M1.4 9.4h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M2 10.4l-.6 3h2.6l.8-3z" fill="currentColor"/>' +
      '<path d="M13 3v10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  ),
  // Riders (dots) spreading out with arrows.
  scatter: svg(
    '<circle cx="8" cy="8" r="1.6" fill="currentColor"/>' +
      '<path d="M5.4 5.4 2.2 2.2M10.6 5.4l3.2-3.2M5.4 10.6l-3.2 3.2M10.6 10.6l3.2 3.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
      '<circle cx="2" cy="2" r="1.2" fill="currentColor"/><circle cx="14" cy="2" r="1.2" fill="currentColor"/>' +
      '<circle cx="2" cy="14" r="1.2" fill="currentColor"/><circle cx="14" cy="14" r="1.2" fill="currentColor"/>',
  ),
  // A wheeling arrow: out, round and back.
  wheelAway: svg(
    '<path d="M3 13V7.4a4.4 4.4 0 0 1 8.8 0V10" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/>' +
      '<path d="M9 9.4h5.6L11.8 14z" fill="currentColor"/>',
  ),
  // A burning stone.
  incendiary: svg(
    '<circle cx="6.6" cy="10.4" r="4" fill="currentColor"/>' +
      '<path d="M10 7.2c1.4-1 1.2-2.8.4-4.2 2.2.6 4 2.6 3.6 5.2-.2 1.6-1.4 2.6-2.8 2.8.6-1.2.2-2.6-1.2-3.8z" fill="#f0a040"/>',
  ),
  // Round 10b nation abilities. Longbow Palings: a bow over a row of stakes pointing at the foe.
  palings: svg(
    '<path d="M2 14 8.4 7.6M5.6 14 12 7.6M9.2 14 15 8.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
      '<path d="M2.4 1.6a7 7 0 0 1 0 8" stroke="currentColor" stroke-width="1.3" fill="none"/>' +
      '<path d="M2.4 1.6v8" stroke="currentColor" stroke-width="0.7" opacity="0.8"/>',
  ),
  // Hollow Square: a square of dots (men) round an empty middle.
  hollowSquare: svg(
    '<rect x="2.4" y="2.4" width="11.2" height="11.2" stroke="currentColor" stroke-width="2.2" fill="none" stroke-dasharray="1.6 1.2"/>' +
      '<circle cx="8" cy="8" r="1" fill="currentColor" opacity="0.6"/>',
  ),
  // Pila: a heavy javelin with its long iron shank, bent where it struck a shield.
  pila: svg(
    '<path d="M1.6 14.4 9 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M9 7l2.6-3.4 2.8-.6" stroke="currentColor" stroke-width="1.1" fill="none" stroke-linecap="round"/>' +
      '<path d="M14.4 3l1-1.6-.2 2.2z" fill="currentColor"/>' +
      '<path d="M8 7.6l1.6 1.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  ),
  // Metsubushi: a smoke cloud rising from a small round bomb with its fuse.
  metsubushi: svg(
    '<circle cx="5.4" cy="7" r="3" fill="currentColor" opacity="0.55"/>' +
      '<circle cx="9.6" cy="5.6" r="3.4" fill="currentColor" opacity="0.7"/>' +
      '<circle cx="11.6" cy="9" r="2.6" fill="currentColor" opacity="0.5"/>' +
      '<circle cx="5" cy="12.4" r="2" fill="currentColor"/>' +
      '<path d="M6.2 10.8l1.2-1.4" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>',
  ),
  // Umadome: a bamboo fence frame, two posts and slanted rails.
  umadome: svg(
    '<path d="M3 14V3M13 14V3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M3 5.6 13 4.4M3 10.4 13 9.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path d="M5.5 14V4.6M8 14V4.4M10.5 14V4.2" stroke="currentColor" stroke-width="1" opacity="0.6"/>',
  ),
  // Arrow Storm: three arrows in flight with speed lines behind them.
  arrowStorm: svg(
    '<path d="M4 4.4h9M4 8h9M4 11.6h9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path d="M15 4.4l-2.2-1.4v2.8zM15 8l-2.2-1.4v2.8zM15 11.6l-2.2-1.4v2.8z" fill="currentColor"/>' +
      '<path d="M1 4.4h1.4M1 8h1.4M1 11.6h1.4" stroke="currentColor" stroke-width="1" opacity="0.5" stroke-linecap="round"/>',
  ),
  // Kirikomi (Japan, round 16): a raised katana with its guard, speed lines behind (until a painted
  // icon exists the painted Charge! file stands in, src/assets/icons/abilities/kirikomi.webp).
  kirikomi: svg(
    '<path d="M5.6 10.4 14.6 1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M3.6 8.4l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M5 11 2 14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M1 5.4h3M1.6 2.6h3" stroke="currentColor" stroke-width="1" opacity="0.5" stroke-linecap="round"/>',
  ),
  // The war moves of the expansion nations (round 17), for when the painted file is missing.
  // Riders turning back: a hairpin arrow.
  feignedRetreat: svg(
    '<path d="M2 12h8a4 4 0 0 0 0-8H5M7.6 1.4 5 4l2.6 2.6" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // A whistle and its sound.
  deathWhistle: svg(
    '<path d="M2 9.5a3 3 0 1 0 6 0V6H2zM10.5 5.5a4 4 0 0 1 0 6M12.8 3.5a7 7 0 0 1 0 10" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // An arrow straight through a line of men.
  stampede: svg(
    '<path d="M1 8h13M11 5l3 3-3 3M6.5 1.5v3.5M6.5 11v3.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // A jet of flame from a pipe.
  greekFire: svg(
    '<path d="M1 8h4M5 6v4M6.5 8c3-4 6-3 8.5-5-1 3 .5 7-1 10-2-2-5-1-7.5-5z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // Rockets coming down.
  rocketSwarm: svg(
    '<path d="M2 2l5 5M7 1l5 5M1 7l5 5M4.5 7H7V4.5M9.5 6H12V3.5M3.5 12H6V9.5M10 11l4 4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // Two tall shields.
  walkingWalls: svg(
    '<path d="M2 2h5v11l-2.5 1.5L2 13zM9 2h5v11l-2.5 1.5L9 13z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  // Boulders on a slope.
  rollingStones: svg(
    '<path d="M1 5l14 9M5 2.5a2 2 0 1 0 .1 0M11 6a2 2 0 1 0 .1 0" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
};

/** The icon of an ability: the painted file when there is one, else the fallback SVG. */
export function abilityIcon(id: AbilityId): string {
  return iconOr('abilities', id, FALLBACK[id]);
}

export interface AbilityBarDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

interface AbilityButton {
  id: AbilityId;
  box: HTMLDivElement;
  root: HTMLButtonElement;
  kbd: HTMLElement;
  fill: HTMLDivElement;
  time: HTMLSpanElement;
  auto: HTMLSpanElement;
  /** The hotkey shown ('' for none). */
  key: string;
  /** What the last patch showed, to skip unchanged writes. */
  pct: number;
  state: number;
  autoState: boolean | null;
  reason: string;
}

/** Squads that have the ability, and what a use or a click needs to know about them. */
interface Tally {
  squads: number;
  on: number;
  /** Seconds until the soonest squad is ready again (0: one is ready now). */
  left: number;
  cooldown: number;
  /** Squads that can use (or switch on) it now. */
  ready: number[];
  /** The reason of the first squad that cannot. */
  reason: string;
}

export class AbilityBar {
  readonly root: HTMLDivElement;
  private readonly deps: AbilityBarDeps;
  private readonly buttons = new Map<AbilityId, AbilityButton>();
  /** The buttons shown, in the registry's order. */
  private shown: AbilityButton[] = [];
  private own: readonly Squad[] = [];
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private readonly tally: Tally = { squads: 0, on: 0, left: 0, cooldown: 0, ready: [], reason: '' };

  constructor(parent: HTMLElement, deps: AbilityBarDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-abil');
    this.root.hidden = true;
    for (const def of ABILITIES) {
      const box = el('div', 'rw-skill');
      const ib = iconButton('rw-ibtn-sm rw-skillbtn rw-abtn', abilityIcon(def.id), def.name);
      const fill = el('div', 'rw-skill-cd');
      const time = el('span', 'rw-skill-time');
      ib.root.append(fill, time);
      const auto = el('span', 'rw-skill-auto', 'A');
      auto.title = `Auto-cast ${def.name} for all your matching squads, including new recruits.`;
      box.append(ib.root, auto);
      box.hidden = true;
      const id = def.id;
      ib.root.addEventListener('click', () => this.use(id));
      ib.root.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.toggleAuto(id);
      });
      auto.addEventListener('click', () => this.toggleAuto(id));
      this.root.append(box);
      this.buttons.set(id, { id, box, root: ib.root, kbd: ib.kbd, fill, time, auto, key: '', pct: -1, state: -1, autoState: null, reason: '\u0000' });
    }
    parent.append(this.root);
  }

  /** Show the buttons of the own selection (call when the selection changed). */
  setSquads(own: readonly Squad[]): void {
    this.own = own;
    const { world } = this.deps;
    this.shown = [];
    this.hotkeys.clear();
    for (const def of ABILITIES) {
      const b = this.buttons.get(def.id)!;
      let has = false;
      for (const sq of own) {
        if (sq.type.role === 'military' && slotFor(world, sq, def.id) !== undefined) {
          has = true;
          break;
        }
      }
      b.box.hidden = !has;
      b.pct = -1;
      b.state = -1;
      b.autoState = null;
      b.reason = '\u0000';
      if (!has) continue;
      // Reconcile old squad-local flags only on selection, through the recorded command path.
      if (this.autoEnabled(def.id) && world.squads.some(sq =>
        sq.owner === this.deps.humanPlayer && !sq.destroyed && slotFor(world, sq, def.id)?.auto === false)) {
        this.setAuto(def.id, true);
      }
      const key = ABILITY_KEYS[this.shown.length] ?? '';
      this.shown.push(b);
      b.key = key;
      setKeyCap(b.kbd, key);
      if (key !== '') this.hotkeys.set(key, () => this.use(def.id));
    }
    this.root.hidden = this.shown.length === 0;
    this.deps.selection.ui.setHotkeys(ABILITY_KEYS_OWNER, this.root.hidden ? null : this.hotkeys);
    if (!this.root.hidden) this.patch();
  }

  /** Patch cooldowns, on states and auto marks (about 10 Hz). */
  patch(): void {
    for (const b of this.shown) {
      const t = this.count(b.id);
      const pct = t.left > 0 ? Math.round((t.left / Math.max(1, t.cooldown)) * 100) : 0;
      if (pct !== b.pct) {
        b.pct = pct;
        b.fill.style.height = `${pct}%`;
      }
      setText(b.time, t.left > 0 ? formatDuration(t.left) : '');
      const state = t.on === 0 ? 0 : t.on === t.squads ? 1 : 2;
      if (state !== b.state) {
        b.state = state;
        b.root.classList.toggle('on', state === 1);
        b.root.classList.toggle('some', state === 2);
      }
      const autoState = this.autoEnabled(b.id);
      if (autoState !== b.autoState) {
        b.autoState = autoState;
        b.auto.classList.toggle('on', autoState);
      }
      const reason = t.ready.length > 0 || t.on > 0 ? '' : t.reason;
      if (reason === b.reason) continue;
      b.reason = reason;
      b.root.classList.toggle('off', reason !== '');
      const def = ABILITIES.find((d) => d.id === b.id)!;
      const key = b.key !== '' ? ` (${keyLabel(b.key)})` : '';
      const kind = def.kind === 'toggle' ? ' Click to switch on or off.' : ` Cooldown ${formatDuration(def.cooldown)}.`;
      b.root.title = `${def.name}${key}: ${def.help}${kind} Right-click to switch auto-cast for all matching squads.` + (reason !== '' ? `\n${reason}` : '');
    }
  }

  /** Count the own squads that have the ability (reuses one tally; UI only). */
  private count(id: AbilityId): Tally {
    const { world } = this.deps;
    const t = this.tally;
    t.squads = 0;
    t.on = 0;
    t.left = Infinity;
    t.cooldown = 0;
    t.ready.length = 0;
    t.reason = '';
    for (const sq of this.own) {
      if (world.getSquad(sq.id) !== sq) continue;
      const slot = slotFor(world, sq, id);
      if (slot === undefined) continue;
      t.squads++;
      if (slot.on) t.on++;
      t.cooldown = slot.def.cooldown;
      t.left = Math.min(t.left, Math.max(0, slot.readyAt - world.time));
      const why = abilityProblem(world, sq, slot);
      if (why === '') t.ready.push(sq.id);
      else if (t.reason === '') t.reason = why;
    }
    if (!Number.isFinite(t.left)) t.left = 0;
    return t;
  }

  /** Click or hotkey: use the ability on the selected squads that have it. */
  private use(id: AbilityId): void {
    const { humanPlayer, issue, selection } = this.deps;
    const b = this.buttons.get(id);
    const t = this.count(id);
    if (t.squads === 0) return;
    const def = ABILITIES.find((d) => d.id === id)!;
    let mode: AbilityMode = 'use';
    let ids = t.ready;
    if (def.kind === 'toggle') {
      // All on: switch them off. Else switch the rest on.
      if (t.on === t.squads) {
        mode = 'off';
        ids = this.idsWith(id);
      } else {
        mode = 'on';
      }
    }
    if (ids.length === 0) {
      if (t.reason !== '') selection.ui.toast(t.reason);
      if (b) deny(b.root);
      return;
    }
    issue({ kind: 'ability', player: humanPlayer, squadIds: ids.slice(), ability: id, mode });
  }

  /** A mixed legacy group shows Auto if any matching squad has it, even outside the selection. */
  private autoEnabled(id: AbilityId): boolean {
    const { world, humanPlayer } = this.deps;
    return world.squads.some(sq => sq.owner === humanPlayer && !sq.destroyed && slotFor(world, sq, id)?.auto);
  }

  private toggleAuto(id: AbilityId): void {
    this.setAuto(id, !this.autoEnabled(id));
  }

  private setAuto(id: AbilityId, enabled: boolean): void {
    const { humanPlayer, issue } = this.deps;
    // One matching source identifies the command. The sim expands it independently of roster size.
    const source = this.idsWith(id)[0];
    if (source === undefined) return;
    issue({ kind: 'ability', player: humanPlayer, playerWide: true, squadIds: [source],
      ability: id, mode: enabled ? 'auto' : 'manual' });
  }

  private idsWith(id: AbilityId): number[] {
    const out: number[] = [];
    for (const sq of this.own) if (this.deps.world.getSquad(sq.id) === sq && slotFor(this.deps.world, sq, id) !== undefined) out.push(sq.id);
    return out;
  }
}

/** The squad's slot of the ability, or undefined when it does not have it. */
function slotFor(world: World, sq: Squad, id: AbilityId): AbilitySlot | undefined {
  const slots = abilitiesOfSquad(world, sq).slots;
  for (let i = 0; i < slots.length; i++) if (slots[i]!.def.id === id) return slots[i];
  return undefined;
}

/** Shake a button that cannot be pressed now. */
function deny(b: HTMLButtonElement): void {
  b.classList.remove('deny');
  void b.offsetWidth;
  b.classList.add('deny');
}
