// Play-test round 14: every file public/sfx/manifest.json lists exists and every id is known.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/audio/samples';

describe('sfx manifest', () => {
  const dir = join(__dirname, '..', 'public', 'sfx');
  const json: unknown = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));

  it('has no unknown ids or bad paths', () => {
    expect(parseManifest(json).problems).toEqual([]);
  });

  it('lists only files that exist', () => {
    for (const list of parseManifest(json).files.values()) for (const f of list) expect(existsSync(join(dir, f.file)), f.file).toBe(true);
  });
});
