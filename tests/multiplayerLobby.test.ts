import { afterEach, describe, expect, it, vi } from 'vitest';
import { Lobby, REJOIN_MS, validVersion, type StoredRoom } from '../backend/Lobby';
import worker, { iceServers } from '../backend/worker';
import { onlineOptions, onlineState } from '../src/multiplayer/onlineLobby';
import type { Access, ClientMessage, ServerMessage } from '../src/multiplayer/protocol';

function client(server: Lobby, id: string, restoring = false) {
  const inbox: ServerMessage[] = [];
  const close = vi.fn();
  server.connect(id, { ip: id, send: msg => inbox.push(structuredClone(msg)), close }, restoring);
  const last = <T extends ServerMessage['type']>(type: T) =>
    [...inbox].reverse().find(msg => msg.type === type) as Extract<ServerMessage, { type: T }>;
  return {
    inbox, close, last, id, room: () => last('room').room,
    send: (msg: ClientMessage) => server.receive(id, JSON.stringify(msg)),
  };
}

async function create(server: Lobby, access: Access = 'open', capacity = 2) {
  const host = client(server, 'host');
  const state = onlineState('Host', capacity);
  await host.send({ type: 'create', name: 'Host', title: 'Battle', access, capacity, state, password: 'castle' });
  return { host, code: host.room().code, invite: host.last('joined').invite! };
}

async function start(server: Lobby) {
  const { host, code } = await create(server);
  const guest = client(server, 'guest');
  await guest.send({ type: 'join', name: 'Guest', code });
  await guest.send({ type: 'ready', ready: true });
  await host.send({ type: 'escrow', key: 'secret-key' });
  await host.send({ type: 'start' });
  expect(guest.room().started).toBe(true);
  return { host, code, guest };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lobby admission', () => {
  it('requires a password OR an invite and keeps secrets off the room and directory', async () => {
    const store = new Map<string, StoredRoom>();
    const lobby = new Lobby({ save: (id, entry) => { if (entry) store.set(id, structuredClone(entry)); } });
    const { host, code, invite } = await create(lobby, 'password', 3);
    const a = client(lobby, 'a');
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(invite).toMatch(/^[a-f0-9]{32}$/);
    expect(a.last('list').rooms).toEqual([{ code, title: 'Battle', access: 'password', humans: 1, capacity: 3, map: 'nileValley' }]);
    for (const credentials of [{}, { password: 'wrong' }, { invite: 'wrong' }, { password: invite }]) {
      await a.send({ type: 'join', code, name: 'Guest', ...credentials });
      expect(a.inbox.at(-1)?.type).toBe('error');
      expect(host.room().members).toHaveLength(1);
    }
    await a.send({ type: 'join', code, name: 'Player', password: 'castle' });
    const b = client(lobby, 'b');
    await b.send({ type: 'join', code, name: 'Player', invite });
    expect(host.room().members.map(m => m.name)).toEqual(['Host', 'Player', 'Player 2']);
    for (const privateValue of ['castle', invite, host.last('joined').token, store.get(code)!.lock!.hash]) {
      expect(JSON.stringify([a.inbox, b.inbox])).not.toContain(privateValue);
    }
    expect(JSON.stringify(store.get(code))).not.toContain('castle');
  });

  it('keeps invite-only games hidden and rejects code-only joins and unrelated tokens', async () => {
    const lobby = new Lobby();
    const { host, code, invite } = await create(lobby, 'invite');
    const a = client(lobby, 'a');
    expect(a.last('list').rooms).toEqual([]);
    await a.send({ type: 'join', code, name: 'A' });
    expect(a.inbox.at(-1)?.type).toBe('error');
    await a.send({ type: 'resume', code, token: invite });
    expect(a.inbox.at(-1)?.type).toBe('error');
    await a.send({ type: 'join', code, name: 'A', invite });
    expect(a.last('joined').seat).toBe(1);
    await host.send({ type: 'leave' });
    expect(a.inbox.some(msg => msg.type === 'closed')).toBe(true);
    await a.send({ type: 'join', code, name: 'A', invite });
    expect(a.inbox.at(-1)?.type).toBe('error');
  });

  it('lets only the host lock, unlock or replace a link and invalidates all old invitations', async () => {
    const lobby = new Lobby();
    const { host, code, invite } = await create(lobby, 'open', 3);
    const a = client(lobby, 'a');
    const b = client(lobby, 'b');
    await a.send({ type: 'join', code, name: 'A' });
    await host.send({ type: 'access', access: 'password', password: 'fresh' });
    const second = host.last('invite').invite;
    expect(second).not.toBe(invite);
    expect(a.last('invite')).toBeUndefined();
    expect(a.room().access).toBe('password');
    await a.send({ type: 'access', access: 'open' });
    expect(a.inbox.at(-1)?.type).toBe('error');
    await host.send({ type: 'rotate' });
    const third = host.last('invite').invite;
    expect(third).not.toBe(second);
    for (const token of [undefined, invite, second]) {
      await b.send({ type: 'join', name: 'B', code, invite: token });
      expect(b.inbox.at(-1)?.type).toBe('error');
    }
    await b.send({ type: 'join', name: 'B', code, invite: third });
    expect(host.room().humans).toBe(3);
    await host.send({ type: 'access', access: 'open' });
    expect(b.room().access).toBe('open');
  });

  it('rechecks permissions if a host locks a room while a join is still pending', async () => {
    const lobby = new Lobby({ ice: async () => [] });
    const { host, code } = await create(lobby);
    const a = client(lobby, 'a');
    await Promise.all([a.send({ type: 'join', code, name: 'A' }), host.send({ type: 'access', access: 'invite' })]);
    expect(a.last('joined')).toBeUndefined();
    expect(host.room().humans).toBe(1);
  });

  it('reserves the last spot only once across concurrent credential requests', async () => {
    const lobby = new Lobby({ ice: async () => [] });
    const { code, host } = await create(lobby);
    const peers = [client(lobby, 'a'), client(lobby, 'b')];
    await Promise.all(peers.map(p => p.send({ type: 'join', code, name: p.id })));
    expect(peers.filter(p => p.last('joined'))).toHaveLength(1);
    expect(host.room().members).toHaveLength(2);
  });
});

describe('lobby authority', () => {
  it('publishes host truce and raid settings and keeps them identical for both seats', async () => {
    const server = new Lobby();
    const host = client(server, 'host');
    const guest = client(server, 'guest');
    const rules = { peaceMinutes: 10, raiders: false };
    expect(host.last('list').supportsCombatRules).toBe(true);
    await host.send({ type: 'create', name: 'Host', title: 'Truce', access: 'open', capacity: 2,
      state: { ...onlineState('Host', 2), ...rules } });
    expect(guest.last('list').rooms[0]).toMatchObject(rules);
    await guest.send({ type: 'join', name: 'Guest', code: host.room().code, supportsCombatRules: true });
    await guest.send({ type: 'settings', capacity: 2, state: { ...guest.room().state, peaceMinutes: 0, raiders: true } });
    expect(host.room().state).toMatchObject(rules);
    await guest.send({ type: 'ready', ready: true });
    await host.send({ type: 'settings', capacity: 2, state: { ...host.room().state, peaceMinutes: 30 } });
    expect(guest.room().members[1].ready).toBe(false);
    await guest.send({ type: 'ready', ready: true });
    await host.send({ type: 'start' });
    expect(guest.room().started).toBe(true);
    expect(onlineOptions(guest.room()).rules).toMatchObject({ peaceMinutes: 30, raiders: false });
    expect(onlineOptions(guest.room())).toEqual(onlineOptions(host.room()));
  });

  it('keeps legacy guests on default rules and checks support again on join and resume', async () => {
    const server = new Lobby();
    const { host, code } = await create(server);
    const old = client(server, 'old');
    await old.send({ type: 'join', code, name: 'Old client' });
    expect(host.room().humans).toBe(2);
    const change = { type: 'settings', capacity: 2, state: { ...host.room().state, raiders: false } } as const;
    await host.send(change);
    expect(host.inbox.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/update/i) });
    expect(host.room().state.raiders).toBe(true);
    await old.send({ type: 'leave' });
    await host.send(change);
    expect(host.room().state.raiders).toBe(false);
    await old.send({ type: 'join', code, name: 'Old client' });
    expect(old.inbox.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/update/i) });
    expect(host.room().humans).toBe(1);
    const modern = client(server, 'modern');
    await modern.send({ type: 'join', code, name: 'Guest', supportsCombatRules: true });
    const token = modern.last('joined').token;
    server.disconnect('modern');
    await old.send({ type: 'resume', code, token });
    expect(old.inbox.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/update/i) });
    expect(host.room().members[1].connected).toBe(false);
    const reconnect = client(server, 'reconnect');
    await reconnect.send({ type: 'resume', code, token, supportsCombatRules: true });
    expect(reconnect.room().state.raiders).toBe(false);
  });

  it('defaults older clients and rejects malformed timing and raid fields before changing the room', async () => {
    const server = new Lobby();
    const host = client(server, 'old');
    const state = onlineState('Host', 2);
    delete state.peaceMinutes;
    delete state.raiders;
    await host.send({ type: 'create', name: 'Host', title: 'Older room', access: 'open', capacity: 2, state });
    expect(host.room().state).toMatchObject({ peaceMinutes: 0, raiders: true });
    for (const fields of [{ peaceMinutes: -1 }, { peaceMinutes: 7 }, { peaceMinutes: 61 }, { peaceMinutes: '5' },
      { peaceMinutes: null }, { raiders: 0 }, { raiders: 'false' }]) {
      await host.send({ type: 'settings', capacity: 2, state: { ...state, ...fields } as typeof state });
      expect(host.inbox.at(-1)?.type).toBe('error');
    }
    expect(host.room().state).toMatchObject({ peaceMinutes: 0, raiders: true });
  });

  it('merges only the guest faction, resets readiness, and enforces start rules', async () => {
    const lobby = new Lobby();
    const { code, host } = await create(lobby);
    const guest = client(lobby, 'guest');
    const outside = client(lobby, 'outside');
    await guest.send({ type: 'join', code, name: 'Guest' });
    await host.send({ type: 'start' });
    expect(host.inbox.at(-1)?.type).toBe('error');
    await guest.send({ type: 'ready', ready: true });
    const state = structuredClone(guest.room().state);
    state.map = 'desert';
    state.players[0].name = 'Impostor';
    state.players[0].team = 2;
    state.players[1].nation = 'rome';
    await guest.send({ type: 'settings', capacity: 4, state });
    expect(host.room().state.players[0]).toMatchObject({ name: 'Host', team: 0 });
    expect(host.room().state.players[1].nation).toBe('rome');
    expect(host.room()).toMatchObject({ map: 'nileValley', capacity: 2 });
    expect(host.room().members[1].ready).toBe(false);
    await guest.send({ type: 'ready', ready: true });
    await guest.send({ type: 'start' });
    expect(guest.inbox.at(-1)?.type).toBe('error');
    await host.send({ type: 'start' });
    expect(guest.room().started).toBe(true);
    expect(outside.last('list').rooms).toEqual([]);
    await outside.send({ type: 'join', code, name: 'Late' });
    expect(outside.inbox.at(-1)?.type).toBe('error');
    await host.send({ type: 'settings', capacity: 2, state });
    expect(host.inbox.at(-1)?.type).toBe('error');
  });

  it('rejects malformed rules, premature starts and forged identity or signalling', async () => {
    const lobby = new Lobby();
    const { code, host } = await create(lobby, 'open', 3);
    const a = client(lobby, 'a');
    const b = client(lobby, 'b');
    await a.send({ type: 'join', code, name: 'A' });
    await a.send({ type: 'ready', ready: true });
    await host.send({ type: 'start' });
    expect(host.inbox.at(-1)?.type).toBe('error');
    await b.send({ type: 'join', code, name: 'B' });
    await a.send({ type: 'signal', to: 2, data: 'unauthorized' });
    expect(b.last('signal')).toBeUndefined();
    await a.send({ type: 'signal', to: 0, data: 'ice' });
    expect(host.last('signal')).toEqual({ type: 'signal', from: 1, data: 'ice' });
    await lobby.receive('a', JSON.stringify({ type: 'chat', name: 'Host', text: 'good luck' }));
    expect(b.last('chat')).toEqual({ type: 'chat', name: 'A', text: 'good luck' });
    await host.send({ type: 'settings', capacity: 3, state: { ...host.room().state, seed: -1 } });
    expect(host.inbox.at(-1)?.type).toBe('error');
    await lobby.receive('host', '{bad');
    expect(host.inbox.at(-1)?.type).toBe('error');
  });
});

describe('lobby recovery', () => {
  it('restores durable state and allows only the seat owner to reconnect within the grace period', async () => {
    const rooms = new Map<string, StoredRoom>();
    const lobby = new Lobby({ save: (id, entry) => { if (entry) rooms.set(id, structuredClone(entry)); } });
    const { code, guest } = await start(lobby);
    const token = guest.last('joined').token;
    lobby.disconnect('guest');
    const restored = new Lobby({ rooms });
    const host = client(restored, 'host', true);
    const replacement = client(restored, 'return');
    await replacement.send({ type: 'resume', code, token: 'invalid' });
    expect(replacement.inbox.at(-1)?.type).toBe('error');
    await replacement.send({ type: 'resume', code, token, fresh: true });
    expect(host.room().members[1].connected).toBe(true);
    expect(replacement.last('joined').seat).toBe(1);
    expect(replacement.last('escrow')).toBeUndefined();
    expect(restored.sweep()).toBeGreaterThan(Date.now() + REJOIN_MS);
  });

  it('allows host transport retries and hands off the key only on a fresh host reload', async () => {
    const lobby = new Lobby();
    const { host, guest, code } = await start(lobby);
    const token = host.last('joined').token;
    lobby.disconnect('host');
    const retry = client(lobby, 'retry');
    await retry.send({ type: 'resume', code, token });
    expect(guest.room().host).toBe(0);
    expect(guest.last('escrow')).toBeUndefined();
    const reload = client(lobby, 'reload');
    await reload.send({ type: 'resume', code, token, fresh: true });
    expect(retry.close).toHaveBeenCalledOnce();
    expect(guest.inbox.slice(-2).map(m => m.type)).toEqual(['escrow', 'room']);
    expect(guest.last('escrow').key).toBe('secret-key');
    expect(reload.room().host).toBe(1);
    expect(reload.last('escrow')).toBeUndefined();
    await reload.send({ type: 'escrow', key: 'override' });
    expect(reload.inbox.at(-1)?.type).toBe('error');
  });

  it('expires an absent host and promotes the next connected participant', async () => {
    vi.useFakeTimers();
    const lobby = new Lobby();
    const { host, guest, code } = await start(lobby);
    lobby.disconnect('host');
    expect(lobby.sweep()).toBe(Date.now() + REJOIN_MS);
    vi.advanceTimersByTime(REJOIN_MS);
    expect(lobby.sweep()).toBeGreaterThan(Date.now());
    expect(guest.room()).toMatchObject({ host: 1, humans: 1 });
    expect(guest.last('escrow').key).toBe('secret-key');
    const late = client(lobby, 'late');
    await late.send({ type: 'resume', code, token: host.last('joined').token });
    expect(late.inbox.at(-1)?.type).toBe('error');
  });

  it('prunes abandoned sockets even if no WebSocket close arrives', async () => {
    vi.useFakeTimers();
    const lobby = new Lobby();
    const { host } = await create(lobby);
    vi.advanceTimersByTime(120_000);
    expect(lobby.sweep()).toBe(Date.now() + REJOIN_MS);
    expect(host.close).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(REJOIN_MS);
    expect(lobby.sweep()).toBeUndefined();
  });
});

describe('Worker endpoint', () => {
  it('requires a compatible WebSocket and approved origin', async () => {
    expect(validVersion(new URL('https://lobby.test/multiplayer?v=1'))).toBe(true);
    expect(validVersion(new URL('https://lobby.test/multiplayer?v=2'))).toBe(false);
    const request = new Request('https://lobby.test/multiplayer?v=1', { headers: { Upgrade: 'websocket', Origin: 'https://other.test' } });
    const res = await worker.fetch(request as never, { ALLOWED_ORIGINS: 'https://game.test', LOBBY: {} as never });
    expect(res.status).toBe(403);
  });

  it('limits TURN key use to the Worker and has a STUN-only local fallback', async () => {
    const servers = [{ urls: 'turn:example.org', username: 'short', credential: 'lived' }];
    const request = vi.fn(async () => Response.json({ iceServers: servers }));
    vi.stubGlobal('fetch', request);
    expect(await iceServers({})).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
    expect(request).not.toHaveBeenCalled();
    expect(await iceServers({ TURN_KEY_ID: 'key', TURN_KEY_API_TOKEN: 'secret' })).toEqual(servers);
    expect(request).toHaveBeenCalledOnce();
  });
});
