import { MAX_PLAYERS } from '../data/maps';
import type { GameOptions } from '../game/Game';
import { aiName, buildOptions, cloneLobby, defaultLobby, freeColor, NATION_ORDER, setAiCount, sidesOf, type LobbyState } from '../menu/lobby';
import type { Room } from './protocol';

/** Room codes are public identifiers. Only the optional fragment token grants invitation access. */
export function parseInvitation(input: string): { code: string; invite?: string } | null {
  const match = /^(?:(?:https?:\/\/[^#\s]+)?#join=)?([a-z0-9]{6})(?:\.([0-9a-f]{32}))?$/i.exec(input.trim());
  if (!match) return null;
  const code = match[1].toUpperCase();
  return match[2] ? { code, invite: match[2].toLowerCase() } : { code };
}

export function onlineState(name: string, capacity: number): LobbyState {
  const state = defaultLobby();
  setAiCount(state, capacity - 1);
  state.players.forEach((p, seat) => { p.name = seat ? `Player ${seat + 1}` : name; });
  return state;
}

/** Human seats always precede bots. Resizing keeps the AI configuration and occupied seats. */
export function resizeSeats(room: Room, capacity: number): LobbyState {
  const state = cloneLobby(room.state);
  if (!Number.isInteger(capacity) || capacity < 2 || capacity + state.players.length - room.capacity > MAX_PLAYERS ||
      room.members.some(m => m.seat >= capacity)) throw new Error('Those seats are already in use.');
  if (capacity < room.capacity) state.players.splice(capacity, room.capacity - capacity);
  for (let seat = room.capacity; seat < capacity; seat++) {
    const nation = NATION_ORDER.find(n => !state.players.some(p => p.nation === n))!;
    state.players.splice(seat, 0, {
      name: `Player ${seat + 1}`, nation, team: 0, difficulty: 'normal', color: freeColor(state),
    });
  }
  return state;
}

/** Independent of the local viewer. The server's seat assignments determine names and control. */
export function onlineOptions(room: Room): GameOptions {
  const state = cloneLobby(room.state);
  for (const member of room.members) state.players[member.seat].name = member.name;
  for (let i = room.capacity; i < state.players.length; i++) {
    const p = state.players[i];
    if (state.players.some((other, j) => i !== j && p.name === other.name)) p.name = aiName(state, p.nation, i);
  }
  const options = buildOptions(state);
  for (const p of options.players!) {
    p.isHuman = p.id < room.capacity;
    if (p.isHuman) delete p.difficulty;
  }
  return options;
}

export function waitingFor(room: Room): string {
  if (room.started) return 'Connecting players…';
  if (room.members.length < room.capacity) return 'Waiting for players to join.';
  if (room.members.some(m => !m.connected)) return 'Waiting for players to reconnect.';
  if (sidesOf(room.state.players) < 2) return 'Choose opposing teams or add an AI opponent.';
  if (room.members.some(m => m.seat !== room.host && !m.ready)) return 'Waiting for players to ready up.';
  return '';
}
