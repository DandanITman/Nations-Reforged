import type {
  DurableObject, DurableObjectNamespace, DurableObjectState, Request as CFRequest, Response as CFResponse,
  WebSocket as Socket, WebSocketPair as Pair,
} from '@cloudflare/workers-types';
import { Lobby, validVersion, type StoredRoom } from './Lobby';

declare const WebSocketPair: typeof Pair;
declare const Response: typeof CFResponse;

interface Env {
  LOBBY: DurableObjectNamespace;
  ALLOWED_ORIGINS: string;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

/** Issue per-member ICE credentials. Neither long-lived TURN secret enters the browser build. */
export async function iceServers(env: Pick<Env, 'TURN_KEY_ID' | 'TURN_KEY_API_TOKEN'>): Promise<RTCIceServer[]> {
  const { TURN_KEY_ID, TURN_KEY_API_TOKEN } = env;
  if (TURN_KEY_ID && TURN_KEY_API_TOKEN) {
    try {
      const url = 'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(TURN_KEY_ID) + '/credentials/generate-ice-servers';
      const result = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 14_400 }),
        signal: AbortSignal.timeout(5000),
      });
      if (result.ok) {
        const data = await result.json() as { iceServers?: RTCIceServer[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length) return data.iceServers;
      }
    } catch {
      // The client checks whether it actually received a TURN candidate before using relay-only mode.
    }
  }
  return [{ urls: 'stun:stun.cloudflare.com:3478' }];
}

export default {
  fetch(request: CFRequest, env: Env): CFResponse | Promise<CFResponse> {
    if (!validVersion(new URL(request.url))) return new Response('Unknown multiplayer protocol.', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Use WebSocket.', { status: 426 });
    const origin = request.headers.get('Origin');
    if (!origin || !env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).includes(origin)) return new Response('Forbidden', { status: 403 });
    return env.LOBBY.get(env.LOBBY.idFromName('directory-v1')).fetch(request);
  },
};

interface Attachment { id: string; ip: string; lastSeen: number }

/** One directory at this scale. SQLite stores only live rooms, not chat, commands or match data. */
export class LobbyDirectory implements DurableObject {
  private readonly lobby: Lobby;

  constructor(private readonly ctx: DurableObjectState, env: Env) {
    const kv = ctx.storage.kv;
    this.lobby = new Lobby({
      rooms: kv.list<StoredRoom>(),
      save: (id, room) => room === undefined ? kv.delete(id) : kv.put(id, room),
      ice: () => iceServers(env),
    });
    for (const socket of ctx.getWebSockets()) this.attach(socket, true);
    // A deploy can invalidate connections before the close event reaches the old instance.
    this.schedule();
  }

  fetch(request: CFRequest): CFResponse {
    const [client, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment({ id: crypto.randomUUID(), ip: request.headers.get('CF-Connecting-IP') ?? 'unknown', lastSeen: Date.now() });
    this.attach(socket, false);
    this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }

  private attach(socket: Socket, restoring: boolean): void {
    const { id, ip, lastSeen } = socket.deserializeAttachment() as Attachment;
    this.lobby.connect(id, {
      ip, lastSeen,
      send: message => {
        if (socket.readyState === 1) socket.send(JSON.stringify(message));
      },
      close: () => socket.close(1000),
    }, restoring);
  }

  async webSocketMessage(socket: Socket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return socket.close(1003, 'Text only');
    const peer = socket.deserializeAttachment() as Attachment;
    peer.lastSeen = Date.now();
    socket.serializeAttachment(peer);
    await this.lobby.receive(peer.id, message);
  }

  webSocketClose(socket: Socket): void {
    this.lobby.disconnect(socket.deserializeAttachment().id);
    this.schedule();
  }

  webSocketError(socket: Socket): void {
    this.webSocketClose(socket);
  }

  private schedule(): void {
    const deadline = this.lobby.sweep();
    if (deadline !== undefined) this.ctx.waitUntil(this.ctx.storage.setAlarm(deadline));
  }

  alarm(): void {
    this.schedule();
  }
}
