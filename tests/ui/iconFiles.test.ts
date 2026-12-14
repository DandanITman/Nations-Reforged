// Play-test round 15: the painted icons ship as WebP (.claude/icons-webp.py), the source PNGs live in
// art/icons-png and are not bundled. iconFile finds every icon by category and id.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconFile, iconKeyMap } from '../../src/ui/iconFiles';

const DIR = join(__dirname, '../../src/assets/icons');
const files = (ext: string): string[] =>
  readdirSync(DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(DIR, d.name)).filter((f) => f.endsWith(ext)).map((f) => `${d.name}/${f.slice(0, -ext.length)}`));

describe('icon files', () => {
  it('ships every icon as WebP and no PNG', () => {
    const webp = files('.webp');
    expect(webp.length).toBeGreaterThan(500);
    expect(files('.png')).toEqual([]);
    for (const key of webp) {
      const [category, id] = key.split('/') as [string, string];
      expect(iconFile(category, id), key).toMatch(new RegExp(`${key}\\.webp`));
    }
  });

  it('keeps the source PNG of every WebP in art/icons-png', () => {
    const art = join(__dirname, '../../art/icons-png');
    for (const key of files('.webp')) {
      const [category, id] = key.split('/') as [string, string];
      expect(readdirSync(join(art, category)), key).toContain(`${id}.png`);
    }
  });

  // Review of round 15: docs/ICON_PROMPTS.md says a repainted PNG only shows after the script; this is why.
  it('keeps the WebP over a PNG of the same icon in any order, and a PNG alone shows', () => {
    const webp = '../assets/icons/units/foo.webp';
    const png = '../assets/icons/units/foo.png';
    const fresh = '../assets/icons/units/bar.png';
    for (const files of [
      { [webp]: 'w', [png]: 'p', [fresh]: 'n' },
      { [png]: 'p', [fresh]: 'n', [webp]: 'w' },
    ]) {
      const map = iconKeyMap(files);
      expect(map.get('units/foo')).toBe('w');
      expect(map.get('units/bar')).toBe('n');
    }
  });

  it('has no file for an unknown icon', () => {
    expect(iconFile('units', 'no_such_unit')).toBeNull();
  });

  it('shares the siege ladder artwork while preserving dedicated portraits', () => {
    const ladder = '../assets/icons/units/eg_ladder_crew.webp';
    const japan = '../assets/icons/units/jp_ladder_crew.webp';
    const shared = iconKeyMap({ [ladder]: 'ladder' });
    for (const nation of ['jp', 'en', 'ro']) expect(shared.get(`units/${nation}_ladder_crew`)).toBe('ladder');
    for (const files of [{ [ladder]: 'ladder', [japan]: 'japan' }, { [japan]: 'japan', [ladder]: 'ladder' }]) {
      expect(iconKeyMap(files).get('units/jp_ladder_crew')).toBe('japan');
    }
    expect(shared.has('units/unknown_ladder_crew')).toBe(false);
  });
});
