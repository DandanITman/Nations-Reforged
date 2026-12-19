// Review of play-test round 15: the building panel is centred on its content width, so a queue strip that grows on
// the first click moves the tiles under the cursor. An empty strip keeps the room of the first card (.bp-qnow).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(join(__dirname, '../../src/ui/styles.css'), 'utf8');

/** The declarations of the rule whose selector list is exactly `selector` (whitespace ignored). */
function rule(selector: string): string {
  const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
  for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = flat(m[1]!.replace(/\/\*[\s\S]*?\*\//g, ''));
    if (sel === flat(selector)) return flat(m[2]!);
  }
  throw new Error(`no rule ${selector}`);
}

const width = (decls: string, prop: string): string => new RegExp(`(?:^|; )${prop}: ([^;]+);`).exec(decls)?.[1] ?? '';

describe('queue strip room', () => {
  it('reserves a square active tile in an empty unit strip and a lone research strip', () => {
    const active = rule('.rw-bldpanel .bp-qitem.bp-qnow');
    const card = width(active, 'width');
    expect(card).toBe('calc(var(--bp-q) * 2 + 3px)');
    expect(width(active, 'height')).toBe(card);
    expect(width(rule('.rw-bldpanel .bp-tqueue, .rw-bldpanel .bp-rqueue:only-child'), 'min-width')).toBe(card);
  });

  it('hides an empty research strip beside a unit strip', () => {
    expect(rule('.rw-bldpanel .bp-rqueue:empty:not(:only-child)')).toContain('display: none;');
  });
});
