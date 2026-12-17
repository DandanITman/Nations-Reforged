// Cap fragments below browser message limits. Frame ids let an unordered channel discard
// incomplete updates on loss without delaying the next complete world update.
const PART = 12 * 1024;
const HEADER = 8;
const LIMIT = 8 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function transform(bytes: Uint8Array<ArrayBuffer>, compress: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const stream = compress ? new CompressionStream('gzip') : new DecompressionStream('gzip');
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > LIMIT) {
      await reader.cancel();
      throw new Error('Update exceeds size limit');
    }
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

export async function pack(frame: string, sequence: number): Promise<ArrayBuffer[]> {
  const bytes = await transform(encoder.encode(frame), true);
  const parts: ArrayBuffer[] = [];
  const count = Math.ceil(bytes.length / PART);
  for (let i = 0; i < count; i++) {
    const chunk = bytes.subarray(i * PART, (i + 1) * PART);
    const buffer = new ArrayBuffer(HEADER + chunk.length);
    const header = new DataView(buffer);
    header.setUint32(0, sequence);
    header.setUint16(4, i);
    header.setUint16(6, count);
    new Uint8Array(buffer, HEADER).set(chunk);
    parts.push(buffer);
  }
  return parts;
}

export class Reassembly {
  private readonly frames = new Map<number, Map<number,ArrayBuffer>>();
  async receive(buffer: ArrayBuffer): Promise<string | undefined> {
    if (buffer.byteLength <= HEADER || buffer.byteLength > PART + HEADER) return;
    const header = new DataView(buffer);
    const id = header.getUint32(0), index = header.getUint16(4), count = header.getUint16(6);
    if (index >= count || count > Math.ceil(LIMIT / PART)) return;
    const pieces = this.frames.get(id) ?? new Map<number, ArrayBuffer>();
    pieces.set(index, buffer.slice(HEADER));
    this.frames.set(id, pieces);
    if (this.frames.size > 4) this.frames.delete(this.frames.keys().next().value!);
    if (pieces.size !== count) return;
    this.frames.delete(id);
    const ordered = [];
    for (let i = 0; i < count; i++) {
      const piece = pieces.get(i);
      if (!piece) return;
      ordered.push(piece);
    }
    const bytes = new Uint8Array(await new Blob(ordered).arrayBuffer());
    return decoder.decode(await transform(bytes, false));
  }
}
