// Tinted MONO marker sprites for the minimap (icon round, src/ui/minimapIcons.ts): the cache key, the null
// fallback without a DOM, and one build per icon, colour, size and halo with a 'source-in' tint.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HALO_DARK, HALO_NONE, HALO_PALE, HALO_WHITE, markerSprite, spriteKey, spriteSide } from '../../src/ui/minimapIcons';

interface FakeCtx {
  ops: string[];
  globalCompositeOperation: string;
  fillStyle: string;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: string;
  drawImage: () => void;
  fillRect: () => void;
}

function fakeDom(): { canvases: { width: number; height: number; ctx: FakeCtx }[] } {
  const canvases: { width: number; height: number; ctx: FakeCtx }[] = [];
  class FakeImage {
    src = '';
    complete = true;
    naturalWidth = 128;
  }
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', {
    createElement: () => {
      const ctx: FakeCtx = {
        ops: [],
        globalCompositeOperation: 'source-over',
        fillStyle: '',
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
        drawImage(): void {
          ctx.ops.push('draw');
        },
        fillRect(): void {
          ctx.ops.push(`fill:${ctx.globalCompositeOperation}:${ctx.fillStyle}`);
        },
      };
      const c = { width: 0, height: 0, ctx, getContext: () => ctx };
      canvases.push(c);
      return c;
    },
  });
  return { canvases };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('minimap marker sprites', () => {
  it('keys sprites by size, halo width and halo kind', () => {
    const keys = new Set([
      spriteKey(9, 1, HALO_DARK),
      spriteKey(18, 1, HALO_DARK),
      spriteKey(9, 2, HALO_DARK),
      spriteKey(9, 1, HALO_WHITE),
      spriteKey(9, 1, HALO_PALE),
      spriteKey(9, 1, HALO_NONE),
    ]);
    expect(keys.size).toBe(6);
    expect(spriteKey(9.2, 1, HALO_DARK)).toBe(spriteKey(9, 1, HALO_DARK));
    expect(spriteSide(9, 0, HALO_NONE)).toBe(9);
    expect(spriteSide(9, 1, HALO_DARK)).toBeGreaterThanOrEqual(11);
  });

  it('is null without a DOM, so the old canvas shape draws', () => {
    expect(markerSprite('markers', 'fort', '#ff0000', 9, 1, HALO_DARK)).toBeNull();
  });

  it('is null for a marker with no file', () => {
    fakeDom();
    expect(markerSprite('markers', 'no_such_marker', '#ff0000', 9)).toBeNull();
  });

  it('tints the silhouette with source-in, adds the halo and builds each sprite once', () => {
    const { canvases } = fakeDom();
    const a = markerSprite('markers', 'deposit_gold', '#ffc62a', 18, 2, HALO_DARK);
    expect(a).not.toBeNull();
    const built = canvases.length;
    // Body, halo silhouette and the composed sprite.
    expect(built).toBe(3);
    expect(canvases[0]!.ctx.ops).toContain('fill:source-in:#ffc62a');
    expect(canvases[1]!.ctx.ops).toContain('fill:source-in:rgba(8, 10, 14, 0.92)');
    expect(canvases[2]!.ctx.ops.filter((o) => o === 'draw')).toHaveLength(9);
    expect(a!.width).toBe(spriteSide(18, 2, HALO_DARK));
    // Cached: the same call builds nothing new, another colour does.
    expect(markerSprite('markers', 'deposit_gold', '#ffc62a', 18, 2, HALO_DARK)).toBe(a);
    expect(canvases.length).toBe(built);
    expect(markerSprite('markers', 'deposit_gold', '#ffffff', 18, 2, HALO_DARK)).not.toBe(a);
    expect(canvases.length).toBe(built + 3);
  });
});
