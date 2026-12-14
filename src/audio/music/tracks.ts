// Recorded music tracks (play-test round 5): the menu theme, the in-game theme and the battle theme,
// each an mp3 in public/music played on a loop and cross faded. Music.ts uses them in place of the
// synthesised loops once they are decoded, and falls back to the loops if they fail to load.

/** Which tracks a Music plays: the menu's one theme, or the match's calm and battle themes. */
export type TrackMode = 'menu' | 'game';

export type TrackId = 'menu' | 'calm' | 'battle';

const FILES: Record<TrackId, string> = {
  menu: 'music/kings-resolve.mp3',
  calm: 'music/crossroads-of-ages.mp3',
  battle: 'music/tension-se-monte.mp3',
};

/** The tracks a mode needs. */
export const TRACKS_OF: Record<TrackMode, readonly TrackId[]> = {
  menu: ['menu'],
  game: ['calm', 'battle'],
};

/** Level of the recorded tracks against the music bus (they are mastered louder than the synth loops). */
const TRACK_GAIN = 0.55;
/** Cross fade time constant (s): a fade settles in about 4 s. */
const FADE_TAU = 1.2;
/** The battle theme starts again from the top when it was silent this long (s); a short lull resumes it. */
export const RESTART_AFTER = 20;

/** The track that should play now: the menu theme, or battle while the picker says battle. */
export function trackFor(mode: TrackMode, battle: boolean): TrackId {
  if (mode === 'menu') return 'menu';
  return battle ? 'battle' : 'calm';
}

interface Deck {
  buffer: AudioBuffer;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
  target: number;
  /** Context time this deck last faded to silence, or -Infinity. */
  silentSince: number;
}

const base = (): string => {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  return env?.BASE_URL ?? '/';
};

export class TrackDeck {
  /** True once every track of the mode is decoded and ready. */
  ready = false;
  /** True when a track failed to load: Music keeps its synthesised loops. */
  failed = false;
  private readonly decks = new Map<TrackId, Deck>();
  private loading = false;
  private disposed = false;

  constructor(private readonly mode: TrackMode) {}

  /** Fetch and decode the mode's tracks on `ctx` (once). */
  load(ctx: AudioContext, out: AudioNode): void {
    if (this.loading || this.disposed) return;
    this.loading = true;
    if (typeof fetch === 'undefined') {
      this.failed = true;
      return;
    }
    const ids = TRACKS_OF[this.mode];
    void Promise.all(
      ids.map(async (id) => {
        const res = await fetch(base() + FILES[id]);
        if (!res.ok) throw new Error(`${FILES[id]}: ${res.status}`);
        return ctx.decodeAudioData(await res.arrayBuffer());
      }),
    ).then(
      (buffers) => {
        if (this.disposed) return;
        ids.forEach((id, i) => {
          const gain = ctx.createGain();
          gain.gain.value = 0;
          gain.connect(out);
          this.decks.set(id, { buffer: buffers[i]!, gain, source: null, target: 0, silentSince: -Infinity });
        });
        this.ready = true;
      },
      (err: unknown) => {
        console.warn('Music tracks unavailable, using the synthesised score:', err);
        this.failed = true;
      },
    );
  }

  /** Fade toward `want` (all down while `ducked`), starting loops as they are needed. */
  sync(ctx: AudioContext, want: TrackId, ducked: boolean): void {
    if (!this.ready) return;
    const now = ctx.currentTime;
    for (const [id, deck] of this.decks) {
      const target = !ducked && id === want ? TRACK_GAIN : 0;
      if (deck.target === target) continue;
      // The battle theme builds from its start each new battle; the calm theme picks up where it was.
      if (target > 0 && (deck.source === null || (id === 'battle' && now - deck.silentSince > RESTART_AFTER))) this.restart(ctx, deck);
      if (target === 0) deck.silentSince = now;
      deck.target = target;
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setTargetAtTime(target, now, ducked ? 0.5 : FADE_TAU);
    }
  }

  /** A fresh loop of the deck's track from the top. */
  private restart(ctx: AudioContext, deck: Deck): void {
    if (deck.source !== null) {
      try {
        deck.source.stop();
      } catch {
        // Already stopped.
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = deck.buffer;
    src.loop = true;
    src.connect(deck.gain);
    src.start(ctx.currentTime + 0.05);
    deck.source = src;
  }

  dispose(): void {
    this.disposed = true;
    for (const deck of this.decks.values()) {
      try {
        deck.source?.stop();
      } catch {
        // Already stopped.
      }
    }
    this.decks.clear();
  }
}
