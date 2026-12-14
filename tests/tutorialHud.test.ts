// Tutorial card and lesson list in a small fake DOM (docs/TECH.md section 29): the step card with Next and
// Skip, "Well done" between steps, the finish card with Back to Menu, the ring on the map and the outline
// around a UI element, and the lesson list starting a lesson with its options.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_SIDE } from '../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { setupSkirmish } from '../src/game/skirmish';
import { Selection } from '../src/input/Selection';
import type { RTSCamera } from '../src/render/camera/RTSCamera';
import { flipCity } from '../src/sim/capture';
import { generateMap } from '../src/sim/map/generate';
import { setupObjectives } from '../src/sim/objectives';
import { razeBuilding } from '../src/sim/structures';
import type { Command } from '../src/sim/types';
import { World } from '../src/sim/World';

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
  dataset: Record<string, string> = {};
  /** Screen box for getBoundingClientRect. */
  box = { left: 0, top: 0, width: 0, height: 0 };
  private text = '';
  private html = '';
  private readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  readonly style: Record<string, string> = {};

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get classList(): { toggle(c: string, on?: boolean): boolean; contains(c: string): boolean; add(c: string): void; remove(c: string): void } {
    const list = (): string[] => this.className.split(/\s+/).filter(Boolean);
    const set = (l: string[]): void => {
      this.className = l.join(' ');
    };
    return {
      toggle: (c, on) => {
        const l = list();
        const want = on ?? !l.includes(c);
        set(want ? [...l.filter((x) => x !== c), c] : l.filter((x) => x !== c));
        return want;
      },
      contains: (c) => list().includes(c),
      add: (c) => set([...list().filter((x) => x !== c), c]),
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
  get offsetWidth(): number {
    return 0;
  }
  get isConnected(): boolean {
    let e: FakeEl | null = this;
    while (e.parent !== null) e = e.parent;
    return e === root;
  }
  /** Hidden itself or under a hidden parent. */
  get shown(): boolean {
    for (let e: FakeEl | null = this; e !== null; e = e.parent) if (e.hidden) return false;
    return true;
  }
  getClientRects(): unknown[] {
    return this.shown && this.isConnected ? [this.box] : [];
  }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.box;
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
    for (const f of this.listeners.get('click') ?? []) f({ stopPropagation() {}, preventDefault() {} });
  }
  all(): FakeEl[] {
    const out: FakeEl[] = [];
    for (const c of this.children) out.push(c, ...c.all());
    return out;
  }
  /** `.class` or `.class[data-key]`. */
  querySelectorAll(sel: string): FakeEl[] {
    const m = /^\.([\w-]+)(?:\[data-([\w-]+)\])?$/.exec(sel);
    if (m === null) throw new Error(`Unsupported selector ${sel}`);
    return this.all().filter((e) => e.className.split(' ').includes(m[1]!) && (m[2] === undefined || e.dataset[m[2]] !== undefined));
  }
  find(cls: string): FakeEl[] {
    return this.all().filter((e) => e.className.split(' ').includes(cls));
  }
  one(cls: string): FakeEl {
    const e = this.find(cls)[0];
    if (e === undefined) throw new Error(`No .${cls}`);
    return e;
  }
}

const root = new FakeEl('div');
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.document = { createElement: (tag: string) => new FakeEl(tag) };
g.HTMLElement = FakeEl;
g.window = { innerWidth: 1280, innerHeight: 720 };
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
};

const { TutorialHud, setupTutorial, tutorialOptions, tutorialSetupOf } = await import('../src/tutorial');
const { tutorialMenu } = await import('../src/tutorial/menu');

// ---- Fixtures ----

function tutorialWorld(options: GameOptions): World {
  const rules = options.rules!;
  const lobby = options.players!;
  const map = generateMap(options.seed, { width: MAP_SIDE[rules.size], depth: MAP_SIDE[rules.size], kind: rules.map, players: lobby.length });
  const players: PlayerInfo[] = [...lobby, { id: lobby.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
  const world = new World(map, { players, seed: options.seed, rules });
  world.recorder = [];
  setupSkirmish(world);
  setupObjectives(world);
  return world;
}

/** A fresh HUD on a fresh match of tutorial `id`. */
function hudFor(id: string, onExit?: () => void) {
  const world = tutorialWorld(tutorialOptions(id));
  setupTutorial(world, id);
  const s = tutorialSetupOf(world)!;
  const hall = world.getBuilding(s.hall)!;
  const cam = new THREE.PerspectiveCamera(50, 1280 / 720, 1, 2000);
  const target = new THREE.Vector3(hall.x, world.groundY(hall.x, hall.z), hall.z);
  cam.position.set(hall.x, target.y + 90, hall.z + 70);
  cam.lookAt(target);
  cam.updateMatrixWorld();
  const camera = { camera: cam, target, yaw: Math.PI } as unknown as RTSCamera;
  const selection = new Selection();
  const issued: Command[] = [];
  const hud = new TutorialHud(root as unknown as HTMLElement, id, {
    world,
    selection,
    camera,
    humanPlayer: 0,
    issue: (cmd) => {
      issued.push(cmd);
      world.issue(cmd);
    },
    onExit,
  });
  return { hud, world, s, selection, camera, target, issued };
}

const card = (): FakeEl => root.one('rw-tut');
const button = (label: string): FakeEl => card().find('rw-tut-btn').find((b) => b.textContent === label)!;

beforeEach(() => {
  root.replaceChildren();
  store.clear();
});

describe('tutorial card', () => {
  it('shows the step with Next on read-only steps, then the next step', () => {
    const { hud } = hudFor('command');
    hud.update(0.016);
    expect(card().one('rw-tut-name').textContent).toBe('Tutorial: Command');
    expect(card().one('rw-tut-count').textContent).toBe('Step 1 of 8');
    expect(card().one('rw-tut-title').textContent).toBe('Welcome, commander');
    expect(button('Next').hidden).toBe(false);
    expect(button('Skip tutorial').hidden).toBe(false);
    button('Next').click();
    expect(card().one('rw-tut-count').textContent).toBe('Step 2 of 8');
    expect(card().one('rw-tut-title').textContent).toBe('Move the camera');
    expect(button('Next').hidden).toBe(true);
    hud.dispose();
    expect(root.find('rw-tut')).toHaveLength(0);
    expect(root.find('rw-tut-ring')).toHaveLength(0);
  });

  it('says Well done when a step completes, then shows the next one', () => {
    const { hud, target } = hudFor('command');
    button('Next').click();
    target.x += 30;
    hud.update(0.25);
    expect(card().one('rw-tut-well').hidden).toBe(false);
    expect(card().one('rw-tut-title').hidden).toBe(true);
    for (let i = 0; i < 10; i++) hud.update(0.2);
    expect(card().one('rw-tut-well').hidden).toBe(true);
    expect(card().one('rw-tut-title').textContent).toBe('Select a squad');
    // The select step rings the squads on the map.
    hud.update(0.25);
    const ring = root.one('rw-tut-ring');
    expect(ring.hidden).toBe(false);
    expect(ring.style.transform).toMatch(/^translate\(-?\d+px, -?\d+px\)$/);
    expect(Number.parseInt(ring.style.width!, 10)).toBeGreaterThan(0);
  });

  it('points at a map spot off screen with an arrow at the edge', () => {
    const { hud, target, camera } = hudFor('command');
    button('Next').click();
    target.x += 30;
    for (let i = 0; i < 10; i++) hud.update(0.2);
    // Look far away: the squads are off screen.
    const cam = (camera as unknown as { camera: THREE.PerspectiveCamera }).camera;
    cam.position.set(target.x + 400, 90, target.z + 470);
    cam.lookAt(target.x + 400, 0, target.z + 400);
    cam.updateMatrixWorld();
    target.set(target.x + 400, 0, target.z + 400);
    hud.update(0.25);
    expect(root.one('rw-tut-ring').hidden).toBe(true);
    const arrow = root.one('rw-tut-arrow');
    expect(arrow.hidden).toBe(false);
    expect(arrow.style.transform).toMatch(/rotate\(-?\d+deg\)$/);
  });

  it('outlines the UI element a step needs', () => {
    const { hud, selection, s } = hudFor('conquer');
    const make = new FakeEl('button');
    make.className = 'rw-btn rw-armies-btn';
    make.textContent = 'Make Army';
    make.box = { left: 40, top: 600, width: 110, height: 28 };
    const send = new FakeEl('button');
    send.className = 'rw-btn rw-armies-btn';
    send.textContent = 'Send All';
    send.box = { left: 160, top: 600, width: 90, height: 28 };
    root.append(send, make);
    button('Next').click();
    expect(card().one('rw-tut-title').textContent).toBe('Make an army');
    // Nothing selected: the ring on the troops. Troops selected: the Make Army button.
    hud.update(0.25);
    expect(root.one('rw-tut-glow').hidden).toBe(true);
    expect(root.one('rw-tut-ring').hidden).toBe(false);
    selection.select(s.troops);
    hud.update(0.25);
    const glow = root.one('rw-tut-glow');
    expect(glow.hidden).toBe(false);
    expect(glow.style.transform).toBe('translate(36px, 596px)');
    expect(glow.style.width).toBe('118px');
    expect(root.one('rw-tut-ring').hidden).toBe(true);
  });

  it('shows the finish card when the last step completes and marks the lesson done', () => {
    const onExit = vi.fn();
    const { hud, world, s } = hudFor('conquer', onExit);
    button('Next').click();
    world.issue({ kind: 'createArmy', player: 0, squadIds: s.troops.slice() });
    world.step();
    hud.update(0.25);
    const army = world.armies.find((a) => a.owner === 0)!;
    world.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'conquer', city: s.town } });
    world.step();
    hud.update(0.25);
    for (let i = 0; i < 10; i++) hud.update(0.2);
    expect(card().one('rw-tut-title').textContent).toBe('The breach');
    expect(card().one('rw-tut-note').hidden).toBe(false);
    const town = world.getCity(s.town)!;
    razeBuilding(world, world.buildings.find((b) => b.city === town.id && b.type === 'gate')!);
    hud.update(0.25);
    for (let i = 0; i < 10; i++) hud.update(0.2);
    expect(card().one('rw-tut-title').textContent).toBe('Capture');
    flipCity(world, town, 0);
    hud.update(0.25);
    for (let i = 0; i < 10; i++) hud.update(0.2);
    expect(card().one('rw-tut-title').textContent).toBe('Lesson complete');
    expect(card().one('rw-tut-count').textContent).toBe('Complete');
    // The step buttons give way to the finish buttons.
    const [stepActions, endActions] = card().find('rw-tut-actions');
    expect(stepActions!.hidden).toBe(true);
    expect(endActions!.hidden).toBe(false);
    expect(root.one('rw-tut-ring').hidden).toBe(true);
    expect(JSON.parse(store.get('row.tutorials')!)).toEqual(['conquer']);
    button('Back to Menu').click();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Skip ends the lesson; Back to Menu leaves through the game; Keep Playing closes the card', () => {
    const onExit = vi.fn();
    const { hud } = hudFor('defend', onExit);
    button('Skip tutorial').click();
    expect(card().one('rw-tut-title').textContent).toBe('Tutorial skipped');
    expect(card().one('rw-tut-count').textContent).toBe('Skipped');
    // Only a finished lesson gets the green edge.
    expect(card().classList.contains('rw-tut-end')).toBe(false);
    button('Back to Menu').click();
    expect(onExit).toHaveBeenCalledTimes(1);
    button('Keep Playing').click();
    expect(card().hidden).toBe(true);
    hud.update(0.25);
    expect(store.has('row.tutorials')).toBe(false);
  });

  it('Skip pressed during the last Well done keeps the lesson complete', () => {
    const { hud, world, s } = hudFor('conquer');
    button('Next').click();
    world.issue({ kind: 'createArmy', player: 0, squadIds: s.troops.slice() });
    world.step();
    hud.update(0.25);
    const army = world.armies.find((a) => a.owner === 0)!;
    world.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'conquer', city: s.town } });
    world.step();
    hud.update(0.25);
    const town = world.getCity(s.town)!;
    razeBuilding(world, world.buildings.find((b) => b.city === town.id && b.type === 'gate')!);
    hud.update(0.25);
    for (let i = 0; i < 10; i++) hud.update(0.2);
    expect(card().one('rw-tut-title').textContent).toBe('Capture');
    flipCity(world, town, 0);
    hud.update(0.25);
    expect(card().one('rw-tut-well').hidden).toBe(false);
    button('Skip tutorial').click();
    expect(card().one('rw-tut-title').textContent).toBe('Lesson complete');
    expect(card().one('rw-tut-count').textContent).toBe('Complete');
    expect(card().classList.contains('rw-tut-end')).toBe(true);
    expect(JSON.parse(store.get('row.tutorials')!)).toEqual(['conquer']);
  });

  it('stays hidden for an unknown tutorial', () => {
    const { world, camera } = hudFor('command');
    root.replaceChildren();
    const hud = new TutorialHud(root as unknown as HTMLElement, 'nope', {
      world,
      selection: new Selection(),
      camera,
      humanPlayer: 0,
      issue: () => undefined,
    });
    hud.update(0.25);
    expect(root.find('rw-tut')).toHaveLength(1);
    expect(card().hidden).toBe(true);
    expect(root.find('rw-tut-ring')).toHaveLength(0);
    hud.dispose();
  });
});

describe('lesson list', () => {
  it('lists the lessons; a click starts one with its options', () => {
    store.set('row.tutorials', JSON.stringify(['command']));
    const host = new FakeEl('div');
    root.append(host);
    const started: GameOptions[] = [];
    const menu = tutorialMenu(host as unknown as HTMLElement, (o) => started.push(o));
    const items = host.find('rw-tutmenu-item');
    expect(items.map((b) => b.one('rw-tutmenu-name').textContent)).toEqual(['Command', 'Build', 'Conquer', 'Defend']);
    expect(items[0]!.find('rw-tutmenu-done')).toHaveLength(1);
    expect(items[1]!.find('rw-tutmenu-done')).toHaveLength(0);
    items[2]!.click();
    expect(started).toEqual([tutorialOptions('conquer')]);
    menu.hide();
    expect(menu.root.hidden).toBe(true);
    menu.show();
    expect(menu.root.hidden).toBe(false);
    menu.dispose();
    expect(host.children).toHaveLength(0);
  });
});
