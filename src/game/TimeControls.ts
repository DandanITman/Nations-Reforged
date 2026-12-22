// Time controls (docs/TECH.md section 28.2, GDD 17): small top right buttons for the game menu, pause
// and speed; the "Paused" banner; the FPS readout when the setting asks for it; a short note under the
// buttons when the game was saved (TECH 17).

import { BUILDINGS } from '../data/buildings';
import { LAYOUTS } from '../data/forts';
import { getWonder } from '../data/wonders';
import type { Command } from '../sim/types';
import { el, isolatePointer, setText } from '../ui/dom';
import { iconOr } from '../ui/iconFiles';
import { SPEEDS, speedLabel, type SimClock } from './clock';

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

// Painted icons (hud/*.png) where the files exist, else the inline SVGs.
const MENU_ICON = iconOr('hud', 'menu', svg('<path d="M3 4.5h10M3 8h10M3 11.5h10" stroke="#d6dbe1" stroke-width="1.5" stroke-linecap="round" fill="none"/>'));
const LOCK_ICON = svg('<path d="M1 6V1h5m4 0h5v5m0 4v5h-5m-4 0H1v-5" fill="none" stroke="#f0c75e" stroke-width="1.5"/><path d="m5 4 7 5-3 .5 1.7 3-1.6.8-1.7-3L5 12Z" fill="#fff1cb"/>');
const PAUSE_ICON = iconOr('hud', 'pause', svg('<rect x="4" y="3.5" width="2.6" height="9" rx="0.6" fill="#d6dbe1"/><rect x="9.4" y="3.5" width="2.6" height="9" rx="0.6" fill="#d6dbe1"/>'));
const PLAY_ICON = iconOr('hud', 'play', svg('<path d="M5 3.4v9.2l7.4-4.6z" fill="#f0c75e"/>'));
const SLOWER_ICON = iconOr('hud', 'slower', svg('<path d="M3.5 8h9" stroke="#d6dbe1" stroke-width="1.6" stroke-linecap="round"/>'));
const FASTER_ICON = iconOr('hud', 'faster', svg('<path d="M3.5 8h9M8 3.5v9" stroke="#d6dbe1" stroke-width="1.6" stroke-linecap="round"/>'));

/** How long a flash note shows (ms). */
const NOTE_MS = 2500;

const SHIFT_LABELS = { move: 'Move', attackMove: 'Attack move', attack: 'Attack', attackBuilding: 'Attack building', work: 'Work' };

/** Pending requests only. Placement checks run again on resume. Show the two most recent kinds first. */
export function pendingOrderText(orders: readonly Command[]): string {
  const counts = new Map<string, number>();
  let more = 0;
  for (let i = orders.length - 1; i >= 0; i--) {
    const order = orders[i]!;
    let label: string;
    if (order.kind === 'autoFarms') {
      label = BUILDINGS.farm.name;
    } else if (order.kind === 'setDrawbridge') {
      label = order.raised ? 'Raise bridge' : 'Lower bridge';
    } else if (order.kind === 'fortify') {
      label = LAYOUTS[order.layout].name;
    } else if (order.kind === 'build') {
      const wonder = order.variant ? getWonder(order.variant) : undefined;
      label = wonder?.name ?? BUILDINGS[order.building]?.name ?? 'Building';
    } else if ('queue' in order && order.queue) {
      label = SHIFT_LABELS[order.kind];
    } else continue;
    if (counts.size === 2 && !counts.has(label)) more++;
    else counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (!counts.size) return '';
  const labels = Array.from(counts, ([name, count]) => count > 1 ? `${name} ×${count}` : name);
  if (more) labels.push(`+${more} more`);
  return `Pending · ${labels.join(' · ')}`;
}

export interface TimeControlsDeps {
  guest?: boolean;
  togglePause(): void;
  stepSpeed(dir: 1 | -1): void;
  openMenu(): void;
}

function iconButton(icon: string, title: string, onClick?: () => void): HTMLButtonElement {
  const b = el('button', 'rw-time-btn');
  b.type = 'button';
  b.tabIndex = -1;
  b.title = title;
  b.innerHTML = icon;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export class TimeControls {
  readonly root: HTMLDivElement;
  readonly mouseLock = iconButton(LOCK_ICON, 'Keep mouse inside game (F8)\nPress Escape or F8 to release.');
  private readonly pauseBtn: HTMLButtonElement;
  private readonly pauseIcon = el('span', 'rw-time-icon');
  private readonly playIcon = el('span', 'rw-time-icon');
  private readonly slower: HTMLButtonElement;
  private readonly faster: HTMLButtonElement;
  private readonly speed: HTMLSpanElement;
  private readonly banner: HTMLDivElement;
  private readonly pending = el('small');
  private readonly fps: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private shownPaused: boolean | null = null;
  private shownSpeed = -1;

  constructor(parent: HTMLElement, private readonly deps: TimeControlsDeps) {
    this.root = el('div', 'rw-panel rw-time');
    const menu = iconButton(MENU_ICON, 'Game menu (Escape)', () => deps.openMenu());
    // Both icons stay in the page and one shows: a fresh picture on every press left the button blank while it loaded.
    this.pauseBtn = iconButton('', 'Pause (P)', () => deps.togglePause());
    this.pauseIcon.innerHTML = PAUSE_ICON;
    this.playIcon.innerHTML = PLAY_ICON;
    this.pauseBtn.append(this.pauseIcon, this.playIcon);
    this.slower = iconButton(SLOWER_ICON, 'Slower (-)', () => deps.stepSpeed(-1));
    this.faster = iconButton(FASTER_ICON, 'Faster (+)', () => deps.stepSpeed(1));
    this.speed = el('span', 'rw-time-speed', '1x');
    this.speed.title = 'Game speed';
    if (deps.guest) {
      this.pauseBtn.disabled = true;
      this.slower.title = this.faster.title = 'Only the host can change speed';
    }
    this.mouseLock.setAttribute('aria-label', 'Keep mouse inside game');
    this.mouseLock.setAttribute('aria-pressed', 'false');
    this.root.append(menu, this.mouseLock, el('span', 'rw-time-sep'), this.pauseBtn, this.slower, this.speed, this.faster);
    isolatePointer(this.root);

    this.banner = el('div', 'rw-paused', 'Paused');
    this.banner.append(this.pending);
    this.banner.hidden = true;
    this.fps = el('div', 'rw-panel rw-fps');
    this.fps.hidden = true;
    this.note = el('div', 'rw-panel rw-time-note');
    this.note.hidden = true;
    parent.append(this.root, this.banner, this.fps, this.note);
  }

  /** Construction and Shift orders have no production strip of their own. */
  showPending(orders: readonly Command[]): void {
    setText(this.pending, pendingOrderText(orders));
  }

  /** A short note under the controls for a moment ("Game saved", "Autosaved"). */
  flash(text: string, ms = NOTE_MS): void {
    setText(this.note, text);
    this.note.hidden = false;
    if (this.noteTimer !== undefined) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => {
      this.noteTimer = undefined;
      this.note.hidden = true;
    }, ms);
  }

  /** Reflect the clock (cheap when nothing changed). */
  sync(clock: SimClock): void {
    if (clock.paused !== this.shownPaused) {
      this.shownPaused = clock.paused;
      this.pauseIcon.hidden = clock.paused;
      this.playIcon.hidden = !clock.paused;
      this.pauseBtn.title = this.deps.guest ? 'Only the host can pause' : clock.paused ? 'Resume (P)' : 'Pause (P)';
      this.pauseBtn.classList.toggle('on', clock.paused);
      this.banner.hidden = !clock.paused;
    }
    if (clock.speed !== this.shownSpeed) {
      this.shownSpeed = clock.speed;
      setText(this.speed, speedLabel(clock.speed));
      this.speed.classList.toggle('fast', clock.speed > 1);
      this.speed.classList.toggle('slow', clock.speed < 1);
      this.slower.disabled = !!this.deps.guest || clock.speed <= SPEEDS[0]!;
      this.faster.disabled = !!this.deps.guest || clock.speed >= SPEEDS[SPEEDS.length - 1]!;
    }
  }

  /** The FPS readout (hidden when `show` is false). */
  setFps(show: boolean, fps: number): void {
    if (this.fps.hidden === show) this.fps.hidden = !show;
    if (show) setText(this.fps, `${Math.round(fps)} fps`);
  }
}
