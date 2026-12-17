import type { LobbyState } from '../menu/lobby';

export const PROTOCOL = 1;
export type Access = 'open' | 'password' | 'invite';
export interface Listing {
  code: string;
  title: string;
  access: Access;
  humans: number;
  capacity: number;
  map: LobbyState['map'];
}
export interface Member {
  seat: number;
  name: string;
  ready: boolean;
  connected: boolean;
}
export interface Room extends Listing {
  host: number;
  members: Member[];
  state: LobbyState;
  started: boolean;
}
export type ClientMessage =
  | { type: 'list' }
  | { type: 'create'; title: string; name: string; access: Access; password?: string; capacity: number; state: LobbyState }
  | { type: 'join'; code: string; name: string; password?: string; invite?: string }
  | { type: 'resume'; code: string; token: string; fresh?: boolean }
  | { type: 'settings'; state: LobbyState; capacity: number }
  | { type: 'access'; access: Access; password?: string }
  | { type: 'rotate' }
  | { type: 'ready'; ready: boolean }
  | { type: 'chat'; text: string }
  | { type: 'start' }
  | { type: 'leave' }
  | { type: 'signal'; to: number; data: unknown }
  | { type: 'escrow'; key: string }
  | { type: 'ping'; time: number };
export type ServerMessage =
  | { type: 'list'; rooms: Listing[]; online: number }
  | { type: 'joined'; seat: number; token: string; invite?: string; ice: RTCIceServer[] }
  | { type: 'room'; room: Room }
  | { type: 'invite'; invite: string }
  | { type: 'chat'; name: string; text: string }
  | { type: 'signal'; from: number; data: unknown }
  | { type: 'escrow'; key: string }
  | { type: 'pong'; time: number }
  | { type: 'error' | 'closed'; message: string };
