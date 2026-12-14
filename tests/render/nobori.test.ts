import { expect, it } from 'vitest';
import { Mesher, TWO_SIDED } from '../../src/render/buildings/kit/Mesher';
import { banner } from '../../src/render/buildings/kit/parts';
import { COMMON, styleOf } from '../../src/render/buildings/kit/style';

// Ancient Town Hall gate. A separate crest can intersect the cloth even when both
// sample the same wind function, because the GPU interpolates between different vertices.
it.each([-1, 1] as const)('weaves the nobori crest into both cloth faces (direction %i)', (dir) => {
  const m = new Mesher();
  m.jitter = 0;
  const w = 1.1, h = 4.2;
  banner(m, styleOf('japan', 1), 0, 0, 0, 8.5, w, h, 'nobori', dir);
  const { geometry } = m.build();
  const pos = geometry.getAttribute('position');
  const info = geometry.getAttribute('bInfo');
  const color = geometry.getAttribute('color');
  const normal = geometry.getAttribute('normal');
  // Include the wind weight in the edge identity so a seam cannot split in motion.
  const vertex = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i), info.getZ(i)].join(',');

  for (const side of [-1, 1]) {
    const field = new Set<string>();
    const crest = new Set<string>();
    let area = 0, white = 0, stripe = 0;
    for (let i = 0; i < pos.count; i += 3) {
      if (info.getY(i) !== TWO_SIDED || normal.getZ(i) !== side) continue;
      const dx = (k: number) => pos.getX(i + k) - pos.getX(i);
      const dy = (k: number) => pos.getY(i + k) - pos.getY(i);
      const triangle = Math.abs(dx(1) * dy(2) - dx(2) * dy(1)) / 2;
      area += triangle;
      const diamond = color.getX(i) === Math.fround(COMMON.canvas[0]);
      if (diamond) white += triangle;
      else if (!info.getX(i)) stripe += triangle;
      for (let k = 0; k < 3; k++) {
        const edge = [vertex(i + k), vertex(i + (k + 1) % 3)].sort().join('|');
        if (info.getX(i)) field.add(edge);
        else if (diamond) {
          expect(info.getZ(i + k)).toBeGreaterThan(0);
          // Cancel internal triangle edges, leaving the outlines of both diamonds.
          if (!crest.delete(edge)) crest.add(edge);
        }
      }
    }
    const r = w * 0.31;
    expect(white).toBeCloseTo(2 * (r ** 2 + (r * 0.47) ** 2), 5);
    expect(crest.size).toBeGreaterThanOrEqual(8);
    for (const edge of crest) expect(field.has(edge), edge).toBe(true);
    expect(stripe).toBeGreaterThan(0);
    expect(area).toBeCloseTo((w - 0.06) * h, 5);
  }
  geometry.dispose();
});
