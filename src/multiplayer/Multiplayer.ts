import { LobbyView } from './LobbyView';
import { parseInvitation } from './onlineLobby';
import { PROTOCOL, type ClientMessage, type ServerMessage } from './protocol';
import { Session, type MatchHooks } from './Session';

const RESUME = 'nr.online.seat.v1';
interface Ticket { code: string; token: string }
function ticket(): Ticket | undefined {
  try {
    const record = JSON.parse(sessionStorage.getItem(RESUME) ?? 'null');
    if (record && /^[0-9a-f]{32}$/.test(record.token) && /^[A-Z0-9]{6}$/.test(record.code)) return record;
  } catch { /* Storage may be disabled. */ }
}
function remember(value?: Ticket): void {
  try {
    if (value) sessionStorage.setItem(RESUME, JSON.stringify(value));
    else sessionStorage.removeItem(RESUME);
  } catch { /* Current connection still works. */ }
}

function endpoint(): string {
  const url = new URL(import.meta.env.VITE_MULTIPLAYER_URL || '/multiplayer', location.href);
  url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
  url.searchParams.set('v', String(PROTOCOL));
  return url.href;
}

/** The session outlives its menu, while single player never opens a socket. */
export class Multiplayer {
  private socket?: WebSocket;
  private view?: LobbyView;
  private session?: Session;
  private joined?: Extract<ServerMessage,{type:'joined'}>;
  private resume?: Ticket;
  private escrow?: string;
  private retry?: number;
  private heartbeat?: number;
  private retries = 0;
  private restoring = false;
  private invitation = parseInvitation(location.hash);

  constructor(private readonly hooks: MatchHooks) {}

  autoOpen(): boolean {
    if (this.invitation) {
      history.replaceState(null, '', location.pathname + location.search);
      return true;
    }
    this.resume = ticket();
    return !!this.resume || new URLSearchParams(location.search).get('multiplayer') === '1';
  }

  open(card: HTMLElement, onBack: () => void) {
    const view = this.view = new LobbyView(card, onBack, this.send, this.invitation ?? undefined);
    this.invitation = null;
    this.connect();
    return {
      escape: () => view.escape(),
      dispose: () => {
        view.dispose();
        this.view = undefined;
        if (!this.session) this.leave();
      },
    };
  }

  private connect(): void {
    if (location.hostname.endsWith('.github.io') && !import.meta.env.VITE_MULTIPLAYER_URL) {
      this.view?.status('The online lobby has not been connected to this build yet.');
      return;
    }
    if (!window.RTCPeerConnection || !window.CompressionStream || !crypto.subtle) {
      this.view?.status('Multiplayer needs a current browser and HTTPS or localhost.');
      return;
    }
    let ws: WebSocket;
    try {
      ws = this.socket = new WebSocket(endpoint());
    } catch {
      this.view?.status('This build has an invalid lobby address.');
      return;
    }
    ws.onopen = () => {
      if (ws !== this.socket) return;
      this.retries = 0;
      this.view?.status('');
      if (this.resume) {
        this.restoring = true;
        this.send({type:'resume', ...this.resume, fresh:!this.session, supportsCombatRules:true});
      } else this.send({type:'list'});
      const ping = () => this.send({type:'ping',time:Date.now()});
      ping();
      this.heartbeat = window.setInterval(ping,5000);
    };
    ws.onmessage = event => {
      if (ws !== this.socket) return;
      const msg: ServerMessage = JSON.parse(event.data);
      if (msg.type === 'signal') return this.session?.signal(msg.from,msg.data);
      if (msg.type === 'escrow') { this.escrow = msg.key; return; }
      if (msg.type === 'joined') {
        this.restoring = false;
        this.joined = msg;
      }
      if (msg.type === 'closed' || msg.type === 'error' && this.restoring) {
        this.restoring = false;
        this.joined = this.resume = undefined;
        remember();
        if (this.session) return this.hooks.fail(msg.message);
        this.view?.update({type:'closed',message:msg.message});
        this.send({type:'list'});
        return;
      }
      this.view?.update(msg);
      if (msg.type === 'room' && this.joined) {
        const {seat,token,ice} = this.joined;
        this.resume = {code:msg.room.code,token};
        remember(this.resume);
        if (!msg.room.started) return;
        if (!this.session) this.session = new Session(seat,msg.room,ice,this.send,this.hooks);
        else this.session.update(msg.room,this.escrow);
        this.escrow = undefined;
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      clearInterval(this.heartbeat);
      this.view?.status('Lobby unavailable. Retrying…');
      this.retry = window.setTimeout(() => this.connect(), Math.min(8000,1000 * 2 ** this.retries++));
    };
  }

  private readonly send = (msg: ClientMessage): void => {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
    else this.view?.status('Waiting for the lobby connection…');
  };

  leave(): void {
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.session?.close();
    this.session = undefined;
    if (this.joined) this.send({type:'leave'});
    this.socket?.close();
    this.socket = undefined;
    this.joined = this.escrow = this.resume = undefined;
    this.restoring = false;
    remember();
  }
}
