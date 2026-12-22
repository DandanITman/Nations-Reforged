import { describe, expect, it, vi } from 'vitest';
import type { Game } from '../src/game/Game';
import { Session } from '../src/multiplayer/Session';
import { SAVE_VERSION } from '../src/save/types';
import { lobbyProblems, setAiCount } from '../src/menu/lobby';
import { onlineOptions, onlineState, parseInvitation, resizeSeats, waitingFor } from '../src/multiplayer/onlineLobby';
import type { Room } from '../src/multiplayer/protocol';

function example(): Room {
  const state = onlineState('Daniel', 2);
  return {
    code: '9A3FGZ', title: 'Throne', access: 'password', humans: 2, capacity: 2, host: 0, started: false,
    members: [
      { seat: 0, name: 'Daniel', ready: true, connected: true },
      { seat: 1, name: 'Kaja', ready: true, connected: true },
    ],
    map: state.map, state,
  };
}

describe('online game setup', () => {
  it('gives up after 65 seconds even when each direct connection attempt times out', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => ({
      style: {}, setAttribute() {}, isConnected: true, remove() {},
    }) });
    vi.stubGlobal('requestAnimationFrame', (paint: () => void) => paint());
    vi.stubGlobal('RTCPeerConnection', class { close() {} });
    const fail = vi.fn();
    const room = { ...example(), started: true };
    const session = new Session(1, room, [], () => {}, {
      ui: {} as HTMLElement, fail,
      start: () => ({ clock: { setSpeed() {} } }) as unknown as Game,
    });
    try {
      await vi.advanceTimersByTimeAsync(1);
      for (let i = 0; i < 3; i++) {
        session.signal(0, { start: true, id: String(i), build: SAVE_VERSION });
        await vi.advanceTimersByTimeAsync(20_100);
      }
      expect(fail).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(4_800);
      expect(fail).toHaveBeenCalledWith(expect.stringMatching(/connect to the host/i));
    } finally {
      session.close();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('turns away a guest or a host whose game is another version, and says why', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => ({
      style: {}, setAttribute() {}, isConnected: true, remove() {},
    }) });
    vi.stubGlobal('requestAnimationFrame', (paint: () => void) => paint());
    vi.stubGlobal('RTCPeerConnection', class { close() {} });
    const status = { style: {}, setAttribute() {}, isConnected: true, remove() {}, textContent: '', hidden: false };
    vi.stubGlobal('document', { createElement: () => status });
    vi.stubGlobal('RTCPeerConnection', class { close() {} createDataChannel() { return { close() {} }; } createOffer() { return new Promise(() => {}); } });
    const room = { ...example(), started: true };
    const open = (seat: number, sent: { type: string; data?: { start?: boolean } }[], fail: () => void) => new Session(seat, room, [], (m) => sent.push(m as never), {
      ui: {} as HTMLElement, fail, start: () => ({ clock: { setSpeed() {} }, world: {} }) as unknown as Game,
    });
    const sent: { type: string; data?: { start?: boolean } }[] = [];
    const starts = (): number => sent.filter((m) => m.data?.start === true).length;
    const fail = vi.fn();
    const host = open(0, sent, fail);
    let guest: Session | null = null;
    try {
      await vi.advanceTimersByTimeAsync(1);
      host.signal(1, { request: true });
      await vi.advanceTimersByTimeAsync(200);
      expect(starts()).toBe(0);
      expect(status.textContent).toMatch(/Kaja has another version .* refresh/);
      // He refreshed the page.
      host.signal(1, { request: true, build: SAVE_VERSION });
      await vi.advanceTimersByTimeAsync(200);
      expect(starts()).toBe(1);
      expect(status.textContent).toMatch(/Connecting to Kaja/);
      expect(fail).not.toHaveBeenCalled();
      guest = open(1, [], fail);
      await vi.advanceTimersByTimeAsync(1);
      guest.signal(0, { start: true, id: 'old' });
      expect(fail).toHaveBeenCalledWith(expect.stringMatching(/another version/));
    } finally {
      host.close();
      guest?.close();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('distinguishes a room code from the secret in an invite link', () => {
    const invite = '01abcded'.repeat(4);
    expect(parseInvitation(' 9a3fgz ')).toEqual({ code: '9A3FGZ' });
    expect(parseInvitation(`https://dandanitman.github.io/Nations-Reforged/#join=9A3FGZ.${invite}`))
      .toEqual({ code: '9A3FGZ', invite });
    expect(parseInvitation(`#join=9a3fgz.${invite}`)).toEqual({ code: '9A3FGZ', invite });
    expect(parseInvitation('9A3FGZ.password')).toBeNull();
    expect(parseInvitation('https://x.test/?join=9A3FGZ')).toBeNull();
  });

  it('builds matching teams and two human seats with no AI orders for either human', () => {
    const room = example();
    setAiCount(room.state, 3);
    room.state.players.forEach((p, i) => { p.team = i < 2 ? 1 : 2; });
    room.state.players[3].difficulty = 'hard';
    const options = onlineOptions(room);
    expect(options.players?.map(p => p.isHuman)).toEqual([true, true, false, false]);
    expect(options.players?.map(p => p.team)).toEqual([1, 1, 2, 2]);
    expect(options.players?.map(p => p.difficulty)).toEqual([undefined, undefined, 'normal', 'hard']);
    expect(options.players![1].name).toBe('Kaja');
    expect(room.state.players[1].name).toBe('Player 2');
    expect(onlineOptions({ ...room, host: 1 })).toEqual(options);
    expect(waitingFor(room)).toBe('');
  });

  it('preserves AI choices when adding or removing human seats and protects occupied seats', () => {
    const room = example();
    setAiCount(room.state, 2);
    const ai = room.state.players[2];
    ai.difficulty = 'expert';
    const three = resizeSeats(room, 3);
    expect(three.players[3]).toEqual(ai);
    expect(lobbyProblems(three)).toEqual([]);
    expect(resizeSeats({ ...room, capacity: 3, state: three }, 2)).toEqual(room.state);
    expect(() => resizeSeats(room, 4)).toThrow();
    room.members[1].seat = 2;
    expect(() => resizeSeats({ ...room, capacity: 3, state: three }, 2)).toThrow();
  });

  it('requires full, connected, ready seats and opposing sides before starting', () => {
    const room = example();
    expect(waitingFor({ ...room, capacity: 3 })).toContain('join');
    room.members[1].connected = false;
    expect(waitingFor(room)).toContain('reconnect');
    room.members[1].connected = true;
    room.members[1].ready = false;
    expect(waitingFor(room)).toContain('ready');
    room.members[1].ready = true;
    for (const player of room.state.players) player.team = 1;
    expect(waitingFor(room)).toContain('opposing');
  });
});
