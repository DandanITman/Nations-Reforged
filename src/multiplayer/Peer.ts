import { pack, Reassembly } from './packets';

interface PeerHooks {
  signal(message: unknown): void;
  open(): void;
  data(raw: string): void;
  lost(): void;
}

export function iceConfig(iceServers: RTCIceServer[], publicMatch: boolean): RTCConfiguration {
  const turn = iceServers.some(s => [s.urls].flat().some(url => /^turns?:/.test(url)));
  return { iceServers, iceTransportPolicy: publicMatch && turn ? 'relay' : 'all' };
}

/** One spoke of a star. Only the host offers, only the guest answers. */
export class Peer {
  private readonly pc: RTCPeerConnection;
  private readonly receiver = new Reassembly();
  private readonly candidates: RTCIceCandidateInit[] = [];
  private control?: RTCDataChannel;
  private state?: RTCDataChannel;
  private sequence = 0;
  private closed = false;
  private sending = false;
  private signalChain = Promise.resolve();
  private readonly timeout: number;
  private readonly maxQueued = 512 * 1024;

  constructor(private host: boolean, config: RTCConfiguration, private hooks: PeerHooks) {
    const pc = this.pc = new RTCPeerConnection(config);
    this.timeout = window.setTimeout(() => this.fail(), 20_000);
    pc.onicecandidate = e => { if (!this.closed && e.candidate) hooks.signal({ candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') this.fail(); };
    if (host) {
      this.attach(pc.createDataChannel('orders'));
      this.attach(pc.createDataChannel('updates', { ordered: false, maxRetransmits: 0 }));
      void pc.createOffer().then(offer => this.describe(offer)).catch(() => this.fail());
    } else pc.ondatachannel = event => this.attach(event.channel);
  }

  private async describe(description: RTCSessionDescriptionInit): Promise<void> {
    await this.pc.setLocalDescription(description);
    if (!this.closed) this.hooks.signal({ description });
  }

  signal(value: unknown): void {
    this.signalChain = this.signalChain.then(async () => {
      if (this.closed || !value || typeof value !== 'object') return;
      const msg = value as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      const pc = this.pc;
      if (msg.description?.type === (this.host ? 'answer' : 'offer')) {
        await pc.setRemoteDescription(msg.description);
        if (!this.host) await this.describe(await pc.createAnswer());
        for (const c of this.candidates.splice(0)) await pc.addIceCandidate(c);
      } else if (msg.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate);
        else if (this.candidates.length < 100) this.candidates.push(msg.candidate);
      }
    }).catch(() => this.fail());
  }

  get ready(): boolean {
    return !this.closed && this.control?.readyState === 'open' && this.state?.readyState === 'open';
  }
  get writable(): boolean {
    return this.ready && !this.sending && this.control!.bufferedAmount + this.state!.bufferedAmount < this.maxQueued;
  }

  private attach(channel: RTCDataChannel): void {
    if (channel.label === 'orders' && !this.control) this.control = channel;
    else if (channel.label === 'updates' && !this.state) this.state = channel;
    else return channel.close();
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      if (!this.ready) return;
      clearTimeout(this.timeout);
      this.hooks.open();
    };
    channel.onclose = channel.onerror = () => this.fail();
    channel.onmessage = event => {
      if (this.closed) return;
      if (typeof event.data === 'string') {
        if (channel === this.control && event.data.length < 16384) this.hooks.data(event.data);
      } else if (!this.host && event.data instanceof ArrayBuffer) {
        void this.receiver.receive(event.data).then(raw => {
          if (raw && !this.closed) this.hooks.data(raw);
        }).catch(() => this.fail());
      }
    };
  }

  send(value: unknown): void {
    if (!this.ready) return;
    try {
      if (this.control!.bufferedAmount > 8 * 1024 * 1024) return this.fail();
      this.control!.send(JSON.stringify(value));
    } catch { this.fail(); }
  }

  async frame(data: string, reliable: boolean): Promise<void> {
    if (!this.writable) return;
    this.sending = true;
    try {
      const parts = await pack(data, ++this.sequence);
      if (!this.ready) return;
      const channel = reliable ? this.control! : this.state!;
      for (const part of parts) channel.send(part);
    } catch { this.fail(); }
    finally { this.sending = false; }
  }

  private fail(): void {
    if (this.closed) return;
    this.close();
    this.hooks.lost();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timeout);
    this.pc.close();
  }
}
