// Corner notifications (docs/TECH.md sections 22.5, 24.6 and 26.6, GDD 11): a stack of cards at the top
// right, under the top bar, for the human player's events. Cards sort by alert priority (attack, city lost,
// objective lost, route missing, idle units, low income, then the rest, newest first), same-type alerts
// stack ("3 routes need caravans"), muted alert kinds (settings.mutedAlerts) show no card, countdown cards
// tick live ("Raiders strike near Red Ford in 0:45"), cards fade after a while (hovering keeps them), and a
// card with a place jumps the camera there when clicked. The small bell button opens the alert mutes.
// Last round: an AI's message is a card of its own style in the AI's colour with its name in front.
// Icon round: a card with an icon file (noteIcon) shows it on its left in place of the tone dot.

import type { AlertKind } from '../data/alerts';
import { settings } from '../settings/settings';
import type { World } from '../sim/World';
import type { SimEvent } from '../sim/types';
import { AlertSettings } from './AlertSettings';
import { cssColor, el, isolatePointer, setText } from './dom';
import { iconOr, monoOr } from './iconFiles';
import {
  badgeText,
  compareNotes,
  countdownLeft,
  countdownNoteText,
  createNote,
  FADE_TIME,
  iconIsMono,
  mergeNote,
  noteFor,
  noteMuted,
  type Note,
  type NoteSpec,
  type NoteTone,
} from './notify';

/** A card's icon "category/id" as markup: painted or MONO, or '' when there is none or no file. */
export function noteIconHtml(icon: string): string {
  const slash = icon.indexOf('/');
  if (slash <= 0) return '';
  const category = icon.slice(0, slash);
  const id = icon.slice(slash + 1);
  return iconIsMono(icon) ? monoOr(category, id, '') : iconOr(category, id, '');
}

/** Most cards at once; the least important (then oldest) goes when a new one needs room. */
export const MAX_CARDS = 6;

export interface NotificationDeps {
  world: World;
  player: number;
  /** Jump the camera to a map point. */
  jump: (x: number, z: number) => void;
  /** Called with the place of every alert card shown (Backspace jumps to the last one). */
  onAlert?: (x: number, z: number) => void;
  /** Alert kinds muted now; settings.mutedAlerts by default. */
  muted?: () => readonly AlertKind[];
}

interface Card {
  note: Note;
  root: HTMLDivElement;
  /** The words (for a speaker's card, the part after the name). */
  text: HTMLSpanElement;
  /** The speaker's name in front of the words, or null for cards without one. */
  who: HTMLSpanElement | null;
  /** Speaker colour shown (0xRRGGBB), or -1. */
  color: number;
  badge: HTMLSpanElement;
  /** The icon slot (hidden without an icon) and the icon it shows ('' for none). */
  icon: HTMLSpanElement;
  iconKey: string;
  hover: boolean;
  fading: boolean;
  tone: NoteTone;
  /** Countdown seconds shown, or -1. */
  shownLeft: number;
}

export class Notifications {
  readonly root: HTMLDivElement;
  private readonly deps: NotificationDeps;
  private readonly list: HTMLDivElement;
  private readonly cards: Card[] = [];
  private readonly alertSettings: AlertSettings;
  private eventSeq: number;
  private readonly onEvent = (e: SimEvent): void => {
    if (e.kind === 'eventEnded' && e.eventKind === 'raiders') {
      const i = this.cards.findIndex((c) => c.note.key === `event:${e.event}`);
      if (i >= 0) this.removeAt(i);
      return;
    }
    const spec = noteFor(this.deps.world, e, this.deps.player);
    if (spec) this.add(spec);
  };

  constructor(parent: HTMLElement, deps: NotificationDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-notes');
    this.alertSettings = new AlertSettings(this.root);
    this.list = el('div', 'rw-notes-list');
    this.root.append(this.list);
    isolatePointer(this.list);
    parent.append(this.root);
    this.eventSeq = deps.world.events.lastSeq;
  }

  /** Number of cards shown. */
  get count(): number {
    return this.cards.length;
  }

  /** Read new sim events, tick countdowns and age the cards (call every frame; cheap when nothing happened). */
  update(dt: number): void {
    const world = this.deps.world;
    const events = world.events;
    if (events.lastSeq !== this.eventSeq) this.eventSeq = events.forEachSince(this.eventSeq, this.onEvent);
    const now = world.time;
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const card = this.cards[i]!;
      const n = card.note;
      const left = countdownLeft(n, now);
      if (left >= 0 && left !== card.shownLeft) {
        card.shownLeft = left;
        n.text = countdownNoteText(n, now);
        setText(card.text, n.text);
      }
      // A running countdown keeps its card.
      if (!card.hover && left <= 0) n.age += dt;
      const rest = n.life - n.age;
      if (rest <= 0) {
        this.removeAt(i);
        continue;
      }
      const fading = rest < FADE_TIME;
      if (fading !== card.fading) {
        card.fading = fading;
        card.root.classList.toggle('fading', fading);
      }
    }
  }

  /** Show a note, merging into a live card with the same key. Muted alert kinds show nothing. */
  add(spec: NoteSpec): void {
    const muted = this.deps.muted ? this.deps.muted() : settings.mutedAlerts;
    if (noteMuted(spec, muted)) return;
    for (const card of this.cards) {
      if (card.note.key !== spec.key) continue;
      mergeNote(card.note, spec);
      this.patch(card);
      this.alerted(card.note);
      this.order();
      return;
    }
    const note = createNote(spec);
    if (this.cards.length >= MAX_CARDS && !this.makeRoom(note)) return;
    const root = el('div', `rw-note rw-note-${note.tone}`);
    const dot = el('span', 'rw-note-dot');
    const icon = el('span', 'rw-note-icon');
    icon.hidden = true;
    const body = el('span', 'rw-note-text');
    const badge = el('span', 'rw-note-badge');
    // A speaker's card (an AI's message) reads "Name: words" in one wrapping line.
    let who: HTMLSpanElement | null = null;
    let text = body;
    if (note.speaker !== '') {
      who = el('span', 'rw-note-who');
      text = el('span', 'rw-note-words');
      body.append(who, text);
    }
    root.append(dot, icon, body, badge);
    const card: Card = {
      note,
      root,
      text,
      who,
      color: -1,
      badge,
      icon,
      iconKey: '',
      hover: false,
      fading: false,
      tone: note.tone,
      shownLeft: -1,
    };
    root.addEventListener('mouseenter', () => {
      card.hover = true;
      if (card.fading) {
        card.fading = false;
        card.root.classList.remove('fading');
        card.note.age = Math.min(card.note.age, card.note.life - FADE_TIME - 1);
      }
    });
    root.addEventListener('mouseleave', () => {
      card.hover = false;
    });
    root.addEventListener('click', () => this.click(card));
    this.patch(card);
    this.cards.push(card);
    this.alerted(note);
    this.order();
  }

  /** Drop the least important, oldest card for `incoming`; false when `incoming` is the least important. */
  private makeRoom(incoming: Note): boolean {
    let worst = -1;
    for (let i = 0; i < this.cards.length; i++) {
      if (worst < 0 || compareNotes(this.cards[i]!.note, this.cards[worst]!.note) > 0) worst = i;
    }
    if (worst < 0 || compareNotes(incoming, this.cards[worst]!.note) > 0) return false;
    this.removeAt(worst);
    return true;
  }

  /** Remember where an alert card points (Backspace). */
  private alerted(note: Note): void {
    if (note.alert !== null && !Number.isNaN(note.x)) this.deps.onAlert?.(note.x, note.z);
  }

  /** Sort the cards by priority (then newest) and put the DOM in that order when it changed. */
  private order(): void {
    this.cards.sort((a, b) => compareNotes(a.note, b.note));
    const kids = this.list.children;
    let same = kids.length === this.cards.length;
    for (let i = 0; same && i < this.cards.length; i++) if (kids[i] !== this.cards[i]!.root) same = false;
    if (!same) this.list.replaceChildren(...this.cards.map((c) => c.root));
  }

  private patch(card: Card): void {
    const n = card.note;
    card.shownLeft = -1;
    if (countdownLeft(n, this.deps.world.time) >= 0) n.text = countdownNoteText(n, this.deps.world.time);
    setText(card.text, n.text);
    if (card.who) setText(card.who, `${n.speaker}:`);
    if (n.color !== card.color) {
      card.color = n.color;
      if (n.color >= 0) card.root.style.setProperty('--rw-note-color', cssColor(n.color));
      else card.root.style.removeProperty('--rw-note-color');
    }
    if (n.icon !== card.iconKey) {
      card.iconKey = n.icon;
      const html = noteIconHtml(n.icon);
      card.icon.innerHTML = html;
      card.icon.hidden = html === '';
      card.root.classList.toggle('rw-note-iconed', html !== '');
    }
    const badge = badgeText(n);
    setText(card.badge, badge);
    card.badge.hidden = badge === '';
    if (n.tone !== card.tone) {
      card.root.classList.remove(`rw-note-${card.tone}`);
      card.root.classList.add(`rw-note-${n.tone}`);
      card.tone = n.tone;
    }
    const clickable = !Number.isNaN(n.x);
    card.root.classList.toggle('rw-note-link', clickable);
    card.root.classList.toggle('rw-note-alert', n.alert !== null);
    card.root.title = clickable ? 'Click to jump there' : 'Click to dismiss';
    card.fading = false;
    card.root.classList.remove('fading');
    // Restart the pop-in animation on a merge.
    card.root.classList.remove('pop');
    void card.root.offsetWidth;
    card.root.classList.add('pop');
  }

  private click(card: Card): void {
    const n = card.note;
    if (!Number.isNaN(n.x)) this.deps.jump(n.x, n.z);
    const i = this.cards.indexOf(card);
    if (i >= 0) this.removeAt(i);
  }

  private removeAt(i: number): void {
    const card = this.cards[i]!;
    this.cards.splice(i, 1);
    card.root.remove();
  }

  /** Close the alert mutes popover (Escape order is the HUD's). */
  closeSettings(): boolean {
    return this.alertSettings.close();
  }
}
