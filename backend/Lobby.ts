import { DEFAULT_COMBAT_RULES, type CombatRules } from '../src/data/maps';
import { lobbyProblems } from '../src/menu/lobby';
import { PROTOCOL, type ClientMessage, type Listing, type Member, type Room, type ServerMessage } from '../src/multiplayer/protocol';
import { equalSecret, faction, Invalid, label, requireThat, secret, settings, uniqueName, verifier } from './validation';

export const REJOIN_MS = 60_000;
// Allow background browsers to throttle their five-second heartbeat to once a minute.
const SILENT_MS = 120_000;
export const MAX_MESSAGE = 32_768;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const customCombat = (rules: CombatRules) => Boolean(rules.peaceMinutes) || rules.raiders === false;
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => alphabet[n % alphabet.length]).join('');

export function validVersion(url: URL): boolean {
  return url.pathname === '/multiplayer' && url.searchParams.get('v') === String(PROTOCOL);
}

// Private membership data stays separate from the public Room/Listing objects sent to browsers.
interface Claim {
  socket: string;
  token: string;
  expires?: number;
}
export interface StoredRoom {
  room: Room;
  claims: Record<number, Claim>;
  lock?: { salt: string; hash: string };
  invite: string;
  escrow?: string;
}
interface Connection {
  ip: string;
  lastSeen?: number;
  send: (message: ServerMessage) => void;
  close: () => void;
}
export interface LobbyOptions {
  rooms?: Iterable<[string, StoredRoom]>;
  save?: (id: string, room?: StoredRoom) => void;
  ice?: () => Promise<RTCIceServer[]>;
}

/** A small global directory shared by Vite and the Worker. Gameplay goes over WebRTC. */
export class Lobby {
  private readonly rooms: Map<string, StoredRoom>;
  private readonly peers = new Map<string, Connection>();
  private readonly joining = new Set<string>();
  private readonly limits = new Map<string, { count: number; until: number }>();

  constructor(private readonly options: LobbyOptions = {}) {
    this.rooms = new Map(options.rooms);
    // Rooms saved by the previous Worker predate the two optional match rules.
    for (const { room } of this.rooms.values()) room.state = { ...DEFAULT_COMBAT_RULES, ...room.state };
  }

  connect(id: string, peer: Connection, restoring = false): void {
    peer.lastSeen ??= Date.now();
    this.peers.set(id, peer);
    if (!restoring) this.sendList();
  }

  private membership(id: string): { entry: StoredRoom; member: Member } | undefined {
    for (const entry of this.rooms.values()) {
      const member = entry.room.members.find(m => entry.claims[m.seat].socket === id);
      if (member) return { entry, member };
    }
    return undefined;
  }

  private send(id: string, message: ServerMessage): void {
    this.peers.get(id)?.send(message);
  }

  private sendList(only?: string): void {
    const rooms: Listing[] = [];
    for (const { room } of this.rooms.values()) {
      const { code, title, access, humans, capacity, map } = room;
      if (access === 'invite' || room.started || !room.members.some(m => m.seat === room.host && m.connected)) continue;
      const listing: Listing = { code, title, access, humans, capacity, map };
      if (room.state.peaceMinutes) listing.peaceMinutes = room.state.peaceMinutes;
      if (room.state.raiders === false) listing.raiders = false;
      rooms.push(listing);
    }
    const msg: ServerMessage = { type: 'list', rooms, online: this.peers.size, supportsCombatRules: true };
    if (only) this.send(only, msg);
    else for (const id of this.peers.keys()) if (!this.membership(id)) this.send(id, msg);
  }

  private broadcast(entry: StoredRoom, msg: ServerMessage): void {
    for (const m of entry.room.members) this.send(entry.claims[m.seat].socket, msg);
  }

  private update(entry: StoredRoom, resetReady = false): void {
    const { room } = entry;
    room.map = room.state.map;
    room.humans = room.members.length;
    for (const m of room.members) {
      if (resetReady && !room.started) m.ready = m.seat === room.host;
      room.state.players[m.seat].name = m.name;
    }
    this.options.save?.(room.code, entry);
    this.broadcast(entry, { type: 'room', room });
    if (!room.started) this.sendList();
  }

  private limit(key: string, count: number, duration: number): void {
    const now = Date.now();
    let window = this.limits.get(key);
    if (!window || now >= window.until) {
      window = { count: 0, until: now + duration };
      this.limits.set(key, window);
    }
    requireThat(++window.count <= count, 'Too many requests. Please wait before trying again.');
  }

  async receive(id: string, raw: string): Promise<void> {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.lastSeen = Date.now();
    try {
      this.limit(id, 160, 5000);
      requireThat(typeof raw === 'string' && raw.length <= MAX_MESSAGE);
      const msg: ClientMessage = JSON.parse(raw);
      requireThat(msg && typeof msg.type === 'string');
      if (msg.type === 'ping') {
        requireThat(Number.isFinite(msg.time));
        return this.send(id, { type: 'pong', time: msg.time });
      }
      if (msg.type === 'list') return this.sendList(id);
      const current = this.membership(id);
      if (msg.type === 'leave') {
        if (current) this.remove(current.entry, current.member);
        return;
      }
      if (msg.type === 'create' || msg.type === 'join' || msg.type === 'resume') {
        requireThat(!current && !this.joining.has(id), 'Already in a lobby.');
        this.limit('auth:' + peer.ip, 24, 60_000);
        this.joining.add(id);
        try {
          await this.admit(id, msg);
        } finally {
          this.joining.delete(id);
        }
        return;
      }
      requireThat(current, 'Join a lobby first.');
      if (msg.type === 'access' || msg.type === 'rotate') {
        const { entry, member } = current;
        const { room, invite } = entry;
        requireThat(!room.started && member.seat === room.host);
        this.limit('access:' + id, 10, 10_000);
        if (msg.type === 'access') {
          requireThat(['open', 'password', 'invite'].includes(msg.access));
          const salt = secret();
          const lock = msg.access === 'password' ? { salt, hash: await verifier(msg.password, salt) } : undefined;
          requireThat(!room.started && this.membership(id)?.entry === entry && invite === entry.invite);
          room.access = msg.access;
          entry.lock = lock;
        }
        entry.invite = secret();
        this.update(entry);
        return this.send(id, { type: 'invite', invite: entry.invite });
      }
      this.handle(current.entry, current.member, msg);
    } catch (error) {
      this.send(id, { type: 'error', message: error instanceof Invalid ? error.message : 'Invalid lobby request.' });
    }
  }

  private async admit(id: string, msg: Extract<ClientMessage, { type: 'create' | 'join' | 'resume' }>): Promise<void> {
    let entry: StoredRoom;
    let ticket: string | undefined;
    if (msg.type === 'create') {
      const { access, capacity } = msg;
      requireThat(['open', 'password', 'invite'].includes(access));
      const state = settings(msg.state, capacity);
      const title = label(msg.title || label(msg.name) + "'s match", 48);
      const room: Room = { code: code(), host: 0, humans: 0, title, access, capacity, state, map: state.map, members: [], started: false };
      entry = { room, claims: {}, invite: secret() };
      if (access === 'password') {
        const salt = secret();
        entry.lock = { salt, hash: await verifier(msg.password, salt) };
      }
    } else {
      const found = this.rooms.get(label(msg.code, 6).toUpperCase());
      requireThat(found, 'Room not found.');
      entry = found;
      ticket = entry.invite;
      if (msg.type === 'join' && entry.room.access !== 'open' && !equalSecret(entry.invite, msg.invite)) {
        requireThat(entry.lock, 'A private invite link is required.');
        const valid = equalSecret(entry.lock.hash, await verifier(msg.password, entry.lock.salt));
        requireThat(valid, 'Incorrect match password.');
      }
      if (msg.type === 'resume') requireThat(this.findSeat(entry, msg.token), 'Seat reservation expired.');
      else this.openSeat(entry);
    }
    if (msg.type !== 'resume') label(msg.name);
    // Even if a TURN credential request is in flight, other seats can join, leave or launch.
    // Recheck room identity and capacity atomically after the final await.
    const ice = await this.options.ice?.() ?? [{ urls: 'stun:stun.cloudflare.com:3478' }];
    if (!this.peers.has(id)) return;
    const { room, claims } = entry;
    // Old v1 clients silently ignore custom combat rules. Check after the last await
    // and before taking a seat, including on reconnect or a future host transfer.
    const supportsCombatRules = msg.type === 'create'
      ? msg.state.peaceMinutes !== undefined || msg.state.raiders !== undefined
      : msg.supportsCombatRules === true;
    requireThat(supportsCombatRules || !customCombat(room.state), 'Update your game to join this room with custom peace or raider settings.');
    if (msg.type === 'create') {
      requireThat(this.rooms.size < 100, 'The lobby is busy. Please try again later.');
      while (this.rooms.has(room.code)) room.code = code();
      this.rooms.set(room.code, entry);
    } else requireThat(this.rooms.get(room.code) === entry, 'The host closed this room.');
    if (msg.type === 'join') requireThat(ticket === entry.invite, 'The host changed access. Please join again.');
    let member: Member;
    if (msg.type === 'resume') {
      const old = this.findSeat(entry, msg.token);
      requireThat(old, 'Seat reservation expired.');
      member = old;
      const previous = claims[member.seat].socket;
      if (previous !== id && this.peers.has(previous)) {
        this.send(previous, { type: 'closed', message: 'Seat restored in another tab.' });
        this.peers.get(previous)?.close();
      }
      if (msg.fresh && room.started && room.host === member.seat && !this.promote(entry)) {
        this.close(entry, 'No other player can take over the match.');
        throw new Invalid('No other player can take over the match.');
      }
    } else {
      const seat = this.openSeat(entry);
      const taken = room.members.map(m => m.name).concat(room.state.players.slice(room.capacity).map(p => p.name));
      member = { seat, name: uniqueName(msg.name, taken), connected: true, ready: room.host === seat };
      room.members.push(member);
      room.members.sort((a, b) => a.seat - b.seat);
    }
    member.supportsCombatRules = supportsCombatRules;
    member.connected = true;
    const token = msg.type === 'resume' ? msg.token : secret();
    claims[member.seat] = { socket: id, token };
    this.send(id, { type: 'joined', seat: member.seat, token, invite: room.host === member.seat ? entry.invite : undefined, ice });
    this.update(entry, msg.type !== 'resume');
  }

  private findSeat(entry: StoredRoom, token: string): Member | undefined {
    return entry.room.members.find(m => {
      const c = entry.claims[m.seat];
      return equalSecret(c.token, token) && (c.expires === undefined || c.expires > Date.now());
    });
  }

  private openSeat({ room, claims }: StoredRoom): number {
    requireThat(!room.started, 'The match has already started.');
    let seat = 0;
    while (claims[seat]) seat++;
    requireThat(seat < room.capacity, 'The room is full.');
    return seat;
  }

  private handle(entry: StoredRoom, member: Member, msg: ClientMessage): void {
    const { room, claims } = entry;
    const { seat } = member;
    const host = seat === room.host;
    switch (msg.type) {
      case 'signal': {
        requireThat(Number.isInteger(msg.to) && msg.to !== seat && (host || msg.to === room.host));
        const target = claims[msg.to];
        if (target) this.send(target.socket, { type: 'signal', from: seat, data: msg.data });
        return;
      }
      case 'chat':
        this.limit('chat:' + claims[seat].socket, 8, 5000);
        this.broadcast(entry, { type: 'chat', name: member.name, text: label(msg.text, 240) });
        return;
      case 'escrow':
        requireThat(host && typeof msg.key === 'string' && msg.key.length > 0 && msg.key.length <= 256);
        entry.escrow = msg.key;
        this.options.save?.(room.code, entry);
        return;
      case 'ready':
        requireThat(!room.started && !host && typeof msg.ready === 'boolean');
        member.ready = msg.ready;
        return this.update(entry);
      case 'settings': {
        requireThat(!room.started);
        if (host) {
          requireThat(room.members.every(m => m.seat < msg.capacity), 'That seat is occupied.');
          const state = settings(msg.state, msg.capacity);
          requireThat(!customCombat(state) || room.members.every(m => m.supportsCombatRules),
            'All players must update their game to change peace time or raiders.');
          room.state = state;
          room.capacity = msg.capacity;
        } else {
          const p = faction(msg.state?.players?.[seat]);
          requireThat(!room.state.players.some((q, i) => i !== seat && q.color === p.color), 'Colour already in use.');
          Object.assign(room.state.players[seat], p);
        }
        return this.update(entry, true);
      }
      case 'start': {
        requireThat(host && !room.started);
        requireThat(room.humans === room.capacity && room.members.every(m => m.connected && m.ready), 'Wait for all players to be ready.');
        const problem = lobbyProblems(room.state)[0];
        requireThat(!problem, problem);
        room.started = true;
        this.update(entry);
        return this.sendList();
      }
      default: throw new Invalid('Unknown lobby request.');
    }
  }

  /** Only the elected successor receives the old key. A new key is supplied by that host. */
  private promote(entry: StoredRoom): boolean {
    const { room } = entry;
    const next = room.members.find(m => m.seat !== room.host && m.connected);
    if (!next) return false;
    room.host = next.seat;
    if (entry.escrow) this.send(entry.claims[next.seat].socket, { type: 'escrow', key: entry.escrow });
    return true;
  }

  private close(entry: StoredRoom, message: string): void {
    this.rooms.delete(entry.room.code);
    this.options.save?.(entry.room.code);
    this.broadcast(entry, { type: 'closed', message });
    this.sendList();
  }

  private remove(entry: StoredRoom, member: Member): void {
    const { room } = entry;
    room.members = room.members.filter(m => m !== member);
    delete entry.claims[member.seat];
    if (room.host === member.seat && (!room.started || !this.promote(entry))) {
      return this.close(entry, 'The host left the room.');
    }
    if (!room.started) room.state.players[member.seat].name = `Player ${member.seat + 1}`;
    this.update(entry, true);
  }

  disconnect(id: string): void {
    this.peers.delete(id);
    const current = this.membership(id);
    if (current && current.member.connected) {
      const { entry, member } = current;
      member.connected = false;
      entry.claims[member.seat].expires = Date.now() + REJOIN_MS;
      this.update(entry);
    }
    this.sendList();
  }

  /** Restore a hibernated directory, or expire disconnected reservations. Returns next wakeup. */
  sweep(): number | undefined {
    let next: number | undefined;
    const now = Date.now();
    for (const [key, limit] of this.limits) if (now >= limit.until) this.limits.delete(key);
    for (const [id, peer] of this.peers) {
      const deadline = peer.lastSeen! + SILENT_MS;
      if (now >= deadline) {
        this.disconnect(id);
        peer.close();
      } else if (next === undefined || deadline < next) next = deadline;
    }
    for (const entry of this.rooms.values()) {
      for (const member of entry.room.members) {
        if (!this.rooms.has(entry.room.code)) break;
        const claim = entry.claims[member.seat];
        if (member.connected && !this.peers.has(claim.socket)) this.disconnect(claim.socket);
        if (claim.expires === undefined) continue;
        if (now >= claim.expires) this.remove(entry, member);
        else if (next === undefined || claim.expires < next) next = claim.expires;
      }
    }
    return next;
  }
}
