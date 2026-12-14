// The Forge panel (play-test round 10b): the shared tiers in the first rows, then a second row under the
// nation's crest with that nation's own Forge techs (TechDef.nation), never another nation's. No nation
// has its own Forge techs yet, so this test adds one per nation to the tech list. Also the Forge's name
// per nation in the build menu and the panel header.

import { describe, expect, it, vi } from 'vitest';
import type { TechDef } from '../../src/data/techs';

const NATION_TECHS: TechDef[] = [
  { id: 'test_tamahagane', track: null, level: 0, name: 'Tamahagane Steel', effect: 'Test.', minAge: 2, cost: { metal: 10 }, time: 10, at: 'forge', requires: null, nation: 'japan' },
  { id: 'test_longbow_yew', track: null, level: 0, name: 'Yew Staves', effect: 'Test.', minAge: 2, cost: { metal: 10 }, time: 10, at: 'forge', requires: null, nation: 'england' },
];

vi.mock('../../src/data/techs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/data/techs')>();
  const TECHS = [...real.TECHS, ...NATION_TECHS];
  const byId = new Map(TECHS.map((t) => [t.id, t]));
  return {
    ...real,
    TECHS,
    getTech: (id: string) => byId.get(id),
    siteTechs: (site: string, nation: string, own: boolean) =>
      TECHS.filter((x) => x.at === site && x.track === null && (own ? x.nation === nation : x.nation === undefined)),
  };
});

const { FORGE_TECHS } = await import('../../src/data/techs');
const { Selection } = await import('../../src/input/Selection');
const { researchProblem } = await import('../../src/sim/economy/research');
const { building, city, world } = await import('./armyFixtures');
const { asHtml, FakeEl, installFakeDom } = await import('./fakeDom');
installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { buildLabel, BUILD_ORDER, BUILD_KEYS } = await import('../../src/ui/BuildMenu');

type FakeElT = InstanceType<typeof FakeEl>;

function panel(w: ReturnType<typeof world>, id: number): FakeElT {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {}, toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return root;
}

const names = (root: FakeElT): string[] => root.find('rw-rbtn').map((e) => e.textContent);

describe('Forge panel', () => {
  it('lists the shared tiers, then the nation row under its crest with only its own techs', () => {
    const w = world();
    w.player(0).age = 2;
    const c = city(w, 0, 'Edo', 60, 60, true);
    const f = building(w, 'forge', 0, c.id, 80, 80);
    const root = panel(w, f.id);
    const tiles = names(root);
    for (const t of FORGE_TECHS) expect(tiles.some((x) => x.includes(t.name))).toBe(true);
    // Player 0 is Japan: its own tech is there after the shared ones, England's is not.
    const crest = root.find('bp-crest-row');
    expect(crest).toHaveLength(1);
    expect(crest[0]!.textContent).toContain('Japan');
    expect(crest[0]!.textContent).toContain('Kaji-ba');
    const own = tiles.findIndex((x) => x.includes('Tamahagane Steel'));
    expect(own).toBeGreaterThanOrEqual(FORGE_TECHS.length);
    expect(tiles.some((x) => x.includes('Yew Staves'))).toBe(false);
    // The header shows the nation's name for the Forge.
    expect(root.textContent).toContain('Kaji-ba');
  });

  it('a nation tech is refused at another nation\'s Forge', () => {
    const w = world();
    w.player(0).age = 2;
    w.player(1).age = 2;
    const c0 = city(w, 0, 'Edo', 60, 60, true);
    const c1 = city(w, 1, 'York', 240, 240, true);
    const f0 = building(w, 'forge', 0, c0.id, 80, 80);
    const f1 = building(w, 'forge', 1, c1.id, 220, 220);
    expect(researchProblem(w, f0, 'test_tamahagane')).toBe('');
    expect(researchProblem(w, f1, 'test_tamahagane')).toBe('Not for this nation');
    expect(researchProblem(w, f1, 'test_longbow_yew')).toBe('');
  });

  it('is in the build menu under the nation\'s name, with no key (the free keys belong to other panels)', () => {
    expect(BUILD_ORDER).toContain('forge');
    expect(BUILD_KEYS.get('forge')).toBeUndefined();
    expect(BUILD_KEYS.get('barracks')).toBe('KeyJ');
    expect(buildLabel('forge', 'japan')).toBe('Kaji-ba');
    expect(buildLabel('forge', 'egypt')).toBe('Armoury');
    expect(buildLabel('forge', 'england')).toBe('Smithy');
    expect(buildLabel('forge', 'rome')).toBe('Fabrica');
  });
});
