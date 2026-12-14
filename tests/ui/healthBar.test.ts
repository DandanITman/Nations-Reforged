// Squad health bars (play-test round 13): the colour mapping, the show rule, the tooltip line, and the
// squad cards drawing the bar and "Health hp / max" from squadHealth() (the contract stub for now).

import { describe, expect, it } from 'vitest';
import { squadHealth } from '../../src/sim/combat/health';
import {
  HEALTH_BAD,
  HEALTH_GOOD,
  HEALTH_WARN,
  healthBarShown,
  healthColor,
  healthCss,
  healthLine,
} from '../../src/ui/healthBar';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';
import { Selection } from '../../src/input/Selection';

installFakeDom();
const { SelectionPanel } = await import('../../src/ui/SelectionPanel');

const red = (c: number): number => (c >> 16) & 255;
const green = (c: number): number => (c >> 8) & 255;

describe('health bar colour', () => {
  it('is green near full, yellow at half and red near empty', () => {
    expect(healthColor(1)).toBe(HEALTH_GOOD);
    expect(healthColor(0.9)).toBe(HEALTH_GOOD);
    expect(healthColor(0.5)).toBe(HEALTH_WARN);
    expect(healthColor(0.1)).toBe(HEALTH_BAD);
    expect(healthColor(0)).toBe(HEALTH_BAD);
  });

  it('blends smoothly between the stops and clamps out of range shares', () => {
    const c = healthColor(0.7);
    expect(c).not.toBe(HEALTH_GOOD);
    expect(c).not.toBe(HEALTH_WARN);
    // Between yellow and green: red falls and green stays high as health rises.
    expect(red(healthColor(0.8))).toBeLessThan(red(healthColor(0.6)));
    // Between red and yellow: green rises with health.
    expect(green(healthColor(0.4))).toBeGreaterThan(green(healthColor(0.2)));
    expect(healthColor(1.5)).toBe(HEALTH_GOOD);
    expect(healthColor(-1)).toBe(HEALTH_BAD);
    expect(healthColor(Number.NaN)).toBe(HEALTH_BAD);
    expect(healthCss(1)).toBe('#5fca6a');
  });
});

describe('health bar show rule', () => {
  it('shows only for a selected squad, hurt or not, never for a dead one', () => {
    expect(healthBarShown(1, false)).toBe(false);
    expect(healthBarShown(0.6, false)).toBe(false);
    expect(healthBarShown(1, true)).toBe(true);
    expect(healthBarShown(0.3, true)).toBe(true);
    expect(healthBarShown(0, true)).toBe(false);
  });

  it('words the tooltip line in whole numbers', () => {
    expect(healthLine(34.2, 40)).toBe('Health 35 / 40');
    expect(healthLine(0.2, 40)).toBe('Health 1 / 40');
    expect(healthLine(55, 40)).toBe('Health 40 / 40');
  });
});

describe('squad card health', () => {
  it('fills the bar by squadHealth share, colours it and puts hp / max in the tooltip', () => {
    const w = world();
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const root = new FakeEl('div');
    const selection = new Selection();
    const panel = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select([sq.id]);
    panel.sync();
    let tile = root.find('rw-tile')[0]!;
    let fill = tile.find('rw-tile-fill')[0]!;
    const full = squadHealth(sq);
    expect(fill.style.width).toBe('100%');
    expect(fill.style.background).toBe(healthCss(1));
    expect(tile.title).toContain(`Health ${full.max} / ${full.max}`);

    // Lose half the men: the stub pool halves.
    const half = Math.floor(sq.soldiers.length / 2);
    for (let i = 0; i < half; i++) sq.soldiers[i]!.alive = false;
    panel.refresh();
    tile = root.find('rw-tile')[0]!;
    fill = tile.find('rw-tile-fill')[0]!;
    const h = squadHealth(sq);
    expect(h.share).toBeLessThan(1);
    expect(fill.style.width).toBe(`${Math.min(100, h.share * 100)}%`);
    expect(fill.style.background).toBe(healthCss(h.share));
    expect(tile.title).toContain(healthLine(h.hp, h.max));
    // The health line sits under the soldiers line.
    const lines = tile.title.split('\n');
    expect(lines[1]).toContain('soldiers');
    expect(lines[2]).toBe(healthLine(h.hp, h.max));
  });
});
