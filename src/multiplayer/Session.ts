import type { Game, GameOptions, OnlinePlay } from '../game/Game';
import type { LoadedMatch } from '../game/load';
import { SAVE_VERSION } from '../save/types';
import type { Command } from '../sim/types';
import { el, setText } from '../ui/dom';
import { onlineOptions } from './onlineLobby';
import { iceConfig, Peer } from './Peer';
import type { ClientMessage, Room } from './protocol';
import { Journal, migrationKey, reconstruct, seal, unseal } from './recovery';
import { applyReplica, createReplica } from './replica';

export interface MatchHooks {
  start(options: GameOptions, play: OnlinePlay, loaded?: LoadedMatch): Game | null;
  fail(reason: string): void;
  ui: HTMLElement;
}

interface Link {
  peer: Peer;
  seat: number;
  id: string;
  loaded: boolean;
  replica?: ReturnType<typeof createReplica>;
  lastFull: number;
  lastTick: number;
  lastClock: string;
  lastPacket: number;
  budget: number;
  reset: number;
  pending: boolean;
}

const FULL_MS = 3500;
const RETRY_MS = 5000;
const LOST_MS = 18000;
/** Host and guest must run the same rules. An open tab from before an update does not, and froze on a new kind of place. */
const BUILD = SAVE_VERSION;

/** One session per match, kept alive while the lobby screen is hidden. */
export class Session implements OnlinePlay {
  host: boolean;
  waiting = true;
  private game?: Game;
  private readonly links = new Map<number, Link>();
  /** Seats turned away because their game is another version. */
  private readonly outdated = new Set<number>();
  private readonly status = el('div', 'rw-paused');
  private readonly timer: number;
  private journal = new Journal();
  private checkpoint = '';
  private secret = '';
  private lastRequest = -Infinity;
  private lastHeartbeat = -Infinity;
  private epoch = 0;
  private lastFrame = -1;
  private since = performance.now();
  private stopped = false;
  private received = false;
  private remoteHold = false;
  private readonly config: RTCConfiguration;

  constructor(readonly seat: number, private room: Room, ice: RTCIceServer[],
              private readonly send: (m: ClientMessage) => void, private readonly hooks: MatchHooks) {
    this.host = room.host === seat;
    this.config = iceConfig(ice, room.access === 'open');
    this.status.setAttribute('role','status');
    this.status.style.top = '30%';
    this.status.style.fontSize = '16px';
    this.status.style.letterSpacing = '.05em';
    this.timer = window.setInterval(() => this.pulse(), 100);
    void this.begin();
  }

  private async begin(oldKey?: string): Promise<void> {
    const epoch = ++this.epoch;
    this.waiting = true;
    this.since = performance.now();
    this.lastRequest = -Infinity;
    this.received = false;
    this.lastFrame = -1;
    this.remoteHold = false;
    this.game = undefined;
    this.notice(oldKey ? 'Restoring the match…' : 'Connecting players…');
    const options = onlineOptions(this.room);
    try {
      let loaded: LoadedMatch | undefined;
      let paused = false, speed = 1;
      if (this.host) {
        if (oldKey) {
          if (!this.checkpoint) throw new Error('The host left before a recovery point arrived.');
          const checkpoint = await unseal(this.checkpoint, oldKey);
          const match = await reconstruct(options, checkpoint, () => !this.stopped && epoch === this.epoch);
          this.journal = new Journal(checkpoint.inputs);
          loaded = { ...match, waiting: [] };
          paused = checkpoint.paused;
          speed = checkpoint.speed;
        }
        this.secret = migrationKey();
        this.send({ type: 'escrow', key: this.secret });
      }
      // Let the connection message paint before the renderer is built.
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (this.stopped || epoch !== this.epoch) return;
      const game = this.hooks.start(options, this, loaded);
      if (!game) throw new Error('Could not start the online match.');
      this.game = game;
      game.clock.paused = paused;
      game.clock.setSpeed(speed);
      this.checkpoint = '';
      this.since = performance.now();
      this.dropDeparted();
      this.pulse();
    } catch (err) {
      if (!this.stopped && epoch === this.epoch) {
        console.warn('Online match setup failed', err);
        this.hooks.fail(oldKey ? 'The match could not be restored safely after the host left.' : 'Could not start the online match.');
      }
    }
  }

  private notice(message: string): void {
    if (!this.status.isConnected) this.hooks.ui.append(this.status);
    this.status.hidden = !message;
    setText(this.status, message);
  }

  update(room: Room, oldKey?: string): void {
    const changed = room.host !== this.room.host;
    this.room = room;
    if (changed) {
      if (this.game?.world.outcome) return;
      this.clearLinks();
      this.host = room.host === this.seat;
      if (this.host && !oldKey) return this.hooks.fail('No recovery key was available when the host left.');
      void this.begin(this.host ? oldKey : undefined);
    } else {
      for (const [seat,link] of this.links) {
        if (!room.members.some(m => m.seat === seat)) {
          link.peer.close();
          this.links.delete(seat);
        }
      }
      this.dropDeparted();
    }
  }

  private dropDeparted(): void {
    if (!this.host || !this.game) return;
    for (let i = 0; i < this.room.capacity; i++) {
      if (!this.room.members.some(m => m.seat === i)) this.concede(i);
    }
  }

  private request(): void {
    this.lastRequest = performance.now();
    this.send({ type:'signal', to:this.room.host, data:{ request:true, build:BUILD } });
  }

  signal(from: number, raw: unknown): void {
    if (!raw || typeof raw !== 'object' || !this.room.members.some(m => m.seat === from)) return;
    const signal = raw as { request?: boolean; id?: string; rtc?: unknown; start?: boolean; build?: number };
    if (this.host && signal.request && this.game) {
      if (signal.build !== BUILD) {
        this.outdated.add(from);
        return;
      }
      this.outdated.delete(from);
      const id = crypto.randomUUID();
      this.send({type:'signal', to:from, data:{id, start:true, build:BUILD}});
      this.link(from, id);
    } else if (typeof signal.id === 'string') {
      if (!this.host && signal.start && from === this.room.host) {
        if (signal.build !== BUILD) return this.hooks.fail('The host has another version of the game. Both refresh the page, then try again.');
        this.link(from,signal.id);
      }
      const link = this.links.get(from);
      if (link?.id === signal.id && signal.rtc) link.peer.signal(signal.rtc);
    }
  }

  private link(seat: number, id: string): void {
    const old = this.links.get(seat);
    old?.peer.close();
    const now = performance.now();
    const peer = new Peer(this.host,this.config,{
      signal: rtc => this.send({type:'signal', to:seat, data:{id,rtc}}),
      open: () => {
        if (!this.host) peer.send({type:'loaded'});
      },
      data: raw => this.receive(seat,raw),
      lost: () => {
        if (this.links.get(seat)?.id !== id) return;
        this.links.delete(seat);
        // Keep the overall connection deadline across individual WebRTC attempts.
        this.lastRequest = -Infinity;
      },
    });
    this.links.set(seat, {
      id, peer, seat, loaded:false, lastTick:-1, lastFull:-Infinity, lastClock:'', lastPacket:now,
      budget:60, reset:now, pending:false, replica: old?.replica,
    });
  }

  private receive(seat: number, raw: string): void {
    const link = this.links.get(seat), game = this.game;
    if (!link || !game) return;
    const now = performance.now();
    if (now - link.reset >= 1000) { link.budget = 60; link.reset = now; }
    if (--link.budget < 0) return;
    try {
      const msg = JSON.parse(raw);
      if (!msg || typeof msg !== 'object') return;
      link.lastPacket = now;
      if (msg.type === 'keepalive') return;
      if (this.host) {
        if (msg.type === 'loaded') link.loaded = true;
        if (!link.loaded) return;
        if (msg.type === 'order' && msg.command && !this.waiting) this.journal.submit(game.world,seat,msg.command);
        if (msg.type === 'surrender') this.concede(seat);
      } else if (seat === this.room.host && msg.type === 'frame') {
        // Parallel decompression may deliver a later delta before its full baseline.
        if (!Number.isSafeInteger(msg.seq) || msg.seq <= this.lastFrame || typeof msg.view !== 'string') return;
        if (!msg.full && (!link.loaded || msg.base !== link.lastFull)) return;
        applyReplica(game.world,msg.view,this.seat);
        this.lastFrame = msg.seq;
        game.clock.paused = msg.paused === true;
        game.clock.setSpeed(msg.speed);
        this.remoteHold = !!msg.hold;
        if (msg.full) {
          link.loaded = true;
          link.lastFull = msg.base;
          this.received = true;
          if (typeof msg.backup === 'string') this.checkpoint = msg.backup;
        }
      }
    } catch (err) {
      if (!this.host) {
        console.warn('Invalid host update',err);
        this.hooks.fail('The host sent an invalid game update.');
      }
    }
  }

  private async publish(link: Link, now: number): Promise<void> {
    const game = this.game!;
    const { world,clock } = game;
    const marker = [clock.speed,clock.paused,this.waiting,world.outcome?.winner].join('/');
    const changed = link.lastClock !== marker;
    const full = changed || now - link.lastFull >= FULL_MS;
    if (!full && world.tick === link.lastTick) return;
    link.pending = true;
    try {
      link.replica ??= createReplica(world, link.seat);
      const view = link.replica.capture(full);
      const { speed, paused } = clock;
      const hold = this.waiting;
      link.lastClock = marker;
      link.lastTick = world.tick;
      if (full) link.lastFull = now;
      const backup = full && !world.outcome ? await seal(this.journal.capture(world,paused,speed),this.secret) : undefined;
      await link.peer.frame(JSON.stringify({type:'frame', seq:Math.round(now*1000), base:link.lastFull, full, view, speed, paused, hold, backup}), full);
    } catch (err) {
      console.warn('Could not send world update',err);
      this.hooks.fail('Could not synchronize the online match.');
    } finally { link.pending = false; }
  }

  private pulse(): void {
    if (!this.game || this.stopped) return;
    const now = performance.now();
    if (!this.host && !this.links.size && now - this.lastRequest > RETRY_MS) this.request();
    const heartbeat = now - this.lastHeartbeat >= 3000;
    if (heartbeat) this.lastHeartbeat = now;
    for (const [seat,link] of this.links) {
      if (!link.peer.ready) continue;
      if (now - link.lastPacket > LOST_MS) {
        this.links.delete(seat);
        link.peer.close();
        continue;
      }
      if (heartbeat) link.peer.send({type:'keepalive'});
    }
    const absent = this.room.members.find(m => m.seat !== this.seat && (this.host || m.seat === this.room.host)
      && !this.links.get(m.seat)?.loaded);
    this.waiting = !!absent || !this.host && (!this.received || this.remoteHold);
    if (!this.waiting) this.since = now;
    const delay = now - this.since;
    if (!this.host && absent && delay > 65000 && !this.game.matchOver) {
      return this.hooks.fail('Could not connect to the host. Try another network or a different host.');
    }
    let text = absent ? 'Connecting to ' + absent.name + '…' : 'Waiting for players…';
    if (absent && this.outdated.has(absent.seat)) text = absent.name + ' has another version of the game and must refresh the page.';
    else if (delay > 18000) text = 'Still connecting. Check the network or leave with Esc.';
    this.notice(this.waiting && !this.game.matchOver ? text : '');
    if (this.host) for (const link of this.links.values()) {
      if (link.loaded && link.peer.writable && !link.pending) void this.publish(link, now);
    }
  }

  order(command: Command): void {
    if (this.host && this.game) this.journal.submit(this.game.world,this.seat,command);
    else this.links.get(this.room.host)?.peer.send({type:'order',command});
  }

  private concede(seat: number): void {
    if (!this.game || !this.journal.submit(this.game.world,seat,null)) return;
    for (const link of this.links.values()) link.lastFull = -Infinity;
  }

  surrender(): void {
    if (this.host) this.concede(this.seat);
    else this.links.get(this.room.host)?.peer.send({type:'surrender'});
  }

  private clearLinks(): void {
    for (const link of this.links.values()) link.peer.close();
    this.links.clear();
  }

  close(): void {
    this.stopped = true;
    clearInterval(this.timer);
    this.status.remove();
    this.clearLinks();
  }
}
