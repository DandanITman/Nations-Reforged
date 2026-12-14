import { describe, expect, it } from 'vitest';
import { FOG_EXPLORED, FOG_RGB, FOG_UNEXPLORED, fogPixels } from '../../src/ui/minimapFog';
import { armyLabelOpacity } from '../../src/ui/ArmyLabels';

describe('minimap fog pixels', () => {
  it('clear where seen now, dim where explored, dark where never seen', () => {
    const visible = new Uint16Array([0, 2, 0, 1]);
    const explored = new Uint8Array([0, 1, 1, 1]);
    const out = new Uint8ClampedArray(16).fill(99);
    expect(fogPixels(visible, explored, 4, out)).toBe(true);
    const alpha = [out[3], out[7], out[11], out[15]];
    expect(alpha).toEqual([FOG_UNEXPLORED, 0, FOG_EXPLORED, 0]);
    expect([out[0], out[1], out[2]]).toEqual([...FOG_RGB]);
  });

  it('draw no fog without vision grids (the stub sees everything)', () => {
    const out = new Uint8ClampedArray(8).fill(7);
    expect(fogPixels(null, new Uint8Array(2), 2, out)).toBe(false);
    expect(fogPixels(new Uint16Array(2), null, 2, out)).toBe(false);
    expect([...out]).toEqual([7, 7, 7, 7, 7, 7, 7, 7]);
  });

  it('never write past the output', () => {
    const out = new Uint8ClampedArray(8);
    expect(fogPixels(new Uint16Array(10), new Uint8Array(10), 10, out)).toBe(true);
    expect(out[7]).toBe(FOG_UNEXPLORED);
  });
});

describe('army labels', () => {
  it('fade out in deep strategic zoom only', () => {
    expect(armyLabelOpacity(0)).toBe(1);
    expect(armyLabelOpacity(0.8)).toBe(1);
    expect(armyLabelOpacity(0.875)).toBeCloseTo(0.5);
    expect(armyLabelOpacity(1)).toBe(0);
  });
});
