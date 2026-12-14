// Map preview data for the skirmish setup (play-test round 11): the key of the map a lobby will play, the
// slim map the preview draws, a small cache by key and the loader that builds maps off the main thread.
// The map comes from the same generateMap call the match makes (game/match.ts createMatch), so the
// preview is the map that is played. No DOM here: the panel (MapPreviewPanel.ts) paints, the worker
// (mapPreviewWorker.ts) builds.

import { MAP_SIDE, type MapKind, type MapSize } from '../data/maps';
import { generateMap } from '../sim/map/generate';
import { CURRENT_MAP_GENERATION, type MapData } from '../sim/map/types';
import { clampSeed, parseSeed, resolveMap, type LobbyState } from './lobby';

/** What decides the map: type (Random already resolved), size, players with a start, seed. */
export interface PreviewKey {
  kind: MapKind;
  size: MapSize;
  players: number;
  seed: number;
}

/** The parts of a map the preview draws: terrain, trees, rocks, bridges, starts, deposits and sites. */
export type PreviewMap = Pick<
  MapData,
  'seed' | 'kind' | 'width' | 'depth' | 'heightRes' | 'hw' | 'hd' | 'heights' | 'kinds' | 'waterLevel' | 'trees' | 'rocks' | 'bridges' | 'starts' | 'deposits' | 'sites'
>;

/** Wait (ms) after the last change before a map is built, so clicking through options builds only the last. */
export const PREVIEW_DEBOUNCE_MS = 150;
/** Maps kept in the cache (a large map is about 0.3 MB). */
export const PREVIEW_CACHE_SIZE = 12;

/** The key of the map `state` will play, or null while the seed field holds no valid seed. */
export function previewKeyOf(state: LobbyState): PreviewKey | null {
  if (parseSeed(String(state.seed)) === null) return null;
  const seed = clampSeed(state.seed);
  return { kind: resolveMap(state.map, seed), size: state.size, players: state.players.length, seed };
}

export const keyString = (k: PreviewKey): string => `${k.kind}|${k.size}|${k.players}|${k.seed}`;

/** Build the preview map: the call createMatch makes for a skirmish (game/match.ts), trimmed to what is drawn. */
export function buildPreviewMap(key: PreviewKey): PreviewMap {
  const side = MAP_SIDE[key.size];
  const m = generateMap(key.seed, { width: side, depth: side, kind: key.kind, players: key.players, generation: CURRENT_MAP_GENERATION });
  return {
    seed: m.seed,
    kind: m.kind,
    width: m.width,
    depth: m.depth,
    heightRes: m.heightRes,
    hw: m.hw,
    hd: m.hd,
    heights: m.heights,
    kinds: m.kinds,
    waterLevel: m.waterLevel,
    trees: m.trees,
    rocks: m.rocks,
    bridges: m.bridges,
    starts: m.starts,
    deposits: m.deposits,
    sites: m.sites,
  };
}

/** A small least-recently-used cache by key string. */
export class PreviewCache<T> {
  private readonly items = new Map<string, T>();

  constructor(private readonly limit: number) {}

  get(key: string): T | undefined {
    const v = this.items.get(key);
    if (v !== undefined) {
      this.items.delete(key);
      this.items.set(key, v);
    }
    return v;
  }

  set(key: string, v: T): void {
    this.items.delete(key);
    this.items.set(key, v);
    while (this.items.size > this.limit) this.items.delete(this.items.keys().next().value!);
  }

  get size(): number {
    return this.items.size;
  }
}

/** Built maps, shared by every visit to the setup screen. */
export const previewMaps = new PreviewCache<PreviewMap>(PREVIEW_CACHE_SIZE);

/** Builds one map at a time and calls `done` with it (a worker, or the main thread as the fallback). */
export interface PreviewRunner {
  run(key: PreviewKey, done: (map: PreviewMap) => void): void;
}

/** Timer functions (tests pass their own). */
export interface PreviewTimers {
  set(f: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: PreviewTimers = {
  set: (f, ms) => setTimeout(f, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Builds on the main thread, in a later task so the click that asked for it finishes first. */
export function inlineRunner(timers: PreviewTimers = realTimers): PreviewRunner {
  return { run: (key, done) => void timers.set(() => done(buildPreviewMap(key)), 0) };
}

/** Message to the worker, and its answer. */
export interface PreviewJob {
  id: number;
  key: PreviewKey;
}
export interface PreviewResult {
  id: number;
  map: PreviewMap;
}

let worker: Worker | null = null;
// Reopening setup creates a new runner while the same worker may still be answering the old one.
let nextId = 1;
/** Set when the worker failed once: later jobs build on the main thread. */
let workerBroken = false;

/** Builds in a Web Worker (mapPreviewWorker.ts); a failed or missing worker falls back to `inlineRunner`. */
export function workerRunner(): PreviewRunner {
  const inline = inlineRunner();
  return {
    run(key, done) {
      if (workerBroken || typeof Worker === 'undefined') {
        inline.run(key, done);
        return;
      }
      try {
        worker ??= new Worker(new URL('./mapPreviewWorker.ts', import.meta.url), { type: 'module' });
      } catch {
        workerBroken = true;
        inline.run(key, done);
        return;
      }
      const w = worker;
      const id = nextId++;
      const finish = (): void => {
        w.removeEventListener('message', onMessage);
        w.removeEventListener('error', onError);
      };
      const onMessage = (e: MessageEvent<PreviewResult>): void => {
        if (e.data.id !== id) return;
        finish();
        done(e.data.map);
      };
      const onError = (e: Event): void => {
        e.preventDefault();
        finish();
        workerBroken = true;
        worker?.terminate();
        worker = null;
        inline.run(key, done);
      };
      w.addEventListener('message', onMessage);
      w.addEventListener('error', onError);
      const job: PreviewJob = { id, key };
      w.postMessage(job);
    },
  };
}

/**
 * Asks for maps: a cached one comes back at once; otherwise the last key asked for is built after a short
 * wait, one build at a time, and `onReady` gets it unless a newer key was asked for meanwhile.
 */
export class PreviewLoader {
  private want: PreviewKey | null = null;
  private busy = false;
  private timer: unknown = null;
  private disposed = false;

  constructor(
    private readonly runner: PreviewRunner,
    private readonly onReady: (key: PreviewKey, map: PreviewMap) => void,
    private readonly cache: PreviewCache<PreviewMap> = previewMaps,
    private readonly timers: PreviewTimers = realTimers,
    private readonly delayMs = PREVIEW_DEBOUNCE_MS,
  ) {}

  /** The map of `key` when cached; else null, and it is built (after the wait) and sent to onReady. */
  request(key: PreviewKey): PreviewMap | null {
    const hit = this.cache.get(keyString(key));
    if (hit !== undefined) {
      this.want = null;
      return hit;
    }
    this.want = key;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.pump();
    }, this.delayMs);
    return null;
  }

  /** True while a map is waited for. */
  get pending(): boolean {
    return this.want !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.want = null;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private pump(): void {
    if (this.busy || this.disposed || this.want === null) return;
    const key = this.want;
    const cached = this.cache.get(keyString(key));
    if (cached !== undefined) {
      this.want = null;
      this.onReady(key, cached);
      return;
    }
    this.busy = true;
    this.runner.run(key, (map) => {
      this.busy = false;
      this.cache.set(keyString(key), map);
      if (this.disposed) return;
      if (this.want !== null && keyString(this.want) === keyString(key)) {
        this.want = null;
        this.onReady(key, map);
      }
      // A newer key waits only for this build, not for another debounce.
      if (this.timer === null) this.pump();
    });
  }
}
