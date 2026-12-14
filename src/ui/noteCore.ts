// Notification cards as data (docs/TECH.md sections 22.5, 23.4, 24.6 and 26.6, GDD 11): the card kinds,
// how repeats merge ("3 routes need caravans"), which alert kind a card belongs to (its priority and its
// mute switch), the stack order, and live countdowns ("Raiders strike in 0:45"). Last round: AI messages
// (a speaker and its colour on the card) and HUD toasts. Fix round: the idle merchant card. Icon round: the
// painted icon file each card shows on its left (docs/ICON_PROMPTS.md sheets 25 and 26). Plain data, no DOM.

import { ALERTS, type AlertKind } from '../data/alerts';
import type { World } from '../sim/World';
import { iconFile } from './iconFiles';

export type NoteKind =
  | 'route'
  | 'research'
  | 'age'
  | 'built'
  | 'cityLevel'
  | 'cityFounded'
  | 'trained'
  | 'upgrade'
  | 'refused'
  // Milestone 4: sieges, forts and capture.
  | 'attack'
  | 'captured'
  | 'lost'
  | 'destroyed'
  | 'defeated'
  | 'victory'
  | 'breach'
  | 'fortLost'
  | 'trap'
  | 'trapFound'
  | 'water'
  | 'patriots'
  | 'fortify'
  | 'walls'
  | 'castle'
  | 'signal'
  // Milestone 5: armies, generals, field works, the town bell and alerts.
  | 'army'
  | 'general'
  | 'skill'
  | 'fieldwork'
  | 'bell'
  | 'disarm'
  | 'underAttack'
  | 'idle'
  | 'lowIncome'
  // Milestone 7: objectives, relics, events, wonders and countdowns.
  | 'objective'
  | 'objectiveLost'
  | 'ruin'
  | 'cityState'
  | 'quest'
  | 'mercs'
  | 'relic'
  | 'event'
  | 'goldRush'
  | 'dam'
  | 'wonder'
  | 'countdown'
  // Last round: AI taunts and warnings (TECH 25.6), and HUD toasts that are not refusals.
  | 'aiMessage'
  | 'toast'
  // Fix round (TECH 31): an idle merchant while a rare resource lies free in the player's land.
  | 'rare';

/** Card colour: good news, plain info, a warning, a refusal, a quiet note, or an AI speaking (its own colour). */
export type NoteTone = 'good' | 'info' | 'warn' | 'bad' | 'quiet' | 'ai';

/** Seconds a card stays (it fades over the last FADE_TIME). */
export const NOTE_LIFE = 8;
export const REFUSED_LIFE = 4;
export const QUIET_LIFE = 5;
/** Attack, loss and match cards stay longer. */
export const ALERT_LIFE = 12;
/** An AI's message stays long enough to read a sentence. */
export const AI_LIFE = 10;
/** A toast that is not a refusal (information, good news). */
export const TOAST_LIFE = 5;
export const FADE_TIME = 0.6;

/** One event turned into a card. */
export interface NoteSpec {
  kind: NoteKind;
  /** Cards with the same key merge. */
  key: string;
  tone: NoteTone;
  text: string;
  /** What the event is about (route id, building id); merged cards count distinct ids. -1 for none. */
  id: number;
  /** Camera jump target, or NaN when the card is not clickable. */
  x: number;
  z: number;
  life: number;
  /** The alert kind the card belongs to (priority, mute switch); omitted: the kind's default, if any. */
  alert?: AlertKind | null;
  /** A live countdown to this sim time: the text reads before + "0:45" + after, then `done` at 0. */
  endsAt?: number;
  before?: string;
  after?: string;
  done?: string;
  /** Who speaks (an AI's name in front of its message), or omitted. */
  speaker?: string;
  /** The speaker's colour (0xRRGGBB) for the card, or omitted. */
  color?: number;
  /** The card's icon file as "category/id" (src/assets/icons), '' for none; omitted: the kind's default. */
  icon?: string;
}

/** A card on screen: the newest spec merged into it, plus counts. */
export interface Note {
  kind: NoteKind;
  key: string;
  tone: NoteTone;
  text: string;
  x: number;
  z: number;
  life: number;
  /** Seconds shown since the last merge. */
  age: number;
  /** Events merged into the card. */
  count: number;
  /** Distinct ids merged (for "3 routes need caravans"). */
  ids: number[];
  /** Text of the first event, kept for a single distinct id. */
  single: string;
  alert: AlertKind | null;
  /** Countdown end (sim time), or NaN. */
  endsAt: number;
  before: string;
  after: string;
  done: string;
  /** Who speaks ('' for none) and their colour (0xRRGGBB, or -1). */
  speaker: string;
  color: number;
  /** Icon file "category/id" shown on the left ('' for none; a missing file shows none either). */
  icon: string;
  /** Bumped on every add and merge: newer cards sort first within a priority. */
  seq: number;
}

/** Card kinds that always belong to an alert kind (GDD 11). */
const KIND_ALERT: Partial<Record<NoteKind, AlertKind>> = {
  route: 'routeMissing',
  attack: 'attack',
  underAttack: 'attack',
  lost: 'cityLost',
  objectiveLost: 'objectiveLost',
  idle: 'idle',
  // An idle merchant is an idle unit: the Idle units mute silences it too.
  rare: 'idle',
  lowIncome: 'lowIncome',
};

/**
 * The icon each card kind shows unless its spec names one (an event with a picture of its own: the unit, the
 * tech, the trap, the relic). The six alert kinds use the alerts/ folder, the rest the notes/ folder or an
 * icon of the thing itself (docs/ICON_PROMPTS.md, notes for the lead). Toasts have none.
 */
const KIND_ICON: Partial<Record<NoteKind, string>> = {
  route: 'alerts/routeMissing',
  research: 'notes/researchDone',
  built: 'notes/buildingDone',
  cityLevel: 'notes/cityLevel',
  cityFounded: 'notes/cityFounded',
  upgrade: 'commands/lineUpgrade',
  refused: 'notes/refused',
  attack: 'alerts/attack',
  captured: 'notes/cityCaptured',
  lost: 'alerts/cityLost',
  destroyed: 'notes/cityDestroyed',
  defeated: 'notes/playerDefeated',
  victory: 'victory/conquest',
  breach: 'notes/buildingRazed',
  fortLost: 'notes/buildingRazed',
  water: 'notes/waterCut',
  patriots: 'notes/patriots',
  walls: 'commands/upgradeWalls',
  castle: 'buildings/tower',
  signal: 'objectives/signalTower',
  army: 'markers/army',
  general: 'notes/generalDied',
  bell: 'commands/ringBell',
  disarm: 'commands/disarm',
  underAttack: 'alerts/attack',
  idle: 'alerts/idle',
  lowIncome: 'alerts/lowIncome',
  objectiveLost: 'alerts/objectiveLost',
  ruin: 'objectives/ruins',
  cityState: 'notes/bribed',
  quest: 'notes/quest',
  mercs: 'notes/mercenariesHired',
  event: 'notes/eventAnnounced',
  goldRush: 'notes/goldRush',
  dam: 'notes/damBroken',
  countdown: 'notes/countdown',
  aiMessage: 'notes/aiMessage',
};

/** Icon folders drawn MONO (a flat white silhouette tinted by CSS) rather than painted. */
const MONO_ICON_DIRS: readonly string[] = ['badges', 'roles', 'markers', 'states'];

/** The icon of a card: set on the spec, else its kind's default, else ''. */
export function noteIcon(spec: Pick<NoteSpec, 'kind' | 'icon'>): string {
  if (spec.icon !== undefined) return spec.icon;
  return KIND_ICON[spec.kind] ?? '';
}

/** True when an icon "category/id" is a MONO icon (CSS mask in the text colour). */
export function iconIsMono(icon: string): boolean {
  return MONO_ICON_DIRS.includes(icon.slice(0, icon.indexOf('/')));
}

/** The first icon "category/id" that has a file, else the last one (or '' for none given). */
export function pickIcon(...icons: string[]): string {
  for (const icon of icons) {
    const slash = icon.indexOf('/');
    if (slash > 0 && iconFile(icon.slice(0, slash), icon.slice(slash + 1)) !== null) return icon;
  }
  return icons.length > 0 ? icons[icons.length - 1]! : '';
}

/** A spec with its icon set (for the cards whose icon is the thing itself). */
export function withIcon(spec: NoteSpec, icon: string): NoteSpec {
  spec.icon = icon;
  return spec;
}

/** The alert kind of a card: set on the spec, else its kind's default, else null. */
export function noteAlert(spec: Pick<NoteSpec, 'kind' | 'alert'>): AlertKind | null {
  if (spec.alert !== undefined) return spec.alert;
  return KIND_ALERT[spec.kind] ?? null;
}

/** True when the card's alert kind is muted (GDD 11: each type can be muted; no card, no sound). */
export function noteMuted(spec: Pick<NoteSpec, 'kind' | 'alert'>, muted: readonly AlertKind[]): boolean {
  const a = noteAlert(spec);
  return a !== null && muted.includes(a);
}

/** Stack priority (lower is higher up): alerts by ALERTS priority, then other bad news, then the rest. */
export function notePriority(note: Pick<Note, 'alert' | 'tone'>): number {
  if (note.alert !== null) return ALERTS[note.alert].priority;
  return note.tone === 'bad' ? 6 : 7;
}

/** Stack order: priority first, then the newest. */
export function compareNotes(a: Note, b: Note): number {
  return notePriority(a) - notePriority(b) || b.seq - a.seq;
}

let seqCounter = 0;

/** Text for `n` distinct things of a kind (n >= 2), or null to keep the text and show a count badge. */
export function pluralText(kind: NoteKind, n: number): string | null {
  switch (kind) {
    case 'route':
      return `${n} routes need caravans`;
    case 'built':
      return `${n} buildings finished`;
    case 'trained':
      return `Training done at ${n} buildings`;
    case 'trapFound':
      return `${n} enemy traps found`;
    case 'underAttack':
      return `Under attack in ${n} places`;
    case 'idle':
      return `Idle squads in ${n} places`;
    case 'objectiveLost':
      return `${n} objectives lost`;
    case 'fieldwork':
      return `${n} field defenses ready`;
    case 'army':
      return `${n} armies formed`;
    default:
      return null;
  }
}

export function createNote(spec: NoteSpec): Note {
  return {
    kind: spec.kind,
    key: spec.key,
    tone: spec.tone,
    text: spec.text,
    x: spec.x,
    z: spec.z,
    life: spec.life,
    age: 0,
    count: 1,
    ids: spec.id >= 0 ? [spec.id] : [],
    single: spec.text,
    alert: noteAlert(spec),
    endsAt: spec.endsAt ?? Number.NaN,
    before: spec.before ?? '',
    after: spec.after ?? '',
    done: spec.done ?? '',
    speaker: spec.speaker ?? '',
    color: spec.color ?? -1,
    icon: noteIcon(spec),
    seq: ++seqCounter,
  };
}

/** Merge a repeat into a card: newest place, timer restarts, text counts distinct things. */
export function mergeNote(note: Note, spec: NoteSpec): void {
  note.count++;
  note.age = 0;
  note.seq = ++seqCounter;
  note.life = Math.max(note.life, spec.life);
  note.tone = spec.tone;
  note.alert = noteAlert(spec);
  note.endsAt = spec.endsAt ?? Number.NaN;
  note.before = spec.before ?? '';
  note.after = spec.after ?? '';
  note.done = spec.done ?? '';
  note.speaker = spec.speaker ?? '';
  note.color = spec.color ?? -1;
  note.icon = noteIcon(spec);
  if (!Number.isNaN(spec.x)) {
    note.x = spec.x;
    note.z = spec.z;
  }
  if (spec.id >= 0 && !note.ids.includes(spec.id)) note.ids.push(spec.id);
  const distinct = note.ids.length;
  const plural = distinct >= 2 ? pluralText(note.kind, distinct) : null;
  if (plural !== null) {
    note.text = plural;
  } else {
    // One distinct thing (or a kind without a plural): the newest text, with a count badge for repeats.
    note.single = spec.text;
    note.text = spec.text;
  }
}

/** Count badge for a card ("x3"), or '' when the text already says how many. */
export function badgeText(note: Note): string {
  if (note.count < 2) return '';
  if (note.ids.length >= 2 && pluralText(note.kind, note.ids.length) !== null) return '';
  // A countdown card merged into its start (same event) is one thing, not a repeat; an AI's newer message
  // replaces its last one.
  if (note.kind === 'event' || note.kind === 'countdown' || note.kind === 'aiMessage') return '';
  return `x${note.count}`;
}

/** "0:45", "12:00". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/** Whole seconds left of a card's countdown at sim time `now` (0 when over), or -1 without one. */
export function countdownLeft(note: Pick<Note, 'endsAt'>, now: number): number {
  if (Number.isNaN(note.endsAt)) return -1;
  return Math.max(0, Math.ceil(note.endsAt - now - 1e-6));
}

/** A countdown card's text at sim time `now`. */
export function countdownNoteText(note: Pick<Note, 'endsAt' | 'before' | 'after' | 'done' | 'text'>, now: number): string {
  const left = countdownLeft(note, now);
  if (left < 0) return note.text;
  if (left === 0) return note.done !== '' ? note.done : note.text;
  return `${note.before}${clockText(left)}${note.after}`;
}

/** Region name by id, or a fallback. */
export function regionName(world: World, id: number): string {
  for (const r of world.map.regions) if (r.id === id) return r.name;
  return 'the wilds';
}

export function spec(
  kind: NoteKind,
  key: string,
  tone: NoteTone,
  text: string,
  id: number,
  x: number,
  z: number,
  life: number,
): NoteSpec {
  return { kind, key, tone, text, id, x, z, life };
}
