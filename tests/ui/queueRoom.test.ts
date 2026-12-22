// The queue strips must never move the tiles under the pointer. They stand outside the flow of the dock (HUD review
// idea 2: at the building, or as a tab over the panel), and every kind of selection keeps one width for its first
// group (idea 1), so the first buttons stay in one place.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installFakeDom } from './fakeDom';

installFakeDom();
const { MAX_TILES, tileGrid } = await import('../../src/ui/SelectionPanel');

const read = (file: string): string => readFileSync(join(__dirname, '../../src/ui', file), 'utf8');
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The declarations of the rule in `file` whose selector list is exactly `selector` (whitespace ignored). */
function rule(file: string, selector: string): string {
  for (const m of read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (flat(m[1]!.replace(/\/\*[\s\S]*?\*\//g, '')) === flat(selector)) return flat(m[2]!);
  }
  throw new Error(`no rule ${selector}`);
}

const value = (decls: string, prop: string): string => new RegExp(`(?:^|; ?)${prop}: ([^;]+)(?:;|$)`).exec(decls)?.[1] ?? '';

describe('queue strip room', () => {
  it('keeps the strips out of the flow of the dock, and hides them while empty', () => {
    const tab = rule('queueCard.css', '.rw-bldpanel > .bp-queues');
    expect(value(tab, 'position')).toBe('absolute');
    expect(value(tab, 'bottom')).toBe('100%');
    expect(rule('queueCard.css', '.rw-bldpanel > .bp-queues:not(:has(.bp-qitem))')).toContain('display: none;');
    expect(rule('styles.css', '.bp-queues .bp-queue:empty')).toContain('display: none;');
  });

  it('gives the item in progress the first column and both rows', () => {
    const now = rule('styles.css', '.bp-queues .bp-qitem.bp-qnow');
    expect(value(now, 'height')).toBe('calc(var(--bp-q) * 2 + 3px)');
    expect(value(rule('styles.css', '.bp-queues .bp-queue'), 'grid-template')).toBe(`repeat(2, var(--bp-q)) / ${value(now, 'width')}`);
  });
});

describe('first group of the dock', () => {
  it('has one width for buildings, citizens and squads', () => {
    expect(value(rule('buildingDock.css', '.rw-bldpanel .rw-binfo'), 'width')).toBe('var(--dock-first)');
    expect(value(rule('imperial.css', '.rw-citizens .rw-tilecol'), 'min-width')).toBe('var(--dock-first)');
    expect(read('armyDock.css')).toContain('grid-template-columns: minmax(var(--dock-first), auto) 114px auto auto auto;');
  });

  it('holds the tiles of up to 18 squads, and never needs more than five rows', () => {
    const first = Number.parseInt(value(rule('imperial.css', '.rw-bottom'), '--dock-first'), 10);
    for (let n = 1; n <= MAX_TILES + 1; n++) {
      const { cols, size } = tileGrid(n);
      if (n <= 18) expect(cols * (size + 5) - 5).toBeLessThanOrEqual(first);
      expect(Math.ceil(n / cols)).toBeLessThanOrEqual(5);
    }
  });
});
