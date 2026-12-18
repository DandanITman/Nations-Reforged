// Minimap: terrain with the territory tint, buildings, squad markers, view outline, click to jump, right
// click to move or to set the rally point of a selected building (docs/TECH.md sections 14 and 22.4).
// Red flashes mark destroyed squads (section 15.9). Milestone 4 (section 23.4): wall pieces are
// short lines in the owner's colour (gates lighter, towers small squares, razed ones faint), standalone forts
// are squares with a dark core, own and seen traps are dots, and contested cities blink a ring in the
// capturer's colour. Milestone 5 (section 24.7): fog of war from the human player's vision (dark
// unexplored, dim explored), enemy squads only where seen and enemy buildings as last seen, sheltered
// citizens hidden, the human player's attack spots pulsing red, a numbered marker per own army; a click
// picks the target of a waiting army order (a region, a city, a point). Milestone 7: objective marks
// (src/ui/objectives/minimapMarks.ts). Fix round (TECH 31): rare site marks (src/ui/rares/minimapRares.ts),
// and a right click on one sends the selected merchants to work it. Play-test round 1 (TECH 32): explored
// stone, metal and gold deposits are round dots (src/ui/minimapDeposits.ts) above the fog and under the
// buildings. Play-test round 2 (TECH 33): trade roads are thin light brown lines (src/ui/minimapRoads.ts).
// Icon round (src/ui/minimapIcons.ts): once the MONO marker files load, a Town Hall is a city mark (the
// capital's a crowned hall), a standalone fort the fort mark, an army a flag with its number, an attack spot
// shows crossed swords and the selected own building's rally point a flag, all tinted in today's colours;
// the old shapes draw until then. Traps and move pings keep their dots and rings (too small for a shape).
// North is up: map x runs right, map z runs down.

import { ATTACK_GLOW } from '../data/alerts';
import { BUILDINGS } from '../data/buildings';
import { CAPTURE } from '../data/forts';
import { isCivil } from '../input/civilQueries';
import { rareAt, splitMerchants, workRareCommand } from '../input/rarePick';
import { trapVisible } from '../input/trapPick';
import type { Selection } from '../input/Selection';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { Markers } from '../render/Markers';
import { hostile } from '../sim/cities';
import { allied } from '../sim/cities/sides';
import { peekTrees } from '../sim/economy/trees';
import type { TreeInstance } from '../sim/map/types';
import { ditchFlooded } from '../sim/forts';
import { greatWallOf } from '../sim/forts/greatWall';
import { planGroupMove } from '../sim/units/formation';
import { planQueuedMove } from '../sim/units/queue';
import type { World } from '../sim/World';
import type { Army, Building, Command, SimEvent, Squad } from '../sim/types';
import { cssColor, el, isolatePointer, playerColor, shade } from './dom';
import { MinimapFog } from './minimapFog';
import { drawSprite, HALO_DARK, HALO_WHITE, markerSprite } from './minimapIcons';
import { paintMinimapTrees, renderMinimapTerrain } from './minimapTerrain';
import { renderTerritoryTint } from './minimapTerritory';
import { drawObjectiveMarks, drawRaidWarnings } from './objectives/minimapMarks';
import { drawRareMarks, rareMarkPad } from './rares/minimapRares';
import { drawDepositMarks } from './minimapDeposits';
import { drawRoadLines } from './minimapRoads';

export interface MinimapDeps {
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  /** Shows the 3D move markers for minimap orders too. */
  markers?: Markers;
}

/** CSS size of the longer map side in pixels. */
const SIZE = 220;
/** Minimum milliseconds between redraws (about 15 Hz). */
const FRAME_MS = 1000 / 15;
/** Squad marker: bar length and thickness, and the facing nub, in CSS pixels. */
const BAR_LEN = 8;
const BAR_THICK = 3;
const NUB = 2.2;
/** Civil unit dot radius, and the smallest building square side, in CSS pixels. */
const CIVIL_DOT = 1.5;
const MIN_BUILDING_PX = 3;
/** Standalone forts, towers and wall lines: smallest sizes in CSS pixels. */
const FORT_PX = 5;
const TOWER_PX = 2.6;
const WALL_PX = 1.6;
/** Castle ditch lines (play-test round 3): thinner than walls. */
const DITCH_PX = 1;
/** Trap dot radius (CSS pixels). */
const TRAP_DOT = 1.6;
/** Contested cities blink with this period (ms); the ring is at least this wide (CSS pixels). */
const BLINK_MS = 700;
const CAPTURE_RING_MIN = 6;
/** Move order pings and combat alerts share one ring buffer. */
const PING_MS = 900;
const ALERT_MS = 1600;
const MAX_PINGS = 32;

const PING_MOVE = 0;
const PING_ALERT = 2;
/** Attack spots pulse with this period (ms); the disc is at least this wide (CSS pixels). */
const PULSE_MS = 900;
const SPOT_MIN = 4;
/** Army marker radius (CSS pixels). */
const ARMY_MARK = 5.5;
/** Marker icon boxes (CSS pixels): city and capital marks, the smallest fort mark, army flag, attack swords, rally flag. */
export const CITY_ICON_PX = 10;
export const CAPITAL_ICON_PX = 11;
export const FORT_ICON_PX = 8;
export const ARMY_ICON_PX = 12;
export const ATTACK_ICON_PX = 9;
export const RALLY_ICON_PX = 9;
/** Rally flag colour (no mark before the icon round). */
const RALLY_COLOR = '#ffffff';
const ATTACK_COLOR = '#ff6a5c';

interface Ping {
  x: number;
  z: number;
  t0: number;
  kind: number;
}

export class Minimap {
  private readonly deps: MinimapDeps;
  private readonly frame: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private terrain: HTMLCanvasElement | null = null;
  private treeCount = 0;
  private readonly unscouted = new Set<TreeInstance>();
  /** Terrain with the territory tint on top, rebuilt when the territory changes. */
  private base: HTMLCanvasElement | null = null;
  private territoryVersion = -1;

  private readonly cssW: number;
  private readonly cssH: number;
  private dpr = 0;
  private lastDraw = -Infinity;
  private dirty = true;
  private dragId: number | null = null;

  /** Fill colours per player id: [normal, selected]. */
  private readonly fills = new Map<number, [string, string]>();
  private readonly pings: Ping[] = [];
  private pingNext = 0;
  private pingsLive = 0;

  /** Last drawn centre of each squad, so a destroyed squad (already gone from the world) can flash. */
  private readonly lastPos = new Map<number, { x: number; z: number }>();
  private readonly fog = new MinimapFog();
  /** Army marker font for the pixel ratio it was made for. */
  private armyFont = '';
  private armyFontDpr = 0;
  /** World x or z to minimap pixels for the objective marks (set each draw). */
  private pxScale = 1;
  private readonly toPx = (v: number): number => v * this.pxScale;
  private eventSeq: number;
  private eventNow = 0;
  private readonly onEvent = (e: SimEvent): void => this.handleEvent(e);
  /** Scratch centre from centreOf(). */
  private cx = 0;
  private cz = 0;

  constructor(root: HTMLElement, deps: MinimapDeps) {
    this.deps = deps;
    const map = deps.world.map;
    const longest = Math.max(map.width, map.depth, 1);
    this.cssW = Math.round((SIZE * map.width) / longest);
    this.cssH = Math.round((SIZE * map.depth) / longest);

    this.frame = el('div', 'rw-panel rw-minimap');
    this.canvas = el('canvas', 'rw-minimap-canvas');
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.canvas.title =
      'Click or drag to move the camera. Right click to move the selected squads, or on a rare site to send the selected merchants there. While an army order waits for a target, click to pick it. Grey, copper and gold marks are stone, metal and gold deposits. Raid arrows point from the entry point to the settlement marked in yellow.';
    this.ctx = this.canvas.getContext('2d');
    this.frame.append(this.canvas);
    root.append(this.frame);

    for (const p of deps.world.players) {
      this.fills.set(p.id, [cssColor(p.color), cssColor(shade(p.color, 0.45))]);
    }
    for (let i = 0; i < MAX_PINGS; i++) this.pings.push({ x: 0, z: 0, t0: -Infinity, kind: PING_MOVE });
    this.eventSeq = deps.world.events.lastSeq;

    isolatePointer(this.frame);
    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragId === e.pointerId) this.jump(e);
    });
    const end = (e: PointerEvent): void => {
      if (this.dragId !== e.pointerId) return;
      this.dragId = null;
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('lostpointercapture', () => {
      this.dragId = null;
    });
    deps.selection.onChange(() => {
      this.dirty = true;
    });

    this.treeCount = peekTrees(deps.world)?.plantedFrom ?? deps.world.map.trees.length;
    this.layout();
  }

  /** Redraw at about 15 Hz, or at once after a click, a selection change or a combat alert. */
  update(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (dpr !== this.dpr) this.layout();
    const fogChanged = this.fog.update(this.deps.world.vision, this.deps.humanPlayer);
    if (fogChanged) this.dirty = true;
    if (this.discoverTrees(fogChanged) || this.deps.world.territory.version !== this.territoryVersion) this.composeBase();
    const now = performance.now();
    const events = this.deps.world.events;
    if (events.lastSeq !== this.eventSeq) {
      this.eventNow = now;
      this.eventSeq = events.forEachSince(this.eventSeq, this.onEvent);
    }
    if (!this.dirty && now - this.lastDraw < FRAME_MS) return;
    this.dirty = false;
    this.lastDraw = now;
    this.draw(now);
  }

  /** Size the backing store for the current pixel ratio and re-render the terrain image. */
  private layout(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.cssW * this.dpr));
    const h = Math.max(1, Math.round(this.cssH * this.dpr));
    this.canvas.width = w;
    this.canvas.height = h;
    const map = this.deps.world.map;
    const source = this.treeCount === map.trees.length && !this.unscouted.size ? map :
      { ...map, trees: map.trees.filter((t, i) => i < this.treeCount && !this.unscouted.has(t)) };
    this.terrain = renderMinimapTerrain(source, w, h);
    this.composeBase();
    this.dirty = true;
  }

  /** New trunks are appended. Only revisit unseen enemy plantings when vision changes. */
  private discoverTrees(fogChanged: boolean): boolean {
    const { world, humanPlayer } = this.deps;
    const { trees, width, depth } = world.map;
    if (this.treeCount === trees.length && !(fogChanged && this.unscouted.size)) return false;
    while (this.treeCount < trees.length) this.unscouted.add(trees[this.treeCount++]!);
    const canvas = this.terrain;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return false;
    const found: TreeInstance[] = [];
    for (const t of this.unscouted) {
      if (t.planter !== undefined && !allied(world, humanPlayer, t.planter) && !world.vision.visible(humanPlayer, t.x, t.z)) continue;
      found.push(t);
      this.unscouted.delete(t);
    }
    if (!found.length) return false;
    paintMinimapTrees(ctx, found, canvas.width / width, canvas.height / depth);
    return true;
  }

  /** Terrain plus the territory tint, scaled up smoothly from one pixel per territory cell. */
  private composeBase(): void {
    const { world } = this.deps;
    const t = world.territory;
    this.territoryVersion = t.version;
    this.dirty = true;
    const terrain = this.terrain;
    if (!terrain) return;
    const tint = renderTerritoryTint(t, (owner) => playerColor(world.players, owner));
    if (!tint) {
      this.base = terrain;
      return;
    }
    const base = this.base && this.base !== terrain ? this.base : document.createElement('canvas');
    base.width = terrain.width;
    base.height = terrain.height;
    const ctx = base.getContext('2d');
    if (!ctx) {
      this.base = terrain;
      return;
    }
    ctx.drawImage(terrain, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const kx = terrain.width / world.map.width;
    const kz = terrain.height / world.map.depth;
    ctx.drawImage(tint, 0, 0, t.cols * t.cell * kx, t.rows * t.cell * kz);
    this.base = base;
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { world, selection, camera } = this.deps;
    const map = world.map;
    const d = this.dpr;
    const kx = this.canvas.width / map.width;
    const kz = this.canvas.height / map.depth;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const base = this.base ?? this.terrain;
    if (base) ctx.drawImage(base, 0, 0);
    else ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Fog of war over the ground (one pixel per vision cell, smoothed).
    const fog = this.fog.layer;
    if (fog) {
      const v = world.vision;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(fog, 0, 0, v.cols * v.cell * kx, v.rows * v.cell * kz);
    }
    this.drawAttackSpots(ctx, now, d, kx, kz);
    const human = this.deps.humanPlayer;
    // Deposits above the fog and under the buildings, so a mine's square sits on its dot.
    this.pxScale = kx;
    drawRoadLines(ctx, world, human, this.toPx, d);
    drawDepositMarks(ctx, world, human, this.toPx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawWallRoute(ctx, d, kx, kz);

    // Buildings and walls under the units; razed pieces stay as faint lines so breaches show. Enemy
    // buildings show as last seen; ones never seen are not there.
    ctx.lineJoin = 'round';
    const buildings = world.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (b.owner !== human && hostile(world, human, b.owner) && (b.concealed || !world.vision.buildingSeen(human, b))) continue;
      const kind = BUILDINGS[b.type].kind;
      if (kind === 'piece') this.drawPiece(ctx, b, b.id === selection.building, d, kx, kz);
      else if (kind === 'earthwork') this.drawDitch(ctx, b, d, kx, kz);
      else if (kind === 'camp') {
        if (b.state !== 'razed') this.drawCamp(ctx, b, b.id === selection.building, d, kx, kz);
      } else if (b.state !== 'razed') this.drawBuilding(ctx, b, b.id === selection.building, d, kx, kz);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawTraps(ctx, d, kx, kz);
    this.drawContested(ctx, now, d, kx, kz);

    // Squads: civil dots first (one path per owner), then unselected bars, selected on top.
    const squads = world.squads;
    for (const p of world.players) this.drawCivilDots(ctx, p.id, d, kx, kz);
    for (let pass = 0; pass < 2; pass++) {
      const wantSelected = pass === 1;
      for (let i = 0; i < squads.length; i++) {
        const sq = squads[i]!;
        if (isCivil(sq) || selection.has(sq.id) !== wantSelected || !this.seen(sq)) continue;
        this.drawSquad(ctx, sq, wantSelected, d, kx, kz);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.lastPos.size > squads.length) this.sweepLastPos();
    this.drawArmies(ctx, d, kx, kz);
    this.drawRally(ctx, d, kx, kz);

    // Rare sites, then objective marks (their UI modules draw them); square maps keep kx and kz equal.
    this.pxScale = kx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawRareMarks(ctx, world, human, this.toPx, selection.rare);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawObjectiveMarks(ctx, world, human, this.toPx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    if (this.pingsLive > 0) this.drawPings(ctx, now, d, kx, kz);

    // Camera view outline.
    const quad = camera.viewQuad();
    if (quad.length >= 3) {
      ctx.beginPath();
      for (let i = 0; i < quad.length; i++) {
        const p = quad[i]!;
        if (i === 0) ctx.moveTo(p.x * kx, p.z * kz);
        else ctx.lineTo(p.x * kx, p.z * kz);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();
      ctx.lineWidth = 1.4 * d;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.stroke();
    }
    drawRaidWarnings(ctx, world, human, now, d, kx, kz);
  }

  /** A short bar across the squad's front with a nub pointing along its facing. */
  private drawSquad(
    ctx: CanvasRenderingContext2D,
    sq: Squad,
    selected: boolean,
    d: number,
    kx: number,
    kz: number,
  ): void {
    let sx = 0;
    let sz = 0;
    let n = 0;
    const list = sq.soldiers;
    for (let i = 0; i < list.length; i++) {
      const so = list[i]!;
      if (!so.alive) continue;
      sx += so.pos.x;
      sz += so.pos.z;
      n++;
    }
    if (n === 0) return;
    const cx = sx / n;
    const cz = sz / n;
    const last = this.lastPos.get(sq.id);
    if (last) {
      last.x = cx;
      last.z = cz;
    } else {
      this.lastPos.set(sq.id, { x: cx, z: cz });
    }
    const px = cx * kx;
    const py = cz * kz;

    // Local +x = right vector (cos f, -sin f), local +y = forward (sin f, cos f); y grows south.
    const c = Math.cos(sq.facing);
    const s = Math.sin(sq.facing);
    ctx.setTransform(d * c, -d * s, d * s, d * c, px, py);

    const hl = BAR_LEN / 2;
    const ht = BAR_THICK / 2;
    ctx.beginPath();
    ctx.moveTo(-hl, -ht);
    ctx.lineTo(hl, -ht);
    ctx.lineTo(hl, ht);
    ctx.lineTo(NUB, ht);
    ctx.lineTo(0, ht + NUB);
    ctx.lineTo(-NUB, ht);
    ctx.lineTo(-hl, ht);
    ctx.closePath();

    const fill = this.fills.get(sq.owner);
    ctx.fillStyle = fill ? fill[selected ? 1 : 0] : '#8a8f96';
    ctx.fill();
    ctx.lineWidth = selected ? 1.3 : 0.8;
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.75)';
    ctx.stroke();
  }

  /** A siege camp (play-test round 5): a small tent in player colour, paler while it goes up. */
  private drawCamp(ctx: CanvasRenderingContext2D, b: Building, selected: boolean, d: number, kx: number, kz: number): void {
    const r = Math.max(FORT_PX * d, b.w * 0.5 * kx) * 0.75;
    ctx.setTransform(1, 0, 0, 1, b.x * kx, b.z * kz);
    const fill = this.fills.get(b.owner);
    ctx.globalAlpha = b.state === 'site' ? 0.5 : 1;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, r * 0.8);
    ctx.lineTo(-r, r * 0.8);
    ctx.closePath();
    ctx.fillStyle = fill ? fill[0] : '#8a8f96';
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = selected ? 1.4 * d : 0.8 * d;
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.75)';
    ctx.stroke();
    // The door.
    ctx.beginPath();
    ctx.moveTo(0, r * 0.05);
    ctx.lineTo(r * 0.3, r * 0.8);
    ctx.lineTo(-r * 0.3, r * 0.8);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fill();
  }

  /** A building's footprint, turned to its facing, in player colour (a site is paler; a fort has a dark core). */
  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: Building,
    selected: boolean,
    d: number,
    kx: number,
    kz: number,
  ): void {
    const fort = BUILDINGS[b.type].kind === 'fort';
    if ((fort || (b.type === 'town_hall' && b.state === 'done')) && this.drawMark(ctx, b, fort, selected, d, kx, kz)) return;
    const min = (fort ? FORT_PX : MIN_BUILDING_PX) * d;
    const w = Math.max(min, b.w * kx);
    const h = Math.max(min, b.d * kz);
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    // Local +x is (cos, -sin) and forward is (sin, cos) on the map; canvas y runs along map z.
    ctx.setTransform(c, -s, s, c, b.x * kx, b.z * kz);
    const fill = this.fills.get(b.owner);
    ctx.globalAlpha = b.state === 'site' ? 0.5 : b.type === 'farm' ? 0.7 : 1;
    ctx.fillStyle = fill ? fill[0] : '#8a8f96';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    if (fort) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(-w * 0.2, -h * 0.2, w * 0.4, h * 0.4);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = selected ? 1.4 * d : 0.8 * d;
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.7)';
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  }

  /**
   * Icon round: a standalone fort as the fort mark, a finished Town Hall as the city mark (the capital's as
   * the crowned hall), upright in player colour with a dark outline (white when selected). A city-state's
   * Town Hall is left to its objective mark. False when there is no sprite yet: the footprint draws instead.
   */
  private drawMark(ctx: CanvasRenderingContext2D, b: Building, fort: boolean, selected: boolean, d: number, kx: number, kz: number): boolean {
    const world = this.deps.world;
    let id = 'fort';
    let px = Math.max(FORT_ICON_PX * d, b.w * kx, b.d * kz);
    if (!fort) {
      if (this.isCityState(b.city)) return false;
      const capital = world.getCity(b.city)?.capital === true;
      id = capital ? 'capital' : 'city';
      px = (capital ? CAPITAL_ICON_PX : CITY_ICON_PX) * d;
    }
    const fill = this.fills.get(b.owner);
    const sprite = markerSprite('markers', id, fill ? fill[0] : '#8a8f96', px, (selected ? 1.4 : 1) * d, selected ? HALO_WHITE : HALO_DARK);
    if (sprite === null) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = b.state === 'site' ? 0.5 : 1;
    drawSprite(ctx, sprite, b.x * kx, b.z * kz);
    ctx.globalAlpha = 1;
    return true;
  }

  /** True when city `city` is a city-state (its objective draws the mark). */
  private isCityState(city: number): boolean {
    const objectives = this.deps.world.objectives;
    for (let i = 0; i < objectives.length; i++) {
      const o = objectives[i]!;
      if (o.kind === 'cityState' && o.city === city) return true;
    }
    return false;
  }

  /** A wall piece: a short line along the wall (a gate lighter), a tower a small square; razed ones faint. */
  private drawPiece(
    ctx: CanvasRenderingContext2D,
    b: Building,
    selected: boolean,
    d: number,
    kx: number,
    kz: number,
  ): void {
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    ctx.setTransform(c, -s, s, c, b.x * kx, b.z * kz);
    const fill = this.fills.get(b.owner);
    const tower = b.type === 'tower';
    const w = tower ? Math.max(TOWER_PX * d, b.w * kx) : Math.max(1, b.w * kx);
    const h = tower ? Math.max(TOWER_PX * d, b.d * kz) : Math.max(WALL_PX * d, b.d * kz);
    ctx.globalAlpha = b.state === 'razed' ? 0.3 : b.state === 'site' ? 0.55 : 1;
    ctx.fillStyle = fill ? fill[b.type === 'gate' ? 1 : 0] : '#8a8f96';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = 1;
    if (tower || selected) {
      ctx.lineWidth = selected ? 1.3 * d : 0.6 * d;
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.7)';
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
  }

  /**
   * A castle ditch piece (play-test round 3): a thin dark line along it outside the walls, blue once it is
   * a moat; a site faint, a filled one gone.
   */
  private drawDitch(ctx: CanvasRenderingContext2D, b: Building, d: number, kx: number, kz: number): void {
    if (b.state === 'razed') return;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    ctx.setTransform(c, -s, s, c, b.x * kx, b.z * kz);
    const w = Math.max(1, b.w * kx);
    const h = Math.max(DITCH_PX * d, b.d * kz * 0.5);
    ctx.globalAlpha = b.state === 'site' ? 0.4 : 0.9;
    ctx.fillStyle = ditchFlooded(this.deps.world, b) ? '#2c5a78' : '#2a2118';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = 1;
  }

  /** Own traps, and enemy traps the human player has seen, as small dots in the owner's colour. */
  private drawTraps(ctx: CanvasRenderingContext2D, d: number, kx: number, kz: number): void {
    const { world, humanPlayer, selection } = this.deps;
    const traps = world.traps;
    if (traps.length === 0) return;
    const r = TRAP_DOT * d;
    ctx.lineWidth = 0.8 * d;
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i]!;
      if (!trapVisible(t, humanPlayer)) continue;
      const fill = this.fills.get(t.owner);
      const x = t.x * kx;
      const y = t.z * kz;
      ctx.beginPath();
      ctx.arc(x, y, t.id === selection.trap ? r * 1.5 : r, 0, Math.PI * 2);
      ctx.globalAlpha = t.state === 'spent' ? 0.5 : 1;
      ctx.fillStyle = fill ? fill[1] : '#8a8f96';
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = t.owner === humanPlayer ? 'rgba(0, 0, 0, 0.8)' : '#ff5a4a';
      ctx.stroke();
    }
  }

  /** A blinking ring in the capturer's colour around every contested city's square. */
  private drawContested(ctx: CanvasRenderingContext2D, now: number, d: number, kx: number, kz: number): void {
    const world = this.deps.world;
    const cities = world.cities;
    if (Math.floor(now / BLINK_MS) % 2 === 1) return;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (!(c.capture > 0) || c.capturer < 0 || c.ruined) continue;
      const fill = this.fills.get(c.capturer);
      const r = Math.max(CAPTURE_RING_MIN * d, CAPTURE.squareRadius * kx);
      // The square is around the Town Hall (TECH 23.2).
      const hall = world.getBuilding(c.townHall);
      ctx.beginPath();
      ctx.arc((hall ? hall.x : c.x) * kx, (hall ? hall.z : c.z) * kz, r, 0, Math.PI * 2);
      ctx.lineWidth = 2.2 * d;
      ctx.strokeStyle = fill ? fill[1] : '#ffffff';
      ctx.stroke();
      ctx.lineWidth = 0.8 * d;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.stroke();
    }
  }

  /**
   * Civil units of one owner as small dots in player colour: the unselected ones in one path, then the
   * selected ones larger with a white rim.
   */
  private drawCivilDots(ctx: CanvasRenderingContext2D, owner: number, d: number, kx: number, kz: number): void {
    const { world, selection } = this.deps;
    const squads = world.squads;
    const fill = this.fills.get(owner);
    for (let pass = 0; pass < 2; pass++) {
      const selected = pass === 1;
      const r = (selected ? CIVIL_DOT + 0.6 : CIVIL_DOT) * d;
      let any = false;
      ctx.beginPath();
      for (let i = 0; i < squads.length; i++) {
        const sq = squads[i]!;
        if (sq.owner !== owner || !isCivil(sq) || selection.has(sq.id) !== selected) continue;
        if (!this.seen(sq) || !this.centreOf(sq)) continue;
        const last = this.lastPos.get(sq.id);
        if (last) {
          last.x = this.cx;
          last.z = this.cz;
        } else {
          this.lastPos.set(sq.id, { x: this.cx, z: this.cz });
        }
        const x = this.cx * kx;
        const y = this.cz * kz;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
        any = true;
      }
      if (!any) continue;
      ctx.fillStyle = fill ? fill[selected ? 1 : 0] : '#8a8f96';
      ctx.fill();
      ctx.lineWidth = selected ? 1.1 * d : 0.6 * d;
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.7)';
      ctx.stroke();
    }
  }

  /** True when the human player may see the squad: own and allied ones not sheltered, enemies in sight. */
  private seen(sq: Squad): boolean {
    if (sq.garrison >= 0) return false;
    const { world, humanPlayer } = this.deps;
    return sq.owner === humanPlayer || !hostile(world, humanPlayer, sq.owner) || world.vision.squadVisible(humanPlayer, sq);
  }

  /** The human player's attack spots (GDD 11): a red disc that pulses while hits keep coming, fading after. */
  private drawAttackSpots(ctx: CanvasRenderingContext2D, now: number, d: number, kx: number, kz: number): void {
    const { world, humanPlayer } = this.deps;
    const spots = world.attackSpots;
    if (spots.length === 0) return;
    const pulse = 0.5 + 0.5 * Math.sin((now / PULSE_MS) * Math.PI * 2);
    const r0 = Math.max(SPOT_MIN * d, ATTACK_GLOW.radius * 0.5 * kx);
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      if (s.owner !== humanPlayer) continue;
      const since = world.time - s.last;
      if (since > ATTACK_GLOW.hold) continue;
      const fade = 1 - Math.max(0, since) / ATTACK_GLOW.hold;
      const x = s.x * kx;
      const y = s.z * kz;
      ctx.globalAlpha = (0.25 + 0.35 * pulse) * fade;
      ctx.fillStyle = '#ff3b2f';
      ctx.beginPath();
      ctx.arc(x, y, r0 * (0.8 + 0.35 * pulse), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9 * fade;
      ctx.lineWidth = 1.4 * d;
      ctx.strokeStyle = ATTACK_COLOR;
      ctx.stroke();
      // Icon round: crossed swords in a ring at the spot's centre.
      const sprite = markerSprite('markers', 'attackPing', ATTACK_COLOR, ATTACK_ICON_PX * d, d, HALO_DARK);
      if (sprite !== null) drawSprite(ctx, sprite, x, y);
    }
    ctx.globalAlpha = 1;
  }

  /** Icon round: the selected own building's rally point as a small flag (nothing before the file loads). */
  private drawRally(ctx: CanvasRenderingContext2D, d: number, kx: number, kz: number): void {
    const { world, selection, humanPlayer } = this.deps;
    if (selection.building < 0) return;
    const b = world.getBuilding(selection.building);
    if (!b || b.owner !== humanPlayer || b.rally === null || b.state === 'razed') return;
    const sprite = markerSprite('markers', 'rally', RALLY_COLOR, RALLY_ICON_PX * d, d, HALO_DARK);
    if (sprite !== null) drawSprite(ctx, sprite, b.rally.x * kx, b.rally.z * kz);
  }

  /** A numbered marker at each own army's centre, ringed in white when its squads are selected. */
  private drawArmies(ctx: CanvasRenderingContext2D, d: number, kx: number, kz: number): void {
    const { world, humanPlayer, selection } = this.deps;
    const armies = world.armies;
    if (armies.length === 0) return;
    const fill = this.fills.get(humanPlayer);
    const r = ARMY_MARK * d;
    if (this.armyFontDpr !== d) {
      this.armyFontDpr = d;
      this.armyFont = `700 ${Math.round(7.5 * d)}px system-ui, sans-serif`;
    }
    ctx.font = this.armyFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < armies.length; i++) {
      const a = armies[i]!;
      if (a.owner !== humanPlayer || !this.armyCentre(a)) continue;
      const x = this.cx * kx;
      const y = this.cz * kz;
      const on = a.squads.length > 0 && selection.has(a.squads[0]!);
      // Icon round: a flag in player colour, its number under the cloth beside the pole.
      const sprite = markerSprite('markers', 'army', fill ? fill[1] : '#c9d1d9', ARMY_ICON_PX * d, (on ? 1.6 : 1) * d, on ? HALO_WHITE : HALO_DARK);
      if (sprite !== null) {
        drawSprite(ctx, sprite, x, y);
        const nx = x + 2.8 * d;
        const ny = y + 3 * d;
        ctx.lineWidth = 2.4 * d;
        ctx.strokeStyle = 'rgba(8, 10, 14, 0.92)';
        ctx.strokeText(armyNumber(a), nx, ny);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(armyNumber(a), nx, ny);
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fillStyle = fill ? fill[1] : '#c9d1d9';
      ctx.fill();
      ctx.lineWidth = (on ? 1.6 : 1) * d;
      ctx.strokeStyle = on ? '#ffffff' : 'rgba(0, 0, 0, 0.85)';
      ctx.stroke();
      ctx.fillStyle = '#10141a';
      ctx.fillText(armyNumber(a), x, y + 0.5 * d);
    }
  }

  /** Centre of an army's squad anchors into cx, cz. False when it has none on the map. */
  private armyCentre(a: Army): boolean {
    const world = this.deps.world;
    let x = 0;
    let z = 0;
    let n = 0;
    for (let i = 0; i < a.squads.length; i++) {
      const sq = world.getSquad(a.squads[i]!);
      if (!sq || sq.garrison >= 0) continue;
      x += sq.anchor.x;
      z += sq.anchor.z;
      n++;
    }
    if (n === 0) return false;
    this.cx = x / n;
    this.cz = z / n;
    return true;
  }

  /** Keep both endpoints visible even when a route extends well past the camera. After
   * commissioning, mark the unfunded stretch until its actual wall pieces replace it. */
  private drawWallRoute(ctx: CanvasRenderingContext2D, d: number, kx: number, kz: number): void {
    const { world, selection, humanPlayer } = this.deps;
    if (world.players[humanPlayer]?.nation !== 'chinese') return;
    const ghost = selection.ui.fortGhost;
    const project = greatWallOf(world, humanPlayer);
    if (ghost?.city !== -1 && (!project || project.next >= project.sections.length)) return;
    ctx.save();
    ctx.beginPath();
    ctx.lineWidth = 2 * d;
    if (ghost?.city === -1) {
      ctx.strokeStyle = selection.ui.fortGhostValid ? '#80ff8f' : '#ff7966';
      for (const p of ghost.pieces) ctx.lineTo(p.x * kx, p.z * kz);
    } else if (project) {
      ctx.setLineDash([4 * d, 2 * d]);
      ctx.strokeStyle = '#ffe195';
      const tail = project.pieces.at(-1);
      if (tail) ctx.moveTo(tail.x * kx, tail.z * kz);
      for (let i = project.next; i < project.sections.length; i++) {
        for (const p of project.sections[i]!.pieces) ctx.lineTo(p.x * kx, p.z * kz);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawPings(ctx: CanvasRenderingContext2D, now: number, d: number, kx: number, kz: number): void {
    let live = 0;
    ctx.lineWidth = 1.5 * d;
    for (const p of this.pings) {
      const alert = p.kind === PING_ALERT;
      const age = (now - p.t0) / (alert ? ALERT_MS : PING_MS);
      if (age < 0 || age >= 1) continue;
      live++;
      const x = p.x * kx;
      const y = p.z * kz;
      if (alert) {
        // A red flash: a filled dot that fades while a ring grows out of it.
        ctx.globalAlpha = 0.6 * (1 - age) * (1 - age);
        ctx.fillStyle = '#ff4a3d';
        ctx.beginPath();
        ctx.arc(x, y, 3.2 * d, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1 - age;
        ctx.strokeStyle = '#ff5a4a';
        ctx.beginPath();
        ctx.arc(x, y, (3 + 8 * age) * d, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = 1 - age;
      ctx.strokeStyle = 'rgb(170, 240, 140)';
      ctx.beginPath();
      ctx.arc(x, y, (2 + 5 * age) * d, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.pingsLive = live;
  }

  private addPing(x: number, z: number, kind: number, now: number): void {
    const p = this.pings[this.pingNext]!;
    this.pingNext = (this.pingNext + 1) % MAX_PINGS;
    p.x = x;
    p.z = z;
    p.t0 = now;
    p.kind = kind;
    this.pingsLive++;
  }

  /** Flash where a squad was destroyed. */
  private handleEvent(e: SimEvent): void {
    // Only where the human player sees it (fog of war).
    const { world, humanPlayer } = this.deps;
    if (e.kind === 'signal' && e.beacon !== undefined && e.owner === humanPlayer) this.flash(e.x, e.z);
    if (e.kind === 'squadDestroyed') {
      const last = this.lastPos.get(e.squad);
      if (last && (e.owner === humanPlayer || world.vision.visible(humanPlayer, last.x, last.z))) this.flash(last.x, last.z);
      this.lastPos.delete(e.squad);
    }
  }

  private flash(x: number, z: number): void {
    this.addPing(x, z, PING_ALERT, this.eventNow);
    this.dirty = true;
  }

  /** Centre of the squad's living soldiers into cx, cz. False when none are alive. */
  private centreOf(sq: Squad): boolean {
    let sx = 0;
    let sz = 0;
    let n = 0;
    const list = sq.soldiers;
    for (let i = 0; i < list.length; i++) {
      const so = list[i]!;
      if (!so.alive) continue;
      sx += so.pos.x;
      sz += so.pos.z;
      n++;
    }
    if (n === 0) return false;
    this.cx = sx / n;
    this.cz = sz / n;
    return true;
  }

  /** Forget positions of squads that left the world without an event we saw. */
  private sweepLastPos(): void {
    const world = this.deps.world;
    for (const id of this.lastPos.keys()) if (!world.getSquad(id)) this.lastPos.delete(id);
  }

  private onPointerDown(e: PointerEvent): void {
    e.preventDefault();
    // A waiting army order takes the click as its target (a region, a city, a point), or right click to send.
    if (this.deps.selection.ui.tool !== null && (e.button === 0 || e.button === 2)) {
      const p = this.worldAt(e);
      if (this.deps.selection.ui.pickToolPoint(p.x, p.z, e.button)) {
        this.addPing(p.x, p.z, PING_MOVE, performance.now());
        this.dirty = true;
        return;
      }
    }
    if (e.button === 0) {
      this.dragId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Capture fails if the pointer is already gone; the drag still works inside the canvas.
      }
      this.jump(e);
    } else if (e.button === 2) {
      if (!this.setRally(e)) this.orderMove(e);
    }
  }

  /** Right click with an own training building selected: its rally point goes there. */
  private setRally(e: PointerEvent): boolean {
    const { world, selection, humanPlayer, issue } = this.deps;
    if (selection.building < 0) return false;
    const b = world.getBuilding(selection.building);
    if (!b || b.owner !== humanPlayer || b.state === 'razed') return false;
    const def = BUILDINGS[b.type];
    if (!b.service?.startsWith('mo_') && def.trainsLines.length === 0 && def.trainsRoles.length === 0) return false;
    const p = this.worldAt(e);
    issue({ kind: 'setRally', player: humanPlayer, building: b.id, x: p.x, z: p.z });
    this.deps.markers?.showRally(b.id, p.x, p.z);
    this.addPing(p.x, p.z, PING_MOVE, performance.now());
    this.dirty = true;
    return true;
  }

  /** Map point under a pointer event, clamped to the map. */
  private worldAt(e: PointerEvent): { x: number; z: number } {
    const map = this.deps.world.map;
    const rect = this.canvas.getBoundingClientRect();
    const u = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const v = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    return {
      x: Math.min(1, Math.max(0, u)) * map.width,
      z: Math.min(1, Math.max(0, v)) * map.depth,
    };
  }

  private jump(e: PointerEvent): void {
    const p = this.worldAt(e);
    this.deps.camera.focus(p.x, p.z, true);
    this.dirty = true;
  }

  /**
   * Move the selected own squads to the clicked point, laid out side by side. On a rare site's mark
   * the selected merchants go to work it and the rest move there.
   */
  private orderMove(e: PointerEvent): void {
    const { world, selection, humanPlayer, issue } = this.deps;
    let squads: Squad[] = [];
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (sq && sq.owner === humanPlayer) squads.push(sq);
    }
    if (squads.length === 0) return;
    const target = this.worldAt(e);
    const site = this.rareOrder(squads, target);
    if (site !== null) {
      this.addPing(site.x, site.z, PING_MOVE, performance.now());
      this.dirty = true;
      squads = site.rest;
      if (squads.length === 0) return;
    }
    // Shift (TECH 32): queue the move; slots plan from where each squad's chain ends.
    const queue = e.shiftKey;
    const slots = queue ? planQueuedMove(world, squads, target, null, null) : planGroupMove(squads, target, null, null);
    const cmd: Extract<Command, { kind: 'move' }> = { kind: 'move', squadIds: squads.map((sq) => sq.id), target, facing: null, frontage: null };
    if (queue) cmd.queue = true;
    issue(cmd);
    this.deps.markers?.showMoveOrder(slots);
    const now = performance.now();
    if (slots.length > 0) for (const slot of slots) this.addPing(slot.target.x, slot.target.z, PING_MOVE, now);
    else this.addPing(target.x, target.z, PING_MOVE, now);
    this.dirty = true;
  }

  /**
   * A right click on a rare site's mark with merchants among `squads`: they go to work it (the sim refuses a
   * site outside the land or taken). Returns the site and the squads left to move, or null.
   */
  private rareOrder(squads: readonly Squad[], at: { x: number; z: number }): { x: number; z: number; rest: Squad[] } | null {
    const { world, humanPlayer, issue } = this.deps;
    const metersPerPx = Math.max(world.map.width, world.map.depth, 1) / Math.max(this.cssW, this.cssH, 1);
    const s = rareAt(world, humanPlayer, at.x, at.z, rareMarkPad(metersPerPx));
    if (s === null) return null;
    const ids: number[] = [];
    const rest: Squad[] = [];
    splitMerchants(squads, ids, rest);
    if (ids.length === 0) return null;
    issue(workRareCommand(humanPlayer, ids, s.id));
    return { x: s.x, z: s.z, rest };
  }
}

/** The number of an army for its minimap marker: the leading digits of its name ("1st Army"), else '?'. */
const armyNumberCache = new Map<string, string>();
function armyNumber(a: Army): string {
  let n = armyNumberCache.get(a.name);
  if (n === undefined) {
    const m = /^\d+/.exec(a.name);
    n = m ? m[0] : '?';
    armyNumberCache.set(a.name, n);
  }
  return n;
}
