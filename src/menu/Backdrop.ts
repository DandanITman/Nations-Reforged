// The main menu's animated background (docs/TECH.md section 28.1; play-test round 11, titlescreen): a
// Roman capital on a small generated plain, a walled city at level 5 laid out with direct sim calls
// (backdropTown.ts), and a legion marching a loop round it for ever (backdropMarch.ts): Julius Caesar at
// the head, the legate with his vexillum behind him, then the Praetorians, the legionaries, the triarii,
// the archers and the equites. The houses' townsfolk come out on their own. The camera follows the
// middle of the column from outside the loop, high enough that the city fills the middle of the screen
// behind the centred menu and the column passes through the lower and side parts. It reuses the game's
// renderer, terrain, building and unit renderers, and nothing else, so it stays cheap; settings quality
// picks the column's length and the number of houses (at load) and the shadows and unit detail (live).

import * as THREE from 'three';
import { MAP_SIDE } from '../data/maps';
import { PLAYER_COLORS, type PlayerInfo } from '../data/players';
import { disposeScene } from '../game/dispose';
import { FramePacing } from '../game/framePacing';
import { applyQuality } from '../game/graphics';
import { ListenerScope } from '../game/listeners';
import { BuildingRenderer } from '../render/buildings/BuildingRenderer';
import { GameRenderer } from '../render/Renderer';
import { TerrainView } from '../render/TerrainView';
import { UnitRenderer } from '../render/units/UnitRenderer';
import { generateMap } from '../sim/map/generate';
import { SIM_DT, World } from '../sim/World';
import { onSettingsChange, settings, type Quality } from '../settings/settings';
import { el } from '../ui/dom';
import { COLUMN_HIGH, COLUMN_LOW, COLUMN_MEDIUM, Column, loopAround, MarchLoop } from './backdropMarch';
import { buildTown, townSite } from './backdropTown';

/** The column and the houses by quality (fixed at load; townsfolk come from the houses). */
const COLUMN: Record<Quality, readonly string[]> = { low: COLUMN_LOW, medium: COLUMN_MEDIUM, high: COLUMN_HIGH };
const HOUSES: Record<Quality, number> = { low: 4, medium: 7, high: 10 };

/**
 * Camera: how far outside the loop it stands and how high over the town (m), how far ahead of the
 * column's middle it keeps along the loop (m), the share of the way from the column to the town centre
 * it looks at, and the easing time (s). Looking past the column toward the town puts the column low in
 * the frame and the town in the middle.
 */
const CAM_OUT = 52;
const CAM_HEIGHT = 44;
const CAM_LEAD = 10;
const CAM_CITY = 0.5;
const CAM_EASE = 3;
/** Least height (m) of the camera over the ground under it. */
const CAM_CLEARANCE = 12;
const CAM_FOV = 44;
const MAX_STEPS = 3;

export class Backdrop {
  readonly world: World;
  /** Called every frame with the frame time (the menu music hangs here). */
  onFrame: ((dt: number) => void) | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameRenderer;
  private readonly terrain: TerrainView;
  private readonly buildings: BuildingRenderer;
  private readonly units: UnitRenderer;
  private readonly camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.5, 3000);
  /** The town centre (the Town Hall). */
  private readonly centre = new THREE.Vector3();
  /** Eased camera position and look target, and this frame's wanted ones. */
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly wantEye = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  private readonly p = { x: 0, z: 0 };
  private readonly column: Column;
  private readonly resizer: ResizeObserver | null;
  private readonly listeners = new ListenerScope();
  private readonly offSettings: () => void;
  private acc = 0;
  private time = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private disposed = false;

  constructor(parent: HTMLElement, seed: number) {
    const quality = settings.quality;
    const players: PlayerInfo[] = [
      { id: 0, name: 'Roma', nation: 'rome', color: PLAYER_COLORS[1]!, isHuman: true },
      { id: 1, name: 'None', nation: 'england', color: PLAYER_COLORS[0]!, isHuman: false },
    ];
    const side = MAP_SIDE.small;
    const map = generateMap(seed, { width: side, depth: side, kind: 'openPlains', players: 2 });
    this.world = new World(map, { players, seed });

    // The town inland of the first start area, its door toward the map centre; the walls go onto the
    // nav grid in one tick, then the loop and the column.
    const site = townSite(this.world, 0);
    const town = buildTown(this.world, 0, site.x, site.z, site.rot, HOUSES[quality]);
    this.world.step(SIM_DT);
    const loop = new MarchLoop(loopAround(this.world, 0, town.hall.x, town.hall.z));
    this.column = new Column(this.world, loop, 0, COLUMN[quality], (seed * 37) % loop.length);
    this.centre.set(town.hall.x, this.world.surfaceY(town.hall.x, town.hall.z), town.hall.z);

    this.canvas = el('canvas', 'rw-backdrop-canvas');
    parent.prepend(this.canvas);
    // Render parts may bind listeners; they go with the backdrop. A failed build (no WebGL) leaves nothing behind.
    let made: GameRenderer | null = null;
    let parts: { renderer: GameRenderer; terrain: TerrainView; buildings: BuildingRenderer; units: UnitRenderer };
    try {
      parts = this.listeners.capture(() => {
        const renderer = new GameRenderer(this.canvas);
        made = renderer;
        const scene = renderer.scene;
        return {
          renderer,
          terrain: new TerrainView(scene, map, this.world),
          buildings: new BuildingRenderer(scene, this.world),
          units: new UnitRenderer(scene, this.world),
        };
      });
    } catch (err) {
      this.listeners.release();
      const r = made as GameRenderer | null;
      if (r !== null) {
        r.renderer.dispose();
        r.renderer.forceContextLoss();
      }
      this.canvas.remove();
      throw err;
    }
    this.renderer = parts.renderer;
    this.terrain = parts.terrain;
    this.buildings = parts.buildings;
    this.units = parts.units;

    const resize = (): void => {
      const w = this.canvas.clientWidth || window.innerWidth;
      const h = this.canvas.clientHeight || window.innerHeight;
      this.renderer.resize(w, h);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    };
    this.resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    this.resizer?.observe(this.canvas);
    resize();
    this.aim();
    this.eye.copy(this.wantEye);
    this.look.copy(this.wantLook);
    this.place();
    applyQuality(this.renderer, settings.quality, this.units);
    this.offSettings = onSettingsChange(() => applyQuality(this.renderer, settings.quality, this.units));
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    const pacing = new FramePacing();
    const frame = (now: number): void => {
      if (!this.running) return;
      if (!document.hidden && pacing.due(now, 30)) {
        this.frame(Math.min(0.1, Math.max(0, (now - this.last) / 1000)));
        this.last = now;
      }
      if (this.running) this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.resizer?.disconnect();
    this.listeners.release();
    this.offSettings();
    for (const part of [this.units, this.buildings, this.terrain]) {
      try {
        part.dispose();
      } catch (err) {
        console.warn('Backdrop.dispose:', err);
      }
    }
    disposeScene(this.renderer.scene);
    this.renderer.renderer.dispose();
    this.renderer.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private frame(dt: number): void {
    this.time += dt;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= SIM_DT && steps < MAX_STEPS) {
      this.world.step(SIM_DT);
      this.column.step(SIM_DT);
      this.acc -= SIM_DT;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.aim();
    const k = 1 - Math.exp(-dt / CAM_EASE);
    this.eye.lerp(this.wantEye, k);
    this.look.lerp(this.wantLook, k);
    this.place();
    this.renderer.setFocus(this.look.x, this.look.y, this.look.z);
    this.renderer.setStrategic(0);
    this.terrain.update(this.time, dt);
    this.units.sync(this.acc / SIM_DT, dt, this.camera, 0);
    this.buildings.sync(this.acc / SIM_DT, dt, this.camera, 0);
    this.terrain.view(this.camera);
    this.renderer.render(this.camera, dt);
    this.onFrame?.(dt);
  }

  /** Where the camera wants to be: outside the loop a little ahead of the column's middle, looking past the column toward the town. */
  private aim(): void {
    const c = this.centre;
    const loop = this.column.loop;
    const mid = this.column.midS;
    const p = this.p;
    loop.pointAt(mid + CAM_LEAD, p);
    let dx = p.x - c.x;
    let dz = p.z - c.z;
    const r = Math.hypot(dx, dz) || 1;
    dx /= r;
    dz /= r;
    const x = c.x + dx * (r + CAM_OUT);
    const z = c.z + dz * (r + CAM_OUT);
    // Stay above any hill under the camera.
    const y = Math.max(c.y + CAM_HEIGHT, this.world.groundY(x, z) + CAM_CLEARANCE);
    this.wantEye.set(x, y, z);
    loop.pointAt(mid, p);
    const lx = p.x + (c.x - p.x) * CAM_CITY;
    const lz = p.z + (c.z - p.z) * CAM_CITY;
    this.wantLook.set(lx, this.world.surfaceY(lx, lz) + 2, lz);
  }

  private place(): void {
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
  }
}
