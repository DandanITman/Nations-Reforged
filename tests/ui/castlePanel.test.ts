// The Castle section of the building panel (play-test round 5): a finished tower shows its upgrade
// tiles with price and time in the tooltip, locked ones say why, a click sends the recorded command, a
// running upgrade shows its bar, and sites show no section.

import { describe, expect, it } from 'vitest';
import { MOUNTS, PIECE_UPGRADES } from '../../src/data/castle';
import { Selection } from '../../src/input/Selection';
import { stepForts } from '../../src/sim/forts';
import type { Building, Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');

function tower(w: World, owner: number, cityId: number): Building {
  const b = building(w, 'tower', owner, cityId, 100, 100);
  b.w = 5;
  b.d = 5;
  b.maxIntegrity = b.integrity = 1000;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 100, paid: {}, weapon: 'arrows', height: 6 };
  return b;
}

function panel(w: World, id: number, sent: Command[]): { root: FakeEl; p: InstanceType<typeof BuildingPanel> } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return { root, p };
}

const tileNamed = (root: FakeEl, name: string): FakeEl | undefined => root.find('rw-defbtn').find((t) => t.textContent.includes(name));

describe('castle section', () => {
  it('lets the player buy a ballista on a finished wall and warns before converting it into a gate', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const wall = building(w, 'wall', 0, c.id, 100, 100);
    wall.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 100, paid: {}, weapon: null, height: 3 };
    w.player(0).age = 2;
    w.player(0).resources.metal = 100;
    const sent: Command[] = [];
    const { root, p } = panel(w, wall.id, sent);
    const name = MOUNTS.ballista.names.japan;
    expect(tileNamed(root, MOUNTS.stoneThrower.names.japan)).toBeUndefined();
    tileNamed(root, name)!.dispatch('click');
    expect(sent).toEqual([{ kind: 'upgradePiece', player: 0, building: wall.id, upgrade: 'ballista' }]);
    w.issue(sent[0]!);
    w.step();
    stepForts(w, PIECE_UPGRADES.ballista.time);
    p.refresh();
    expect(tileNamed(root, name)!.title).toContain('Already mounted');
    expect(tileNamed(root, PIECE_UPGRADES.toGate.name)!.title).toContain('removes the mounted engine');
  });

  it('offers the age\'s tower upgrades with price and time, locks the rest with the reason, and sends the order', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const t = tower(w, 0, c.id);
    const ps = w.player(0);
    ps.age = 2;
    ps.resources.timber = 1000;
    ps.resources.metal = 1000;
    ps.resources.stone = 1000;
    const sent: Command[] = [];
    const { root } = panel(w, t.id, sent);
    const bolt = tileNamed(root, MOUNTS.ballista.names.japan);
    const stone = tileNamed(root, MOUNTS.stoneThrower.names.japan);
    const hoard = tileNamed(root, PIECE_UPGRADES.hoardings.name);
    expect(bolt).toBeDefined();
    expect(stone).toBeDefined();
    expect(hoard).toBeDefined();
    expect(bolt!.title).toMatch(/Timber/);
    expect(bolt!.title).toMatch(/25 s/);
    expect(bolt!.classList.contains('off')).toBe(false);
    expect(stone!.classList.contains('off')).toBe(true);
    expect(stone!.title).toMatch(/Needs the Medieval Age/);
    bolt!.dispatch('click');
    expect(sent).toEqual([{ kind: 'upgradePiece', player: 0, building: t.id, upgrade: 'ballista' }]);
  });

  it('shows the running upgrade with its seconds left, and no section on a site', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const t = tower(w, 0, c.id);
    w.player(0).age = 2;
    w.player(0).resources.timber = 1000;
    w.player(0).resources.metal = 1000;
    w.issue({ kind: 'upgradePiece', player: 0, building: t.id, upgrade: 'ballista' });
    w.step();
    stepForts(w, 5);
    const { root } = panel(w, t.id, []);
    expect(root.find('rw-bsection').some((s) => s.textContent.includes('Building') && /\d+ s/.test(s.textContent))).toBe(true);
    const site = tower(w, 0, c.id);
    site.state = 'site';
    const r2 = panel(w, site.id, []).root;
    expect(tileNamed(r2, MOUNTS.ballista.names.japan)).toBeUndefined();
  });
});
