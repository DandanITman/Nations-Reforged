// Objectives HUD in a small fake DOM (docs/TECH.md section 26.6): the card of every objective kind, the
// Explore, Bribe and Hire buttons (reasons, prices, hotkey), the hold bar under fog, the banners and the
// relic strip.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { ObjectiveKind } from '../../src/data/objectives';
import type { PlayerInfo } from '../../src/data/players';
import type { Cost } from '../../src/data/resources';
import { Selection } from '../../src/input/Selection';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, Command, Objective } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

// The sim's offer is a stub until the objectives sim lands: tests set it.
const offer = vi.hoisted(() => ({ value: null as { cost: Cost; problem: string | null } | null }));
vi.mock('../../src/sim/objectives', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/sim/objectives')>();
  return { ...real, objectiveOffer: () => offer.value };
});

const { ObjectiveHud } = await import('../../src/ui/objectives/ObjectiveHud');

// ---- A small fake DOM ----

class FakeEl {
  readonly tagName: string;
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  className = '';
  hidden = false;
  title = '';
  type = '';
  tabIndex = 0;
  src = '';
  alt = '';
  draggable = true;
  dataset: Record<string, string> = {};
  private text = '';
  private html = '';
  private readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  private readonly styles = new Map<string, string>();
  readonly style: Record<string, unknown>;

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    const map = this.styles;
    this.style = new Proxy({} as Record<string, unknown>, {
      get: (_t, k) => {
        if (k === 'setProperty') return (n: string, v: string) => map.set(n, v);
        if (k === 'removeProperty') return (n: string) => map.delete(n);
        return map.get(String(k)) ?? '';
      },
      set: (_t, k, v) => {
        map.set(String(k), String(v));
        return true;
      },
    });
  }

  get classList(): { toggle(c: string, on?: boolean): boolean; contains(c: string): boolean; add(c: string): void; remove(c: string): void } {
    const list = (): string[] => this.className.split(/\s+/).filter(Boolean);
    const set = (l: string[]): void => {
      this.className = l.join(' ');
    };
    return {
      toggle: (c, on) => {
        const l = list();
        const has = l.includes(c);
        const want = on ?? !has;
        if (want && !has) l.push(c);
        if (!want && has) l.splice(l.indexOf(c), 1);
        set(l);
        return want;
      },
      contains: (c) => list().includes(c),
      add: (c) => {
        const l = list();
        if (!l.includes(c)) l.push(c);
        set(l);
      },
      remove: (c) => set(list().filter((x) => x !== c)),
    };
  }

  get textContent(): string {
    return [this.text, ...this.children.map((c) => c.textContent)].filter((t) => t !== '').join(' ');
  }
  set textContent(v: string) {
    this.text = v;
    this.children = [];
  }
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(v: string) {
    this.html = v;
    this.children = [];
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get firstElementChild(): FakeEl | null {
    return this.children[0] ?? null;
  }
  get offsetWidth(): number {
    return 0;
  }
  append(...els: FakeEl[]): void {
    for (const e of els) {
      e.remove();
      e.parent = this;
      this.children.push(e);
    }
  }
  replaceChildren(...els: FakeEl[]): void {
    for (const c of this.children) c.parent = null;
    this.children = [];
    this.append(...els);
  }
  remove(): void {
    const p = this.parent;
    if (!p) return;
    p.children.splice(p.children.indexOf(this), 1);
    this.parent = null;
  }
  addEventListener(kind: string, f: (e: unknown) => void): void {
    const l = this.listeners.get(kind) ?? [];
    l.push(f);
    this.listeners.set(kind, l);
  }
  click(): void {
    for (const f of this.listeners.get('click') ?? []) f({ shiftKey: false, stopPropagation() {}, preventDefault() {} });
  }
  querySelector(sel: string): FakeEl | null {
    const m = /^:scope > \.(.+)$/.exec(sel);
    return m ? (this.children.find((c) => c.className.split(' ').includes(m[1]!)) ?? null) : null;
  }
  // Canvas bits the unit badges touch.
  width = 0;
  height = 0;
  getContext(): null {
    return null;
  }
  toDataURL(): string {
    return 'data:';
  }
  all(): FakeEl[] {
    const out: FakeEl[] = [];
    for (const c of this.children) out.push(c, ...c.all());
    return out;
  }
  find(cls: string): FakeEl[] {
    return this.all().filter((e) => e.className.split(' ').includes(cls));
  }
}

(globalThis as unknown as { document: unknown }).document = { createElement: (tag: string) => new FakeEl(tag) };

// ---- Fixtures ----

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Red', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];
const NEUTRAL = 2;

function obj(w: World, kind: ObjectiveKind, x: number, z: number, over: Partial<Objective> = {}): Objective {
  const o: Objective = {
    id: w.newObjectiveId(),
    kind,
    x,
    z,
    region: -1,
    owner: -1,
    building: -1,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
    ...over,
  };
  w.addObjective(o);
  return o;
}

function bld(w: World, type: BuildingTypeId, owner: number, x: number, z: number, over: Partial<Building> = {}): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 1000,
    maxIntegrity: 1000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
    ...over,
  };
  w.addBuilding(b);
  return b;
}

interface Rig {
  w: World;
  root: FakeEl;
  card: FakeEl;
  sel: Selection;
  issued: Command[];
  focus: ReturnType<typeof vi.fn>;
  hud: InstanceType<typeof ObjectiveHud>;
}

function rig(nation: PlayerInfo['nation'] = 'japan'): Rig {
  const w = new World(flatMap(400), {
    players: PLAYERS.map(p => p.id === 0 ? { ...p, nation } : p),
    seed: 3,
    rules: { map: 'nileValley', size: 'normal', startAge: 1, lastAge: 5, resources: 'normal', relicVictory: true, wonderVictory: true },
  });
  w.map.regions.push({ id: 0, name: 'West Vale', x: 100, z: 200 });
  vi.spyOn(w.vision, 'explored').mockReturnValue(true);
  vi.spyOn(w.vision, 'visible').mockReturnValue(true);
  const root = new FakeEl('div');
  const bottom = new FakeEl('div');
  bottom.className = 'rw-bottom';
  root.append(bottom);
  const sel = new Selection();
  const issued: Command[] = [];
  const focus = vi.fn();
  const hud = new ObjectiveHud(root as unknown as HTMLElement, {
    world: w,
    selection: sel,
    camera: { focus } as never,
    humanPlayer: 0,
    issue: (c) => issued.push(c),
  });
  const card = bottom.find('rw-objpanel')[0]!;
  return { w, root, card, sel, issued, focus, hud };
}

const flat = (e: FakeEl): string => e.textContent.replace(/\s+/g, ' ');

beforeEach(() => {
  offer.value = null;
});

// ---- Tests ----

describe('objective card', () => {
  it('builds and patches a card for every objective kind, then hides and disposes', () => {
    const { w, root, card, sel, hud } = rig();
    const hall = bld(w, 'town_hall', NEUTRAL, 200, 200);
    const cityId = w.newCityId();
    w.addCity({
      id: cityId,
      owner: NEUTRAL,
      name: 'Thebes',
      x: 200,
      z: 200,
      level: 1,
      capital: false,
      radius: 60,
      townHall: hall.id,
      region: 0,
      farmSlots: [],
      founded: 0,
      ...cityDefaults(),
    });
    const damB = bld(w, 'dam', NEUTRAL, 50, 50, { integrity: 3000, maxIntegrity: 4000 });
    const all = [
      obj(w, 'cityState', 200, 200, { owner: NEUTRAL, city: cityId, unit: 'en_longbowman', timer: 20 }),
      obj(w, 'neutralFort', 100, 100, { owner: NEUTRAL, capture: 0.4, capturer: 0 }),
      obj(w, 'signalTower', 110, 100, { owner: 1, sight: 150 }),
      obj(w, 'landmark', 120, 100),
      obj(w, 'ruins', 130, 100),
      obj(w, 'goldMine', 140, 100, { owner: 0 }),
      obj(w, 'dam', 50, 50, { owner: NEUTRAL, building: damB.id }),
      obj(w, 'mercenaryCamp', 160, 100, { timer: 30 }),
      obj(w, 'supplyDepot', 170, 100),
      obj(w, 'sacredGrove', 180, 100, { owner: 0, capture: 0.2, capturer: 1 }),
      obj(w, 'relicSite', 190, 100),
    ];
    w.addRelic({ id: w.newRelicId(), type: 'sun_disk', x: 190, z: 100, carrier: -1, temple: -1, owner: -1 });
    const texts = new Map<ObjectiveKind, string>();
    const heads = new Map<ObjectiveKind, string>();
    for (const o of all) {
      sel.objective = o.id;
      hud.update(0.016);
      hud.update(0.2);
      expect(card.hidden).toBe(false);
      texts.set(o.kind, flat(card));
      heads.set(o.kind, card.find('rw-bico-lg')[0]!.innerHTML);
    }
    expect(texts.get('cityState')).toContain('Thebes');
    expect(texts.get('cityState')).toContain('Next quest in 0:20');
    expect(texts.get('neutralFort')).toContain('40%, You');
    expect(texts.get('signalTower')).toContain('Vision 150 m around it');
    expect(texts.get('dam')).toContain('3000 / 4000');
    expect(texts.get('mercenaryCamp')).toContain('Ready in 0:30');
    expect(texts.get('sacredGrove')).toContain('Under attack');
    expect(texts.get('relicSite')).toContain('Sun Disk');
    // Icon round: the painted head icon per kind, the landmark at stage 1 (nobody holds it), the relic at its site.
    for (const o of all) expect(heads.get(o.kind)).toContain('rw-picon');
    expect(heads.get('dam')).toContain('dam.webp');
    expect(heads.get('landmark')).toContain('landmark_1.webp');
    expect(heads.get('relicSite')).toContain('sun_disk.webp');
    sel.objective = -1;
    hud.update(0.016);
    expect(card.hidden).toBe(true);
    hud.dispose();
    expect(root.find('rw-obj-top')).toHaveLength(0);
    expect(root.find('rw-objpanel')).toHaveLength(0);
  });

  it('greys Explore with one reason line, lights it on a refused click, then sends a scout', () => {
    const { w, card, sel, issued, hud } = rig();
    const ruins = obj(w, 'ruins', 130, 100);
    sel.objective = ruins.id;
    hud.update(0.2);
    const btn = card.find('rw-obj-btn')[0]!;
    const reason = card.find('rw-obj-reason')[0]!;
    const note = card.find('rw-obj-note')[0]!;
    expect(btn.classList.contains('off')).toBe(true);
    expect(reason.hidden).toBe(false);
    expect(reason.textContent).toContain('no scout');
    btn.click();
    expect(issued).toHaveLength(0);
    // The reason is not said twice: the line lights up and the note stays hidden.
    expect(reason.classList.contains('deny')).toBe(true);
    expect(note.hidden).toBe(true);
    hud.update(3);
    expect(reason.classList.contains('deny')).toBe(false);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 150, z: 150 }, 0);
    hud.update(0.2);
    expect(btn.classList.contains('off')).toBe(false);
    btn.click();
    expect(issued).toEqual([{ kind: 'exploreRuin', squadIds: [scout.id], objective: ruins.id }]);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Scout on its way');
    // Hotkey Z presses it too.
    expect(sel.ui.runHotkey('KeyZ', false)).toBe(true);
    expect(issued).toHaveLength(2);
  });

  it('combines a city with its own hall and keeps capture, focus and Bribe available across selection changes', () => {
    const { w, card, sel, issued, focus, hud } = rig();
    const id = w.newCityId();
    const hall = bld(w, 'town_hall', NEUTRAL, 200, 200, { city: id });
    w.addCity({
      id, owner: NEUTRAL, name: 'Merv', x: 200, z: 200, level: 2, capital: false, radius: 60,
      townHall: hall.id, region: 0, farmSlots: [], founded: 0, ...cityDefaults(),
      freeCity: { specialty: 'timber', level: 2, protector: -1, embassies: [], deliveries: 0, nextTax: 15 },
    });
    const site = obj(w, 'cityState', 200, 200, { owner: NEUTRAL, city: id, building: hall.id, unit: 'jp_samurai' });
    offer.value = { cost: { wealth: 300 }, problem: null };
    w.player(0).resources.wealth = 500;

    sel.selectObjective(site.id);
    hud.update(0.2);
    expect(card.find('rw-obj-holder')).toHaveLength(1);
    expect(card.classList.contains('rw-city-pair')).toBe(false);
    sel.selectObjective(site.id, hall.id);
    hud.update(0.016);
    expect(card.classList.contains('rw-city-pair')).toBe(true);
    expect(card.find('rw-obj-holder')).toHaveLength(0);
    expect(card.find('rw-obj-capture')).toHaveLength(1);
    expect(card.find('rw-caravan')).toHaveLength(1);
    expect(card.find('rw-treaty')).toHaveLength(0);
    expect(flat(card.find('rw-obj-unit')[0]!)).toContain('Samurai');
    card.find('rw-obj-name')[0]!.click();
    expect(focus).toHaveBeenCalledWith(200, 200);
    expect(sel.ui.runHotkey('KeyZ', false)).toBe(true);
    expect(issued).toEqual([{ kind: 'bribe', player: 0, objective: site.id }]);
    card.find('rw-x')[0]!.click();
    expect(sel.building).toBe(hall.id);
    expect(sel.objective).toBe(-1);
    expect(sel.ui.runHotkey('KeyZ', false)).toBe(false);
    expect(card.hidden).toBe(true);
  });

  it('keeps square diplomacy and caravan commands separate from prices, status and confirmation text', () => {
    const { w, card, sel, issued, hud } = rig('persians');
    const id = w.newCityId();
    const hall = bld(w, 'town_hall', NEUTRAL, 200, 200, { city: id });
    w.addCity({
      id, owner: NEUTRAL, name: 'Merv', x: 200, z: 200, level: 2, capital: false, radius: 60,
      townHall: hall.id, region: 0, farmSlots: [], founded: 0, ...cityDefaults(),
      freeCity: { specialty: 'timber', level: 2, protector: -1, embassies: [], deliveries: 0, nextTax: 15 },
    });
    const site = obj(w, 'cityState', 200, 200, { owner: NEUTRAL, city: id, building: hall.id });
    w.player(0).resources.wealth = 500;
    sel.selectObjective(site.id, hall.id);
    hud.update(0.2);
    const treaties = card.find('rw-treaty');
    expect(treaties).toHaveLength(3);
    const buttons = [...treaties, ...card.find('rw-caravan')];
    expect(buttons).toHaveLength(4);
    for (const b of buttons) {
      expect(b.classList.contains('rw-ibtn')).toBe(true);
      expect(b.find('rw-ibtn-ico')[0]!.innerHTML).toContain('rw-picon');
      expect(b.find('rw-cost')).toHaveLength(0);
      expect(b.parent!.tagName).toBe('LABEL');
      expect(b.parent!.find('rw-command-caption')).toHaveLength(1);
    }
    expect(flat(treaties[0]!.parent!)).toContain('50');
    expect(treaties[1]!.classList.contains('off')).toBe(true);
    treaties[0]!.click();
    expect(issued.pop()).toMatchObject({ kind: 'freeCity', policy: 'embassy', objective: site.id });
    w.getCity(id)!.freeCity!.embassies.push(0);
    hud.update(0.2);
    expect(card.find('rw-treaty')[0]!.classList.contains('active')).toBe(true);
    expect(card.find('rw-treaty')[1]!.classList.contains('off')).toBe(false);
    w.getCity(id)!.owner = hall.owner = site.owner = 0;
    hud.update(0.2);
    const liberate = card.find('rw-treaty')[0]!;
    liberate.click();
    expect(issued).toHaveLength(0);
    expect(flat(liberate.parent!)).toContain('Confirm liberation');
    expect(liberate.find('rw-ibtn-ico')).toHaveLength(1);
    liberate.click();
    expect(issued).toEqual([{ kind: 'freeCity', player: 0, policy: 'liberate', objective: site.id }]);
  });

  it('prices Bribe from the sim offer, greys it for a shortfall and follows a new price', () => {
    const { w, card, sel, issued, hud } = rig();
    const cs = obj(w, 'cityState', 200, 200, { owner: NEUTRAL });
    w.player(0).resources.wealth = 100;
    offer.value = { cost: { wealth: 300 }, problem: null };
    sel.objective = cs.id;
    hud.update(0.2);
    const btn = card.find('rw-obj-btn')[0]!;
    expect(btn.classList.contains('rw-ibtn')).toBe(true);
    const price = card.find('rw-obj-price')[0]!;
    expect(btn.find('rw-cost')).toHaveLength(0);
    expect(flat(price)).toContain('300');
    expect(btn.classList.contains('off')).toBe(true);
    expect(flat(card.find('rw-obj-reason')[0]!)).toBe('Need 200 more Wealth');
    w.player(0).resources.wealth = 1000;
    offer.value = { cost: { wealth: 450 }, problem: null };
    hud.update(0.2);
    expect(flat(price)).toContain('450');
    expect(btn.classList.contains('off')).toBe(false);
    btn.click();
    expect(issued).toEqual([{ kind: 'bribe', player: 0, objective: cs.id }]);
    offer.value = { cost: { wealth: 450 }, problem: 'Enemy squads stand in its square' };
    hud.update(0.2);
    expect(btn.classList.contains('off')).toBe(true);
    expect(flat(card.find('rw-obj-reason')[0]!)).toBe('Enemy squads stand in its square');
  });

  it('hides who takes an objective out of sight, and shows it in sight', () => {
    const { w, card, sel, hud } = rig();
    const fort = obj(w, 'neutralFort', 100, 100, { owner: NEUTRAL, capture: 0.5, capturer: 1 });
    vi.mocked(w.vision.visible).mockReturnValue(false);
    sel.objective = fort.id;
    hud.update(0.2);
    const box = card.find('rw-obj-capture')[0]!;
    expect(box.hidden).toBe(true);
    vi.mocked(w.vision.visible).mockReturnValue(true);
    hud.update(0.2);
    expect(box.hidden).toBe(false);
    expect(flat(box)).toContain('50%, Red');
  });
});

describe('banners and relic strip', () => {
  it('keeps banners when the sim replaces a countdown object, rebuilds on a state change, and jumps on click', () => {
    const { w, root, focus, hud } = rig();
    const wonder = bld(w, 'wonder', 1, 320, 320, { variant: 'westminster' });
    w.countdowns.push({ kind: 'wonder', player: 1, endsAt: 900, building: wonder.id });
    const raid = { id: w.newEventId(), kind: 'raiders' as const, target: 0, x: 100, z: 200, announceAt: 0, startAt: 40, state: 'announced' as const };
    w.mapEvents.push(raid);
    hud.update(0.2);
    let banners = root.find('rw-obj-banner');
    expect(banners).toHaveLength(2);
    const first = banners[0]!;
    expect(flat(first)).toContain("Red's Palace of Westminster stands: they win in 15:00");
    expect(first.find('rw-obj-banner-ico')[0]!.innerHTML).toContain('countdown.webp');
    expect(banners[1]!.find('rw-obj-banner-ico')).toHaveLength(0);
    // A fresh object for the same countdown keeps the banner and reads the new end time.
    w.countdowns[0] = { kind: 'wonder', player: 1, endsAt: 600, building: wonder.id };
    hud.update(0.2);
    banners = root.find('rw-obj-banner');
    expect(banners[0]).toBe(first);
    expect(flat(first)).toContain('they win in 10:00');
    first.click();
    expect(focus).toHaveBeenCalledWith(320, 320);
    // The raid starts: its banner is rebuilt in the new state.
    w.mapEvents[0] = { ...raid, state: 'active' };
    w.time = 41;
    hud.update(0.2);
    banners = root.find('rw-obj-banner');
    expect(banners).toHaveLength(2);
    expect(flat(banners[1]!)).toContain('Raiders are in your land');
    w.countdowns.length = 0;
    w.mapEvents[0]!.state = 'over';
    hud.update(0.2);
    expect(root.find('rw-obj-banner')).toHaveLength(0);
  });

  it('shows one dot per relic in its holder state and counts your housed relics', () => {
    const { w, root, hud } = rig();
    const temple = bld(w, 'temple', 0, 300, 300);
    w.addRelic({ id: w.newRelicId(), type: 'sun_disk', x: 10, z: 10, carrier: -1, temple: -1, owner: -1 });
    w.addRelic({ id: w.newRelicId(), type: 'star_chart', x: 0, z: 0, carrier: -1, temple: temple.id, owner: 0 });
    hud.update(0.2);
    const strip = root.find('rw-obj-relics')[0]!;
    expect(strip.hidden).toBe(false);
    const dots = root.find('rw-obj-relic');
    expect(dots.map((d) => d.className)).toEqual(['rw-obj-relic ground', 'rw-obj-relic housed']);
    expect(dots[1]!.title).toContain('Star Chart: in your temple');
    expect(dots[0]!.innerHTML).toContain('sun_disk.webp');
    expect(dots[1]!.innerHTML).toContain('star_chart.webp');
    expect(root.find('rw-obj-relics-ico')[0]!.innerHTML).toContain('relic.webp');
    expect(flat(root.find('rw-obj-relics-count')[0]!)).toBe('1 / 2');
  });
});
