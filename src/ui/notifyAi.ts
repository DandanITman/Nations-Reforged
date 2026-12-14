// AI message cards (docs/TECH.md sections 25.6 and 30, GDD 14): an AI's taunt or warning becomes a corner
// card in its colour with its name in front ("Lord Takeda: Your walls will not hold."). A newer message of
// the same AI replaces its card. The audio module plays the chime. Plain data, no DOM.

import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { AI_LIFE, spec, type NoteSpec } from './noteCore';

/** Longest message shown (characters); longer text is cut at a word with an ellipsis. */
export const AI_MESSAGE_MAX = 140;

/**
 * The card for an `aiMessage` event, or null: another player's message only (never the neutral side, an
 * unknown player or an empty text). Every AI message is public: the human sees enemies' and allies' alike.
 */
export function aiNoteFor(world: World, e: SimEvent, viewer: number): NoteSpec | null {
  if (e.kind !== 'aiMessage' || e.owner === viewer) return null;
  const players = world.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (p.id !== e.owner) continue;
    if (p.neutral === true) return null;
    const text = aiMessageText(e.text, p.name);
    if (text === '') return null;
    const card = spec('aiMessage', `ai:${p.id}`, 'ai', text, -1, Number.NaN, Number.NaN, AI_LIFE);
    card.speaker = p.name;
    card.color = p.color;
    return card;
  }
  return null;
}

/**
 * The words of a message as the card shows them: spaces collapsed, the speaker's name dropped when the text
 * starts with it (the card puts the name in front itself), and cut to `max` characters at a word.
 */
export function aiMessageText(raw: string, speaker: string, max = AI_MESSAGE_MAX): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  if (speaker !== '' && t.startsWith(`${speaker}:`)) t = t.slice(speaker.length + 1).trimStart();
  if (t.length <= max) return t;
  const cut = t.lastIndexOf(' ', max - 1);
  return `${t.slice(0, cut > max * 0.6 ? cut : max - 1).trimEnd()}…`;
}
