// AI message cards and HUD toasts (docs/TECH.md sections 25.6 and 30): the card's speaker, colour, key,
// tone and life; which messages show; the words as shown; merging; and the toast tones.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { UiState, type ToastTone } from '../../src/input/UiState';
import type { NewEvent } from '../../src/sim/events';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import {
  AI_LIFE,
  badgeText,
  compareNotes,
  createNote,
  mergeNote,
  noteFor,
  REFUSED_LIFE,
  refusedNote,
  TOAST_LIFE,
  toastNote,
} from '../../src/ui/notify';
import { AI_MESSAGE_MAX, aiMessageText, aiNoteFor } from '../../src/ui/notifyAi';
import { flatMap } from '../sim/helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Lord Takeda', nation: 'japan', color: 0xd63a2f, isHuman: false, difficulty: 'hard' },
  { id: 2, name: 'Pharaoh Seti', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 0 },
  { id: 3, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

const world = (): World => new World(flatMap(200), { players: PLAYERS, seed: 3 });
const ev = (e: NewEvent): SimEvent => ({ ...e, seq: 1, tick: 0 }) as SimEvent;
const said = (owner: number, text: string): SimEvent => ev({ kind: 'aiMessage', owner, text });

describe('AI message cards', () => {
  it('puts the AI name and colour on its own card style', () => {
    const w = world();
    const n = aiNoteFor(w, said(1, 'Your walls will not hold.'), 0)!;
    expect(n.kind).toBe('aiMessage');
    expect(n.tone).toBe('ai');
    expect(n.speaker).toBe('Lord Takeda');
    expect(n.color).toBe(0xd63a2f);
    expect(n.text).toBe('Your walls will not hold.');
    expect(n.key).toBe('ai:1');
    expect(n.life).toBe(AI_LIFE);
    // Not a place: the AI's land may be in fog, so the card never jumps the camera.
    expect(Number.isNaN(n.x)).toBe(true);
    // noteFor routes the event to the same card.
    expect(noteFor(w, said(1, 'Your walls will not hold.'), 0)).toEqual(n);
  });

  it('shows enemies and allies alike, never the viewer itself, the neutral side or an unknown player', () => {
    const w = world();
    expect(aiNoteFor(w, said(2, 'We march with you.'), 0)!.speaker).toBe('Pharaoh Seti');
    expect(aiNoteFor(w, said(0, 'Hello'), 0)).toBeNull();
    expect(aiNoteFor(w, said(3, 'Hello'), 0)).toBeNull();
    expect(aiNoteFor(w, said(9, 'Hello'), 0)).toBeNull();
    expect(aiNoteFor(w, said(1, '   '), 0)).toBeNull();
    expect(aiNoteFor(w, ev({ kind: 'refused', owner: 1, reason: 'No' }), 0)).toBeNull();
  });

  it('cleans the words: spaces, a repeated name, and long text cut at a word', () => {
    expect(aiMessageText('  You   will\nfall. ', 'Lord Takeda')).toBe('You will fall.');
    expect(aiMessageText('Lord Takeda: You will fall.', 'Lord Takeda')).toBe('You will fall.');
    expect(aiMessageText('Lord Takedas army comes', 'Lord Takeda')).toBe('Lord Takedas army comes');
    const long = 'word '.repeat(60).trim();
    const cut = aiMessageText(long, 'X');
    expect(cut.length).toBeLessThanOrEqual(AI_MESSAGE_MAX);
    expect(cut.endsWith('word…')).toBe(true);
    // One long word is cut hard.
    const one = aiMessageText('a'.repeat(300), 'X', 20);
    expect(one).toBe(`${'a'.repeat(19)}…`);
  });

  it('a newer message of the same AI replaces the card without a count badge', () => {
    const w = world();
    const note = createNote(aiNoteFor(w, said(1, 'First.'), 0)!);
    expect(note.speaker).toBe('Lord Takeda');
    expect(note.color).toBe(0xd63a2f);
    mergeNote(note, aiNoteFor(w, said(1, 'Second.'), 0)!);
    expect(note.text).toBe('Second.');
    expect(note.count).toBe(2);
    expect(badgeText(note)).toBe('');
    expect(note.speaker).toBe('Lord Takeda');
    // Other cards carry no speaker.
    const plain = createNote(refusedNote('No'));
    expect(plain.speaker).toBe('');
    expect(plain.color).toBe(-1);
  });

  it('sorts under alerts and refusals', () => {
    const w = world();
    const ai = createNote(aiNoteFor(w, said(1, 'Hah.'), 0)!);
    const bad = createNote(refusedNote('Not enough food'));
    expect(compareNotes(bad, ai)).toBeLessThan(0);
  });
});

describe('HUD toasts', () => {
  it('refusals stay red cards; information and good news get their own tone and life', () => {
    expect(toastNote('Not enough wealth', 'bad')).toEqual(refusedNote('Not enough wealth'));
    expect(toastNote('Not enough wealth', 'bad').life).toBe(REFUSED_LIFE);
    const info = toastNote('Game saved', 'info');
    expect(info.kind).toBe('toast');
    expect(info.tone).toBe('info');
    expect(info.life).toBe(TOAST_LIFE);
    expect(toastNote('Tutorial done', 'good').tone).toBe('good');
  });

  it('UiState.toast hands its tone to every listener, a refusal by default', () => {
    const ui = new UiState();
    const got: [string, ToastTone][] = [];
    const off = ui.onToast((text, tone = 'bad') => got.push([text, tone]));
    ui.toast('No room');
    ui.toast('Saved', 'info');
    off();
    ui.toast('Ignored');
    expect(got).toEqual([
      ['No room', 'bad'],
      ['Saved', 'info'],
    ]);
  });
});
