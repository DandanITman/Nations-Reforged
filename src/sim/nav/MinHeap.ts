// Binary min-heap of (node index, key) pairs on typed arrays. Grows by doubling, never shrinks.
// Used with lazy deletion: a node may be pushed more than once, callers skip stale pops.

export class MinHeap {
  private nodes: Int32Array;
  private keys: Float64Array;
  size = 0;

  constructor(capacity = 1024) {
    this.nodes = new Int32Array(capacity);
    this.keys = new Float64Array(capacity);
  }

  clear(): void {
    this.size = 0;
  }

  push(node: number, key: number): void {
    if (this.size === this.nodes.length) this.grow();
    const nodes = this.nodes;
    const keys = this.keys;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pk = keys[p]!;
      if (pk <= key) break;
      nodes[i] = nodes[p]!;
      keys[i] = pk;
      i = p;
    }
    nodes[i] = node;
    keys[i] = key;
  }

  /** Remove and return the node with the smallest key. Call only when size > 0. */
  pop(): number {
    const nodes = this.nodes;
    const keys = this.keys;
    const top = nodes[0]!;
    const n = --this.size;
    if (n > 0) {
      const node = nodes[n]!;
      const key = keys[n]!;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r]! < keys[l]! ? r : l;
        if (keys[c]! >= key) break;
        nodes[i] = nodes[c]!;
        keys[i] = keys[c]!;
        i = c;
      }
      nodes[i] = node;
      keys[i] = key;
    }
    return top;
  }

  private grow(): void {
    const cap = this.nodes.length * 2;
    const nodes = new Int32Array(cap);
    const keys = new Float64Array(cap);
    nodes.set(this.nodes);
    keys.set(this.keys);
    this.nodes = nodes;
    this.keys = keys;
  }
}
