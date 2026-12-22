// The sim's modules import each other in a circle, so whichever loads first must not run code that needs
// one still loading (play-test round 17: the AI's Last Bell crashed that way). Each starts from nothing.

import { expect, it, vi } from 'vitest';

it.each([
  ['the AI', () => import('../../src/sim/ai/index')],
  ['the world', () => import('../../src/sim/World')],
  ['capture', () => import('../../src/sim/capture/index')],
  ["the AI's Last Bell", () => import('../../src/sim/ai/military/lastBell')],
  ['the Last Bell', () => import('../../src/sim/capture/lastBell')],
])('loads with %s first', async (_name, load) => {
  vi.resetModules();
  expect(Object.keys(await load()).length).toBeGreaterThan(0);
}, 60_000);
