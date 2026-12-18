import { viewerOf } from '../game/viewer';
// Selection rings, move markers, the right-drag formation preview, target lines, the attack pulse, the rally
// flag of the selected training building (docs/TECH.md sections 12, 13, 15.9 and 22.5), and for milestone 4
// (section 23.4) a red outline on the enemy structures the selected squads attack (pulsing when the order is
// given) and a ring around the selected trap. Shift queues (TECH 32) show as dashed chains with dots.
// Everything is instanced or a fixed mesh. Matrices are written straight into buffers: no per-frame
// allocations. Fog of war (section 24.7): rings, target lines and the attack pulse skip enemy squads the
// viewer cannot see, and sheltered squads.
// Play-test round 13: squad health bars (HealthBars.ts) update with the markers.

import * as THREE from 'three';
import { clamp, smoothstep, type Vec2 } from '../core/math';
import { BUILDINGS } from '../data/buildings';
import { surfaceAt } from '../sim/map/heightfield';
import type { MapData } from '../sim/map/types';
import { getTrap } from '../data/traps';
import type { Building, FormationKind, Squad } from '../sim/types';
import type { UnitTypeDef } from '../data/units';
import { squadLayout, type GroupSlot } from '../sim/units/formation';
import type { World } from '../sim/World';
import { packProblem } from '../sim/nations/migration';
import type { Selection } from '../input/Selection';
import { squadVisibility, type SquadVisibility } from './fog/visibility';
import { drawnOnWall, type WalkPoint } from './forts/wallWalks';
import { sapStepsOf } from './effects/siegeWork';
import { wallLift } from '../sim/combat/wallMen';
import { GeneralAuraRing } from './armies/generalAuraRing';
import { HealthBars } from './HealthBars';

/** Scratch: the step a sapper is drawn in from his place. */
const SAP_STEP = { x: 0, z: 0 };
/** Ring size around each soldier's feet. */
const RING_INNER = 0.36;
const RING_OUTER = 0.46;
/** Ghost dot radius at each planned slot. */
const DOT_RADIUS = 0.2;
/** Lift above the walking surface (plus polygon offset) so markers never z-fight the ground. */
const RING_LIFT = 0.05;
const DOT_LIFT = 0.06;
const ARROW_LIFT = 0.08;
/** Slope sample step in meters. */
const SLOPE_STEP = 0.4;
/** Move order markers fade out over this many seconds. */
const ORDER_FADE = 1.2;
/** Order markers pop in slightly larger and settle over this many seconds. */
const ORDER_POP = 0.18;
/** Rings fade out as strategic zoom rises and are gone above 0.5. */
const RING_FADE_FROM = 0.35;
const RING_FADE_TO = 0.5;

const OWN_RING = 0xd6ffcf;
const ENEMY_RING = 0xff4234;
const MOVE_MARK = 0xe8f6ff;
/** Attack move order dots and arrows (TECH 32): red like attack lines. */
const ATTACK_MARK = 0xff4034;
const PREVIEW_MARK = 0xf4faff;
/** Key stride for the layout cache (count * LAYOUT_KEY + files). */
const LAYOUT_KEY = 4096;

/** Target lines (selected own squad to its target): width, lift, dash pattern, all in meters at close range. */
const LINE_WIDTH = 0.15;
const LINE_LIFT = 0.1;
const DASH_LEN = 1.3;
const DASH_GAP = 0.9;
/** Dashes flow toward the target at this speed (m/s at close range). */
const DASH_SPEED = 2.4;
/** Solid lines are cut into segments this long so they follow the ground. */
const SOLID_SEG = 1.6;
/** Most segments per line; a longer line stretches its pattern instead. */
const MAX_LINE_SEGS = 140;
/** Ordered attack (red) and a target the stance picked by itself (softer orange). */
const ATTACK_LINE = 0xff4034;
const AUTO_LINE = 0xffa070;
/** Solid while the squad is in melee, dashed and fainter while it closes in or shoots. */
const SOLID_OPACITY = 0.9;
const DASH_OPACITY = 0.62;
/** Floats per line in the scratch buffer: ax, az, bx, bz, flags. */
const LINE_STRIDE = 5;
const LINE_ATTACK = 1;
const LINE_ENGAGED = 2;

/** Attack order pulse on the target squad: a dashed ring that pops in and spins, plus expanding waves. */
const PULSE_TIME = 1.4;
const PULSE_POP = 0.2;
const PULSE_DASHES = 12;
const PULSE_DASH_FILL = 0.62;
const PULSE_SPIN = 0.9;
const PULSE_WIDTH = 0.3;
const PULSE_LIFT = 0.12;
const PULSE_COLOR = 0xff3b30;
const WAVE_SEGS = 40;
const WAVE_TIME = 0.65;
const WAVE_GROW = 0.75;
/** Ring radius around the target's soldiers: their spread plus this margin, at least PULSE_MIN_R. */
const PULSE_MARGIN = 1.2;
const PULSE_MIN_R = 2.5;

/** Rally flag: pole height and pennant size (m at close range), pop-in time, and how long a new rally
 * point shows before the sim confirms it (s). */
const RALLY_POLE = 3.2;
const RALLY_POP = 0.25;
const RALLY_PENDING = 0.6;
const RALLY_POLE_COLOR = 0xf2efe6;
const RALLY_RING_COLOR = 0xf4faff;
const CAMP_READY = 0x45ff75;
const CAMP_BLOCKED = 0xff3f37;
const RALLY_LINE_OPACITY = 0.55;

/** Structure attack outline: dashes around the footprint grown by this margin (m), dash and gap (m, close range). */
const OUTLINE_MARGIN = 1.2;
const OUTLINE_DASH = 1.4;
const OUTLINE_GAP = 0.8;
const OUTLINE_WIDTH = 0.28;
const OUTLINE_OPACITY = 0.7;
/** Most attacked structures outlined at once (the selection's distinct targets). */
const MAX_OUTLINED = 8;
/** Shift queue (TECH 32): dashed chain lines and a dot at each queued point; floats per line: ax, az, bx, bz, attack. */
const QUEUE_STRIDE = 5;
const QUEUE_DOT_R = 0.45;
const QUEUE_OPACITY = 0.7;
/** Selected trap: a dashed ring at its radius in the player's colour. */
const TRAP_RING_DASHES = 24;
const TRAP_RING_WIDTH = 0.18;
const TRAP_RING_MIN_R = 1.2;

/** Workshops also accept rally points for their Move wagon command. */
function acceptsRally(b: Building): boolean {
  const def = BUILDINGS[b.type];
  return !!b.service?.startsWith('mo_') || def.trainsLines.length > 0 || def.trainsRoles.length > 0;
}

/** A pennant in the local xy plane, hanging off the pole top toward +x. */
function pennantGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const top = RALLY_POLE - 0.1;
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, top, 0, 0, top - 0.85, 0, 1.15, top - 0.42, 0], 3),
  );
  g.computeVertexNormals();
  return g;
}

/** Height markers sit on: the walking surface, which matches the drawn terrain triangles exactly. */
function markerSurfaceAt(map: MapData, x: number, z: number): number {
  return surfaceAt(map, x, z);
}

/** Flat geometry in the xz plane, facing up. */
function flatSegment(): THREE.BufferGeometry {
  // A 1 by 1 square centred on the origin; instances stretch it along +z (length) and +x (width).
  return new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
}
function flatRing(inner: number, outer: number): THREE.BufferGeometry {
  return new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2);
}
function flatDisc(radius: number): THREE.BufferGeometry {
  return new THREE.CircleGeometry(radius, 12).rotateX(-Math.PI / 2);
}
/** A flat arrow pointing +z, starting a little in front of the origin (the squad's front rank). */
function flatArrow(): THREE.BufferGeometry {
  // Shape (x, y) maps to world (x, 0, -y) after rotateX(-PI/2), so forward is -y here.
  const s = new THREE.Shape();
  s.moveTo(-0.11, -0.8);
  s.lineTo(0.11, -0.8);
  s.lineTo(0.11, -1.6);
  s.lineTo(0.36, -1.6);
  s.lineTo(0, -2.2);
  s.lineTo(-0.36, -1.6);
  s.lineTo(-0.11, -1.6);
  s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}

/** Transparent overlay material. `scale` multiplies the geometry before the instance transform. */
function markerMaterial(color: number, opacity: number, scale?: { value: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
  if (scale) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uMarkerScale = scale;
      shader.vertexShader =
        'uniform float uMarkerScale;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\ttransformed *= uMarkerScale;');
    };
    m.customProgramCacheKey = () => 'rw-marker-scaled';
  }
  return m;
}

/** An InstancedMesh that grows when it runs out of room. Contents are rewritten by the owner. */
class InstanceLayer {
  mesh: THREE.InstancedMesh;
  private capacity: number;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    capacity: number,
    private readonly colored: boolean,
    private readonly renderOrder: number,
    /** Mesh name, for debugging and tests. */
    private readonly name: string,
  ) {
    this.capacity = Math.max(16, capacity);
    this.mesh = this.build(this.capacity);
  }

  get matrices(): Float32Array {
    return this.mesh.instanceMatrix.array as Float32Array;
  }

  get colors(): Float32Array {
    return this.mesh.instanceColor!.array as Float32Array;
  }

  /** Make room for n instances. Grows (rarely) by rebuilding the mesh. */
  ensure(n: number): void {
    if (n <= this.capacity) return;
    let cap = this.capacity;
    while (cap < n) cap *= 2;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.capacity = cap;
    this.mesh = this.build(cap);
  }

  /** Show the first n instances and upload just that range. */
  commit(n: number): void {
    const m = this.mesh;
    m.count = n;
    m.visible = n > 0;
    if (n === 0) return;
    m.instanceMatrix.clearUpdateRanges();
    m.instanceMatrix.addUpdateRange(0, n * 16);
    m.instanceMatrix.needsUpdate = true;
    if (this.colored) {
      const c = m.instanceColor!;
      c.clearUpdateRanges();
      c.addUpdateRange(0, n * 3);
      c.needsUpdate = true;
    }
  }

  hide(): void {
    this.mesh.visible = false;
  }

  private build(cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geometry, this.material, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.colored) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.renderOrder = this.renderOrder;
    m.matrixAutoUpdate = false;
    m.name = this.name;
    this.scene.add(m);
    return m;
  }
}

/** Dots and arrows for one set of planned slots (an issued order, or the live drag preview). */
class SlotMarks {
  readonly dotScale = { value: 1 };
  readonly arrowScale = { value: 1 };
  readonly dotMat: THREE.MeshBasicMaterial;
  readonly arrowMat: THREE.MeshBasicMaterial;
  readonly dots: InstanceLayer;
  readonly arrows: InstanceLayer;
  /** World-space centre of the marks, for size-by-distance. */
  cx = 0;
  cy = 0;
  cz = 0;
  active = false;

  constructor(
    scene: THREE.Scene,
    dotGeo: THREE.BufferGeometry,
    arrowGeo: THREE.BufferGeometry,
    color: number,
    opacity: number,
    name: string,
  ) {
    this.dotMat = markerMaterial(color, opacity, this.dotScale);
    this.arrowMat = markerMaterial(color, opacity, this.arrowScale);
    this.dots = new InstanceLayer(scene, dotGeo, this.dotMat, 256, false, 3, `${name}-dots`);
    this.arrows = new InstanceLayer(scene, arrowGeo, this.arrowMat, 16, false, 3, `${name}-arrows`);
  }

  hide(): void {
    this.active = false;
    this.dots.hide();
    this.arrows.hide();
  }
}

export class Markers {
  private readonly world: World;
  private readonly map: MapData;
  private readonly visibility: SquadVisibility;
  private camera: THREE.Camera | null = null;
  /** Player whose squads get own-colour rings. Defaults to the first human in the player list. */
  private humanPlayer: number;

  private readonly ringMat: THREE.MeshBasicMaterial;
  /** Scratch: a ring's spot on a wall walk. */
  private readonly walkPoint: WalkPoint = { x: 0, y: 0, z: 0, inX: 0, inZ: 0, off: 0 };
  private readonly rings: InstanceLayer;
  private readonly order: SlotMarks;
  private readonly preview: SlotMarks;
  private orderAge = ORDER_FADE;
  /** Layout cache keyed by `${unit type}:${formation}`, then count and files. */
  private readonly layouts = new Map<string, Map<number, readonly Vec2[]>>();

  private readonly ownRgb = new THREE.Color(OWN_RING);
  private readonly enemyRgb = new THREE.Color(ENEMY_RING);

  // Per-update scratch, so the ring visitor needs no closure allocation.
  private ringCount = 0;
  private ringAlpha = 1;
  private readonly visitRing = (id: number): void => this.writeSquadRings(id);

  /** Seconds since start, for the dash flow and pulse spin. */
  private time = 0;

  private readonly solidLineMat: THREE.MeshBasicMaterial;
  private readonly dashLineMat: THREE.MeshBasicMaterial;
  private readonly solidLines: InstanceLayer;
  private readonly dashLines: InstanceLayer;
  private readonly attackLineRgb = new THREE.Color(ATTACK_LINE);
  private readonly autoLineRgb = new THREE.Color(AUTO_LINE);
  /** Lines gathered this frame (LINE_STRIDE floats each), grown when needed. */
  private lineBuf = new Float64Array(LINE_STRIDE * 32);
  private lineCount = 0;
  private lineAlpha = 1;
  private readonly visitLine = (id: number): void => this.gatherLine(id);

  private readonly pulseMat: THREE.MeshBasicMaterial;
  private readonly waveMat: THREE.MeshBasicMaterial;
  private readonly pulse: InstanceLayer;
  private readonly wave: InstanceLayer;
  private pulseTarget = -1;
  private pulseAge = 0;
  /** Footprint of the last measured squad: centre and radius. */
  private fpX = 0;
  private fpZ = 0;
  private fpR = 0;

  /** Rally flag of the selected own training building: pole and pennant, a ground ring, a dashed line. */
  private readonly rallyFlag = new THREE.Group();
  private readonly rallyPennant: THREE.Mesh;
  private readonly rallyPennantMat: THREE.MeshBasicMaterial;
  private readonly rallyRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly rallyLine: InstanceLayer;
  private readonly rallyLineRgb = new THREE.Color(0xffffff);
  /** A rally point just set: shown until the sim confirms it, and its pop animation clock. */
  private rallyPendingId = -1;
  private readonly rallyPending = { x: 0, z: 0 };
  private rallyAge = RALLY_PENDING;

  /** Enemy structures the selected squads attack: a steady dashed outline; the newest order also pulses. */
  private readonly outlineMat: THREE.MeshBasicMaterial;
  private readonly outline: InstanceLayer;
  private readonly outlinePulseMat: THREE.MeshBasicMaterial;
  private readonly outlinePulse: InstanceLayer;
  private readonly outlined: number[] = [];
  private readonly visitOutline = (id: number): void => this.gatherOutline(id);
  private pulseBuilding = -1;
  private pulseBuildingAge = 0;
  /** Selected trap ring. */
  private readonly trapRingMat: THREE.MeshBasicMaterial;
  private readonly trapRing: InstanceLayer;
  private trapRingOwner = -2;

  // Shift queue chains of the selected own squads (TECH 32).
  private readonly queueLines: InstanceLayer;
  private readonly queueDots: InstanceLayer;
  private readonly queueRgb = new THREE.Color(MOVE_MARK);
  private readonly queueAttackRgb = new THREE.Color(ATTACK_MARK);
  private qBuf = new Float64Array(QUEUE_STRIDE * 64);
  private qCount = 0;
  private qAlpha = 1;
  private qx = 0;
  private qz = 0;
  private readonly visitQueue = (id: number): void => this.gatherQueue(id);
  /** Play-test round 12: the selected army's general aura (or a hovered skill's radius) as a ring of dots. */
  readonly auraRing: GeneralAuraRing;
  /** Play-test round 13: squad health bars over the squads and under the strategic badges. */
  readonly healthBars: HealthBars;

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.map = world.map;
    this.visibility = squadVisibility(world);
    this.humanPlayer = viewerOf(world);

    let soldiers = 0;
    for (const sq of world.squads) soldiers += sq.soldiers.length;

    const dotGeo = flatDisc(DOT_RADIUS);
    const arrowGeo = flatArrow();
    this.ringMat = markerMaterial(0xffffff, 0.9);
    const ringGeo = flatRing(RING_INNER, RING_OUTER);
    this.rings = new InstanceLayer(scene, ringGeo, this.ringMat, Math.max(256, soldiers), true, 2, 'marker-rings');
    this.order = new SlotMarks(scene, dotGeo, arrowGeo, MOVE_MARK, 0.85, 'marker-order');
    this.preview = new SlotMarks(scene, dotGeo, arrowGeo, PREVIEW_MARK, 0.95, 'marker-preview');

    const segGeo = flatSegment();
    this.solidLineMat = markerMaterial(0xffffff, SOLID_OPACITY);
    this.dashLineMat = markerMaterial(0xffffff, DASH_OPACITY);
    this.solidLines = new InstanceLayer(scene, segGeo, this.solidLineMat, 64, true, 2, 'marker-target-solid');
    this.dashLines = new InstanceLayer(scene, segGeo, this.dashLineMat, 256, true, 2, 'marker-target-dash');
    this.pulseMat = markerMaterial(PULSE_COLOR, 0.95);
    this.waveMat = markerMaterial(PULSE_COLOR, 0.6);
    this.pulse = new InstanceLayer(scene, segGeo, this.pulseMat, PULSE_DASHES, false, 3, 'marker-attack-ring');
    this.wave = new InstanceLayer(scene, segGeo, this.waveMat, WAVE_SEGS * 2, false, 3, 'marker-attack-wave');

    const poleMat = new THREE.MeshBasicMaterial({ color: RALLY_POLE_COLOR, toneMapped: false });
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.07, RALLY_POLE, 6).translate(0, RALLY_POLE / 2, 0);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    this.rallyPennantMat = new THREE.MeshBasicMaterial({ color: OWN_RING, side: THREE.DoubleSide, toneMapped: false });
    this.rallyPennant = new THREE.Mesh(pennantGeometry(), this.rallyPennantMat);
    this.rallyFlag.add(pole, this.rallyPennant);
    this.rallyFlag.name = 'marker-rally-flag';
    this.rallyFlag.visible = false;
    this.rallyFlag.renderOrder = 3;
    scene.add(this.rallyFlag);
    this.rallyRing = new THREE.Mesh(flatRing(0.55, 0.78), markerMaterial(RALLY_RING_COLOR, 0.85));
    this.rallyRing.name = 'marker-rally-ring';
    this.rallyRing.matrixAutoUpdate = false;
    this.rallyRing.frustumCulled = false;
    this.rallyRing.visible = false;
    this.rallyRing.renderOrder = 3;
    scene.add(this.rallyRing);
    const rallyLineMat = markerMaterial(0xffffff, RALLY_LINE_OPACITY);
    this.rallyLine = new InstanceLayer(scene, segGeo, rallyLineMat, 128, true, 2, 'marker-rally-line');

    this.outlineMat = markerMaterial(ATTACK_LINE, OUTLINE_OPACITY);
    this.outline = new InstanceLayer(scene, segGeo, this.outlineMat, 64, false, 3, 'marker-attack-outline');
    this.outlinePulseMat = markerMaterial(PULSE_COLOR, 0.95);
    this.outlinePulse = new InstanceLayer(scene, segGeo, this.outlinePulseMat, 64, false, 3, 'marker-attack-building');
    this.trapRingMat = markerMaterial(OWN_RING, 0.9);
    this.trapRing = new InstanceLayer(scene, segGeo, this.trapRingMat, TRAP_RING_DASHES, false, 3, 'marker-trap-ring');
    this.queueLines = new InstanceLayer(scene, segGeo, markerMaterial(0xffffff, QUEUE_OPACITY), 128, true, 2, 'marker-queue-line');
    this.queueDots = new InstanceLayer(scene, flatDisc(QUEUE_DOT_R), markerMaterial(0xffffff, 0.85), 16, true, 3, 'marker-queue-dot');
    this.auraRing = new GeneralAuraRing(scene, world, this.humanPlayer);
    this.healthBars = new HealthBars(scene, world);
  }

  /** Pulse a red outline on an enemy structure just ordered attacked. */
  showAttackBuilding(buildingId: number): void {
    this.pulseBuilding = buildingId;
    this.pulseBuildingAge = 0;
  }

  /**
   * Show the rally flag at once where the player just set it (right click with a training building
   * selected). The flag then follows the building's rally point from the sim.
   */
  showRally(buildingId: number, x: number, z: number): void {
    this.rallyPendingId = buildingId;
    this.rallyPending.x = x;
    this.rallyPending.z = z;
    this.rallyAge = 0;
  }

  /** Optional: the view camera, so far-away markers grow to stay readable. */
  setCamera(camera: THREE.Camera | null): void {
    this.camera = camera;
    this.auraRing.setCamera(camera);
  }

  /** Set which player's squads get own-colour (green-white) rings. Others get red. */
  setHumanPlayer(id: number): void {
    this.humanPlayer = id;
    this.auraRing.setViewer(id);
  }

  /** Flash destination markers for a move order. */
  showMoveOrder(slots: readonly GroupSlot[]): void {
    this.tintOrder(MOVE_MARK);
    this.writeSlots(this.order, slots);
    this.orderAge = this.order.active ? 0 : ORDER_FADE;
  }

  /** Flash red destination markers for an attack move order (TECH 32). */
  showAttackMove(slots: readonly GroupSlot[]): void {
    this.tintOrder(ATTACK_MARK);
    this.writeSlots(this.order, slots);
    this.orderAge = this.order.active ? 0 : ORDER_FADE;
  }

  /** The colour of the order dots and arrows. */
  private tintOrder(color: number): void {
    this.order.dotMat.color.setHex(color);
    this.order.arrowMat.color.setHex(color);
  }

  /** Show (or clear with null) the live right-drag formation preview. */
  setDragPreview(slots: readonly GroupSlot[] | null): void {
    if (!slots || slots.length === 0) {
      this.preview.hide();
      return;
    }
    this.writeSlots(this.preview, slots);
  }

  /** Pulse a red ring on the target of an attack order. */
  showAttackOrder(targetId: number): void {
    this.pulseTarget = targetId;
    this.pulseAge = 0;
  }

  update(selection: Selection, alpha: number, dt: number, strategicT: number): void {
    this.time += dt;
    this.updateRings(selection, alpha, strategicT);
    this.updateTargetLines(selection, alpha);
    this.updateQueues(selection, alpha);
    this.updatePulse(dt, alpha);
    this.updateOrder(dt);
    if (this.preview.active) this.sizeMarks(this.preview, 1);
    this.updateRally(selection, dt);
    this.updateOutlines(selection, dt);
    this.updateTrapRing(selection);
    this.auraRing.update(selection, alpha, dt, strategicT);
    this.healthBars.update(selection, alpha, strategicT);
  }

  // ---- Structure attack outlines and the selected trap ----

  /** A steady dashed outline on each structure the selected own squads attack, and the order pulse. */
  private updateOutlines(selection: Selection, dt: number): void {
    this.outlined.length = 0;
    if (selection.selected.size > 0) selection.selected.forEach(this.visitOutline);
    // Size every outline first: growing a layer drops what was written into it.
    let need = 0;
    for (let i = 0; i < this.outlined.length; i++) {
      const b = this.world.getBuilding(this.outlined[i]!);
      if (b && b.state !== 'razed') need += this.outlineSegments(b, 1);
    }
    this.outline.ensure(need);
    let n = 0;
    for (let i = 0; i < this.outlined.length; i++) {
      const b = this.world.getBuilding(this.outlined[i]!);
      if (b && b.state !== 'razed') n = this.writeOutline(this.outline, n, b, 1);
    }
    this.outline.commit(n);

    if (this.pulseBuilding < 0) return;
    this.pulseBuildingAge += dt;
    const age = this.pulseBuildingAge;
    const b = this.world.getBuilding(this.pulseBuilding);
    if (!b || b.state === 'razed' || age >= PULSE_TIME) {
      this.pulseBuilding = -1;
      this.outlinePulse.hide();
      return;
    }
    this.outlinePulseMat.opacity = 0.95 * (1 - smoothstep(PULSE_TIME * 0.5, PULSE_TIME, age));
    const grow = 1 + 0.35 * (1 - smoothstep(0, PULSE_POP * 1.5, age));
    this.outlinePulse.ensure(this.outlineSegments(b, grow));
    this.outlinePulse.commit(this.writeOutline(this.outlinePulse, 0, b, grow));
  }

  /** Collect the distinct structures a selected own squad attacks (its order, else its current structure). */
  private gatherOutline(id: number): void {
    const sq = this.world.getSquad(id);
    if (!sq || sq.owner !== this.humanPlayer) return;
    const target = sq.order.kind === 'attackBuilding' ? sq.order.target : sq.targetBuilding;
    if (target < 0 || this.outlined.length >= MAX_OUTLINED || this.outlined.includes(target)) return;
    this.outlined.push(target);
  }

  /** Upper bound of the dashes writeOutline writes for a building. */
  private outlineSegments(b: Building, grow: number): number {
    const k = this.sizeFactor(b.x, b.z);
    const w = (b.w + 2 * OUTLINE_MARGIN) * grow;
    const d = (b.d + 2 * OUTLINE_MARGIN) * grow;
    return Math.ceil((2 * (w + d)) / ((OUTLINE_DASH + OUTLINE_GAP) * k)) + 8;
  }

  /** Dashes around a building's footprint (grown by the margin, then scaled by `grow`), from instance n. */
  private writeOutline(layer: InstanceLayer, n: number, b: Building, grow: number): number {
    const k = this.sizeFactor(b.x, b.z);
    const hw = (b.w * 0.5 + OUTLINE_MARGIN) * grow;
    const hd = (b.d * 0.5 + OUTLINE_MARGIN) * grow;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const width = OUTLINE_WIDTH * k;
    const step = (OUTLINE_DASH + OUTLINE_GAP) * k;
    const dash = OUTLINE_DASH * k;
    const mats = layer.matrices;
    const cap = mats.length / 16;
    // Four edges in local space: (x0, z0) to (x1, z1).
    for (let e = 0; e < 4 && n < cap; e++) {
      const ax = e === 0 || e === 3 ? -hw : hw;
      const az = e < 2 ? -hd : hd;
      const bx = e === 0 || e === 1 ? hw : -hw;
      const bz = e === 0 ? -hd : e === 2 ? hd : e === 1 ? hd : -hd;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      // Centre the dash pattern on the edge so corners look alike.
      const count = Math.max(1, Math.round(len / step));
      const pitch = len / count;
      const fill = Math.min(dash, pitch * 0.75);
      for (let i = 0; i < count && n < cap; i++) {
        const m = (i + 0.5) * pitch;
        const lx = ax + ux * m;
        const lz = az + uz * m;
        // Local to map: +x is (cos, -sin), +z is (sin, cos).
        const wx = b.x + lx * c + lz * s;
        const wz = b.z - lx * s + lz * c;
        const dx = ux * c + uz * s;
        const dz = -ux * s + uz * c;
        writeFlat(this.map, mats, n * 16, wx, wz, dx, dz, PULSE_LIFT, width, fill);
        n++;
      }
    }
    return n;
  }

  /** A dashed ring around the selected trap, at its radius, in the player's colour. */
  private updateTrapRing(selection: Selection): void {
    const id = selection.trap;
    const t = id >= 0 ? this.world.getTrap(id) : undefined;
    if (!t) {
      this.trapRing.hide();
      return;
    }
    if (this.trapRingOwner !== t.owner) {
      this.trapRingOwner = t.owner;
      const p = this.world.players.find((pl) => pl.id === t.owner);
      this.trapRingMat.color.setHex(p ? p.color : OWN_RING).lerp(this.ownRgb, 0.35);
    }
    const r = Math.max(TRAP_RING_MIN_R, getTrap(t.type)?.radius ?? TRAP_RING_MIN_R);
    const k = this.sizeFactor(t.x, t.z);
    const half = (Math.PI / TRAP_RING_DASHES) * PULSE_DASH_FILL;
    const n = this.writeArcs(this.trapRing, 0, t.x, t.z, r, TRAP_RING_DASHES, this.time * 0.4, half, TRAP_RING_WIDTH * k);
    this.trapRing.commit(n);
  }

  // ---- Rally flag ----

  /** Flag, ring and dashed line from the door for the selected own training building's rally point. */
  private updateRally(selection: Selection, dt: number): void {
    this.rallyAge += dt;
    const id = selection.building;
    const b = id >= 0 ? this.world.getBuilding(id) : undefined;
    const target = this.rallyPendingId === id && this.rallyAge < RALLY_PENDING ? this.rallyPending : b?.rally;
    if (!b || !target || b.owner !== this.humanPlayer || b.state === 'razed' || !acceptsRally(b)) {
      this.rallyFlag.visible = false;
      this.rallyRing.visible = false;
      this.rallyLine.hide();
      return;
    }
    const {x,z} = target;
    const p = this.world.players[this.humanPlayer];
    const camp = b.type === 'town_hall' && p?.nation === 'mongols' ? this.world.getCity(b.city) : undefined;
    const color = camp ? (packProblem(this.world,b.owner,camp,target) ? CAMP_BLOCKED : CAMP_READY) : p?.color ?? OWN_RING;
    this.rallyPennantMat.color.setHex(color);
    this.rallyRing.material.color.setHex(camp ? color : RALLY_RING_COLOR);
    this.rallyLineRgb.setHex(color);
    if (!camp) this.rallyLineRgb.lerp(this.ownRgb, 0.45);
    const k = this.sizeFactor(x, z) * (camp ? 1.45 : 1);
    const pop = this.rallyPendingId === id ? 1 + 0.4 * (1 - smoothstep(0, RALLY_POP, this.rallyAge)) : 1;
    const y = markerSurfaceAt(this.map, x, z);
    const flag = this.rallyFlag;
    flag.visible = true;
    flag.position.set(x, y, z);
    flag.scale.setScalar(k * pop);
    // The pennant sways a little, and the flag turns its side to the camera so it reads.
    this.rallyPennant.rotation.y = Math.sin(this.time * 2.4) * 0.22;
    const cam = this.camera;
    if (cam) {
      const e = cam.matrixWorld.elements;
      flag.rotation.y = Math.atan2(e[12]! - x, e[14]! - z);
    }
    writeFlat(this.map, this.rallyRing.matrix.elements, 0, x, z, 0, 1, RING_LIFT, k * pop, k * pop);
    this.rallyRing.matrixWorldNeedsUpdate = true;
    this.rallyRing.visible = true;

    // Dashed line from the front door to the flag.
    const dx = b.x + Math.sin(b.rot) * b.d * 0.5;
    const dz = b.z + Math.cos(b.rot) * b.d * 0.5;
    const len = Math.hypot(x - dx, z - dz);
    if (len < 1) {
      this.rallyLine.hide();
      return;
    }
    this.rallyLine.ensure(this.lineSegments(dx, dz, x, z, false));
    const n = this.writeLine(this.rallyLine, 0, dx, dz, x, z, this.rallyLineRgb, true);
    this.rallyLine.commit(n);
  }

  // ---- Target lines ----

  /** A line from each selected own squad's anchor to its target's centre, while it has a target. */
  private updateTargetLines(selection: Selection, alpha: number): void {
    this.lineCount = 0;
    this.lineAlpha = alpha;
    if (selection.selected.size > 0) selection.selected.forEach(this.visitLine);
    const n = this.lineCount;
    if (n === 0) {
      this.solidLines.hide();
      this.dashLines.hide();
      return;
    }

    // Size every line first, so each layer grows once before any instance is written.
    const buf = this.lineBuf;
    let needSolid = 0;
    let needDash = 0;
    for (let i = 0; i < n; i++) {
      const o = i * LINE_STRIDE;
      const segs = this.lineSegments(buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, (buf[o + 4]! & LINE_ENGAGED) !== 0);
      if ((buf[o + 4]! & LINE_ENGAGED) !== 0) needSolid += segs;
      else needDash += segs;
    }
    this.solidLines.ensure(needSolid);
    this.dashLines.ensure(needDash);

    let ns = 0;
    let nd = 0;
    for (let i = 0; i < n; i++) {
      const o = i * LINE_STRIDE;
      const flags = buf[o + 4]!;
      const rgb = (flags & LINE_ATTACK) !== 0 ? this.attackLineRgb : this.autoLineRgb;
      if ((flags & LINE_ENGAGED) !== 0) {
        ns = this.writeLine(this.solidLines, ns, buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, rgb, false);
      } else {
        nd = this.writeLine(this.dashLines, nd, buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, rgb, true);
      }
    }
    this.solidLines.commit(ns);
    this.dashLines.commit(nd);
  }

  /**
   * Queue the line of one selected squad, if it is an own squad with a living target squad, or with a
   * standing structure it was ordered to attack (the line then ends at the structure's nearest edge).
   */
  private gatherLine(id: number): void {
    const sq = this.world.getSquad(id);
    if (!sq || sq.owner !== this.humanPlayer || !this.visibility.shown(sq)) return;
    const order = sq.order;
    let attack: boolean;
    if (order.kind === 'attackBuilding' || (sq.target < 0 && sq.targetBuilding >= 0)) {
      const b = this.world.getBuilding(order.kind === 'attackBuilding' ? order.target : sq.targetBuilding);
      if (!b || b.state === 'razed') return;
      this.nearestEdge(b, sq.anchor.x, sq.anchor.z);
      attack = order.kind === 'attackBuilding';
    } else if (sq.target < 0 && order.kind === 'move' && order.sweep !== undefined) {
      // Marching on an attack move: a red dashed line to the goal.
      this.fpX = order.sweep.x;
      this.fpZ = order.sweep.z;
      attack = true;
    } else {
      if (sq.target < 0) return;
      const target = this.world.getSquad(sq.target);
      if (!target || target === sq || !this.visibility.shown(target) || !this.footprint(target, this.lineAlpha, false)) return;
      attack = order.kind === 'attack' && order.target === sq.target;
    }
    let alive = false;
    const soldiers = sq.soldiers;
    for (let k = 0; k < soldiers.length; k++) {
      if (soldiers[k]!.alive) {
        alive = true;
        break;
      }
    }
    if (!alive) return;
    const n = this.lineCount;
    if ((n + 1) * LINE_STRIDE > this.lineBuf.length) {
      const grown = new Float64Array(this.lineBuf.length * 2);
      grown.set(this.lineBuf);
      this.lineBuf = grown;
    }
    const a = this.lineAlpha;
    const o = n * LINE_STRIDE;
    const buf = this.lineBuf;
    buf[o] = sq.prevAnchor.x + (sq.anchor.x - sq.prevAnchor.x) * a;
    buf[o + 1] = sq.prevAnchor.z + (sq.anchor.z - sq.prevAnchor.z) * a;
    buf[o + 2] = this.fpX;
    buf[o + 3] = this.fpZ;
    buf[o + 4] = (attack ? LINE_ATTACK : 0) | (sq.engaged ? LINE_ENGAGED : 0);
    this.lineCount = n + 1;
  }

  // ---- Shift queue ----

  /**
   * For each selected own squad with a Shift queue: a dashed line from where its current order ends
   * through every queued point, and a dot at each (red for attack moves and attacks). Civil units
   * chain their job building through their queued job buildings.
   */
  private updateQueues(selection: Selection, alpha: number): void {
    this.qCount = 0;
    this.qAlpha = alpha;
    if (selection.selected.size > 0) selection.selected.forEach(this.visitQueue);
    const n = this.qCount;
    if (n === 0) {
      this.queueLines.hide();
      this.queueDots.hide();
      return;
    }
    // Size first: growing a layer drops what was written into it.
    const buf = this.qBuf;
    let need = 0;
    for (let i = 0; i < n; i++) {
      const o = i * QUEUE_STRIDE;
      need += this.lineSegments(buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, false);
    }
    this.queueLines.ensure(need);
    this.queueDots.ensure(n);
    let nl = 0;
    const dm = this.queueDots.matrices;
    const dc = this.queueDots.colors;
    for (let i = 0; i < n; i++) {
      const o = i * QUEUE_STRIDE;
      const rgb = buf[o + 4]! !== 0 ? this.queueAttackRgb : this.queueRgb;
      nl = this.writeLine(this.queueLines, nl, buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!, rgb, true);
      const k = this.sizeFactor(buf[o + 2]!, buf[o + 3]!);
      writeFlat(this.map, dm, i * 16, buf[o + 2]!, buf[o + 3]!, 0, 1, DOT_LIFT, k, k);
      dc[i * 3] = rgb.r;
      dc[i * 3 + 1] = rgb.g;
      dc[i * 3 + 2] = rgb.b;
    }
    this.queueLines.commit(nl);
    this.queueDots.commit(n);
  }

  /** Add the chain of one selected squad (nothing without a queue). */
  private gatherQueue(id: number): void {
    const sq = this.world.getSquad(id);
    if (!sq || sq.destroyed || sq.owner !== this.humanPlayer || !this.visibility.shown(sq)) return;
    if (sq.queue.length === 0 && sq.jobQueue.length === 0) return;
    const a = this.qAlpha;
    this.qx = sq.prevAnchor.x + (sq.anchor.x - sq.prevAnchor.x) * a;
    this.qz = sq.prevAnchor.z + (sq.anchor.z - sq.prevAnchor.z) * a;
    if (sq.queue.length > 0) {
      // Start where the running order ends.
      const o = sq.order;
      if (o.kind === 'move' && o.sweep === undefined) this.queueTo(o.target.x, o.target.z, false);
      else if (o.sweep !== undefined) {
        // Its red target line already runs to the attack move goal.
        this.qx = o.sweep.x;
        this.qz = o.sweep.z;
      } else if (o.kind === 'attack') this.queueAttackPoint(o.target);
      else if (o.kind === 'attackBuilding') this.queueBuildingPoint(o.target);
      for (let i = 0; i < sq.queue.length; i++) {
        const e = sq.queue[i]!;
        if (e.kind === 'move') this.queueTo(e.x, e.z, e.sweep === true);
        else if (e.kind === 'attack') {
          const t = this.world.getSquad(e.target);
          if (t && this.visibility.shown(t) && this.footprint(t, a, false)) this.queueTo(this.fpX, this.fpZ, true);
        } else {
          const b = this.world.getBuilding(e.target);
          if (b && b.state !== 'razed') {
            this.nearestEdge(b, this.qx, this.qz);
            this.queueTo(this.fpX, this.fpZ, true);
          }
        }
      }
    }
    if (sq.jobQueue.length > 0) {
      const job = sq.job;
      const at = job !== null && (job.kind === 'build' || job.kind === 'gather') ? this.world.getBuilding(job.building) : undefined;
      if (at) this.queueTo(at.x, at.z, false);
      for (let i = 0; i < sq.jobQueue.length; i++) {
        const b = this.world.getBuilding(sq.jobQueue[i]!);
        if (b && b.state !== 'razed') this.queueTo(b.x, b.z, false);
      }
    }
  }

  /** Move the chain cursor to the target squad of the running attack (when shown), without a line. */
  private queueAttackPoint(id: number): void {
    const t = this.world.getSquad(id);
    if (!t || !this.visibility.shown(t) || !this.footprint(t, this.qAlpha, false)) return;
    this.qx = this.fpX;
    this.qz = this.fpZ;
  }

  /** Move the chain cursor to the edge of the structure under attack, without a line. */
  private queueBuildingPoint(id: number): void {
    const b = this.world.getBuilding(id);
    if (!b || b.state === 'razed') return;
    this.nearestEdge(b, this.qx, this.qz);
    this.qx = this.fpX;
    this.qz = this.fpZ;
  }

  /** One chain link from the cursor to (x, z), with its dot at (x, z); the cursor moves there. */
  private queueTo(x: number, z: number, attack: boolean): void {
    const n = this.qCount;
    if ((n + 1) * QUEUE_STRIDE > this.qBuf.length) {
      const grown = new Float64Array(this.qBuf.length * 2);
      grown.set(this.qBuf);
      this.qBuf = grown;
    }
    const o = n * QUEUE_STRIDE;
    const buf = this.qBuf;
    buf[o] = this.qx;
    buf[o + 1] = this.qz;
    buf[o + 2] = x;
    buf[o + 3] = z;
    buf[o + 4] = attack ? 1 : 0;
    this.qCount = n + 1;
    this.qx = x;
    this.qz = z;
  }

  /** The point of a building's footprint nearest (x, z), into fpX and fpZ. */
  private nearestEdge(b: Building, x: number, z: number): void {
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const dx = x - b.x;
    const dz = z - b.z;
    // Map to local: +x is (cos, -sin), +z is (sin, cos).
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    const lx = Math.max(-hw, Math.min(hw, dx * c - dz * s));
    const lz = Math.max(-hd, Math.min(hd, dx * s + dz * c));
    this.fpX = b.x + lx * c + lz * s;
    this.fpZ = b.z - lx * s + lz * c;
  }

  /** Size factor (1 close, up to 6 far) that keeps lines and rings readable when zoomed out. */
  private sizeFactor(x: number, z: number): number {
    const cam = this.camera;
    if (!cam) return 1;
    const p = cam.matrixWorld.elements;
    const d = Math.hypot(p[12]! - x, p[13]! - surfaceAt(this.map, x, z), p[14]! - z);
    return clamp(d / 55, 1, 6);
  }

  /** Pattern step (m) for a line: dash plus gap, or the solid segment length, stretched for long lines. */
  private lineStep(len: number, k: number, dashed: boolean): number {
    const step = (dashed ? DASH_LEN + DASH_GAP : SOLID_SEG) * k;
    return len / step > MAX_LINE_SEGS ? len / MAX_LINE_SEGS : step;
  }

  /** Upper bound of the segments writeLine writes for this line. */
  private lineSegments(ax: number, az: number, bx: number, bz: number, solid: boolean): number {
    const len = Math.hypot(bx - ax, bz - az);
    const k = this.sizeFactor((ax + bx) * 0.5, (az + bz) * 0.5);
    const step = this.lineStep(len, k, !solid);
    return Math.ceil(len / step) + 2;
  }

  /** Write one line as ground-hugging segments starting at instance n. Returns the next free instance. */
  private writeLine(
    layer: InstanceLayer,
    n: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    rgb: THREE.Color,
    dashed: boolean,
  ): number {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return n;
    const ux = dx / len;
    const uz = dz / len;
    const k = this.sizeFactor((ax + bx) * 0.5, (az + bz) * 0.5);
    const width = LINE_WIDTH * k;
    const step = this.lineStep(len, k, dashed);
    const mats = layer.matrices;
    const cols = layer.colors;
    const cap = mats.length / 16;
    // Dashes cover the first part of each step; solid segments fill it.
    const fill = dashed ? step * (DASH_LEN / (DASH_LEN + DASH_GAP)) : step;
    // The flow phase is a fraction of one pattern step, so zooming (which scales the step) never jumps it.
    let t = dashed ? ((this.time * (DASH_SPEED / (DASH_LEN + DASH_GAP))) % 1) * step - step : 0;
    for (; t < len && n < cap; t += step) {
      const t0 = t < 0 ? 0 : t;
      const t1 = t + fill > len ? len : t + fill;
      const seg = t1 - t0;
      if (seg < 0.05) continue;
      const m = (t0 + t1) * 0.5;
      writeFlat(this.map, mats, n * 16, ax + ux * m, az + uz * m, ux, uz, LINE_LIFT, width, seg);
      cols[n * 3] = rgb.r;
      cols[n * 3 + 1] = rgb.g;
      cols[n * 3 + 2] = rgb.b;
      n++;
    }
    return n;
  }

  // ---- Attack pulse ----

  private updatePulse(dt: number, alpha: number): void {
    if (this.pulseTarget < 0) return;
    this.pulseAge += dt;
    const age = this.pulseAge;
    const sq = this.world.getSquad(this.pulseTarget);
    if (!sq || age >= PULSE_TIME || !this.footprint(sq, alpha, true)) {
      this.pulseTarget = -1;
      this.pulse.hide();
      this.wave.hide();
      return;
    }
    // A target out of sight shows no pulse (it runs on, and shows if the target comes into view).
    if (!this.visibility.shown(sq)) {
      this.pulse.hide();
      this.wave.hide();
      return;
    }
    const cx = this.fpX;
    const cz = this.fpZ;
    const r = this.fpR;
    const k = this.sizeFactor(cx, cz);
    const width = PULSE_WIDTH * k;

    // Dashed ring: pops in slightly large, spins slowly, fades over the last 40 percent.
    this.pulseMat.opacity = 0.95 * (1 - smoothstep(PULSE_TIME * 0.6, PULSE_TIME, age));
    const radius = r * (1 + 0.3 * (1 - smoothstep(0, PULSE_POP, age)));
    const arc = (Math.PI * 2) / PULSE_DASHES;
    const half = arc * PULSE_DASH_FILL * 0.5;
    this.writeArcs(this.pulse, 0, cx, cz, radius, PULSE_DASHES, age * PULSE_SPIN, half, width);
    this.pulse.commit(PULSE_DASHES);

    // One expanding wave.
    let nw = 0;
    let waveAlpha = 0;
    const u = age / WAVE_TIME;
    if (u > 0 && u < 1) {
      const grow = 1 - (1 - u) * (1 - u);
      nw = this.writeArcs(this.wave, 0, cx, cz, r * (1 + WAVE_GROW * grow), WAVE_SEGS, 0, Math.PI / WAVE_SEGS, width * 0.8);
      waveAlpha = 1 - u;
    }
    this.waveMat.opacity = 0.6 * waveAlpha;
    this.wave.commit(nw);
  }

  /**
   * Write `count` flat chords around a circle, centred at angles start + i * 2PI / count, each spanning
   * +-halfArc. Returns the next free instance.
   */
  private writeArcs(
    layer: InstanceLayer,
    n: number,
    cx: number,
    cz: number,
    radius: number,
    count: number,
    start: number,
    halfArc: number,
    width: number,
  ): number {
    const mats = layer.matrices;
    const cap = mats.length / 16;
    const chord = 2 * radius * Math.sin(halfArc);
    const mid = radius * Math.cos(halfArc);
    const step = (Math.PI * 2) / count;
    for (let i = 0; i < count && n < cap; i++) {
      const a = start + i * step;
      const s = Math.sin(a);
      const c = Math.cos(a);
      // Chord midpoint along (sin a, cos a); the chord runs along the tangent (cos a, -sin a).
      writeFlat(this.map, mats, n * 16, cx + s * mid, cz + c * mid, c, -s, PULSE_LIFT, width, chord);
      n++;
    }
    return n;
  }

  /**
   * Centre of the squad's living soldiers (interpolated) into fpX, fpZ, and with `radius` their spread
   * plus a margin into fpR. False when none are alive.
   */
  private footprint(sq: Squad, alpha: number, radius: boolean): boolean {
    let n = 0;
    let sx = 0;
    let sz = 0;
    const soldiers = sq.soldiers;
    for (let k = 0; k < soldiers.length; k++) {
      const so = soldiers[k]!;
      if (!so.alive) continue;
      sx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      sz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      n++;
    }
    if (n === 0) return false;
    const cx = sx / n;
    const cz = sz / n;
    this.fpX = cx;
    this.fpZ = cz;
    if (!radius) return true;
    let r2 = 0;
    for (let k = 0; k < soldiers.length; k++) {
      const so = soldiers[k]!;
      if (!so.alive) continue;
      const dx = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha - cx;
      const dz = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) r2 = d2;
    }
    this.fpR = Math.max(PULSE_MIN_R, Math.sqrt(r2) + PULSE_MARGIN);
    return true;
  }

  // ---- Selection rings ----

  private updateRings(selection: Selection, alpha: number, strategicT: number): void {
    if (strategicT > RING_FADE_TO || selection.selected.size === 0) {
      this.rings.hide();
      return;
    }
    this.ringMat.opacity = 0.9 * (1 - smoothstep(RING_FADE_FROM, RING_FADE_TO, strategicT));

    let need = 0;
    const squads = this.world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      if (selection.selected.has(sq.id)) need += sq.soldiers.length;
    }
    this.rings.ensure(need);

    this.ringCount = 0;
    this.ringAlpha = alpha;
    selection.selected.forEach(this.visitRing);
    this.rings.commit(this.ringCount);
  }

  private writeSquadRings(id: number): void {
    const sq = this.world.getSquad(id);
    if (!sq || !this.visibility.shown(sq)) return;
    const rgb = sq.owner === this.humanPlayer ? this.ownRgb : this.enemyRgb;
    const a = this.ringAlpha;
    const mats = this.rings.matrices;
    const cols = this.rings.colors;
    const cap = mats.length / 16;
    const soldiers = sq.soldiers;
    // Men on a wall get their rings up on its walk (wallWalks.ts).
    const up = wallLift(sq, a) > 0;
    const wp = this.walkPoint;
    // Round 16 (siegelook): sappers are drawn stepped in to the foot of their wall piece; their rings go with them.
    const steps = sapStepsOf(this.world);
    for (let k = 0; k < soldiers.length; k++) {
      const so = soldiers[k]!;
      if (!so.alive) continue;
      const i = this.ringCount;
      if (i >= cap) return;
      let x = so.prevPos.x + (so.pos.x - so.prevPos.x) * a;
      let z = so.prevPos.z + (so.pos.z - so.prevPos.z) * a;
      if (steps !== undefined && steps(so.id, SAP_STEP)) {
        x += SAP_STEP.x;
        z += SAP_STEP.z;
      }
      let lift = RING_LIFT;
      if (up && drawnOnWall(this.world, sq, k, x, z, a, wp)) {
        x = wp.x;
        z = wp.z;
        lift += wp.y - markerSurfaceAt(this.map, x, z);
      }
      this.writeOnSurface(mats, i * 16, x, z, 0, lift);
      cols[i * 3] = rgb.r;
      cols[i * 3 + 1] = rgb.g;
      cols[i * 3 + 2] = rgb.b;
      this.ringCount = i + 1;
    }
  }

  // ---- Move order and drag preview ----

  private updateOrder(dt: number): void {
    const o = this.order;
    if (!o.active) return;
    if (this.orderAge >= ORDER_FADE) {
      o.hide();
      return;
    }
    this.orderAge = Math.min(ORDER_FADE, this.orderAge + dt);
    const t = this.orderAge / ORDER_FADE;
    const fade = 1 - t * t;
    o.dotMat.opacity = 0.85 * fade;
    o.arrowMat.opacity = 0.85 * fade;
    const pop = 1 + 0.35 * (1 - smoothstep(0, ORDER_POP, this.orderAge));
    this.sizeMarks(o, pop);
  }

  /** Grow dots and arrows with camera distance so they stay readable when zoomed out. */
  private sizeMarks(m: SlotMarks, pop: number): void {
    let d = 40;
    const cam = this.camera;
    if (cam) {
      const p = cam.matrixWorld.elements;
      d = Math.hypot(p[12]! - m.cx, p[13]! - m.cy, p[14]! - m.cz);
    }
    m.dotScale.value = clamp(d / 110, 1, 2.3) * pop;
    m.arrowScale.value = clamp(d / 45, 1, 7) * pop;
  }

  private writeSlots(m: SlotMarks, slots: readonly GroupSlot[]): void {
    let dotsNeed = 0;
    for (let j = 0; j < slots.length; j++) {
      const sq = this.world.getSquad(slots[j]!.squadId);
      if (sq) dotsNeed += sq.soldiers.length;
    }
    m.dots.ensure(dotsNeed);
    m.arrows.ensure(slots.length);
    const dm = m.dots.matrices;
    const am = m.arrows.matrices;
    let nd = 0;
    let na = 0;
    let sx = 0;
    let sz = 0;
    for (let j = 0; j < slots.length; j++) {
      const s = slots[j]!;
      const sq = this.world.getSquad(s.squadId);
      if (!sq) continue;
      let alive = 0;
      const soldiers = sq.soldiers;
      for (let k = 0; k < soldiers.length; k++) if (soldiers[k]!.alive) alive++;
      if (alive === 0) continue;
      const layout = this.layout(sq.type, alive, s.files, sq.formation);
      const sf = Math.sin(s.facing);
      const cf = Math.cos(s.facing);
      const tx = s.target.x;
      const tz = s.target.z;
      for (let k = 0; k < layout.length; k++) {
        const o = layout[k]!;
        // core/math localToWorld, inlined so the live drag preview allocates nothing.
        const px = tx + o.x * cf + o.z * sf;
        const pz = tz - o.x * sf + o.z * cf;
        this.writeOnSurface(dm, nd * 16, px, pz, s.facing, DOT_LIFT);
        nd++;
      }
      this.writeOnSurface(am, na * 16, tx, tz, s.facing, ARROW_LIFT);
      na++;
      sx += s.target.x;
      sz += s.target.z;
    }
    m.dots.commit(nd);
    m.arrows.commit(na);
    m.active = na > 0;
    if (na > 0) {
      m.cx = sx / na;
      m.cz = sz / na;
      m.cy = surfaceAt(this.map, m.cx, m.cz);
    }
  }

  /** squadLayout(type, count, files, formation), cached: layouts are few and never change. */
  private layout(type: UnitTypeDef, count: number, files: number, formation: FormationKind): readonly Vec2[] {
    const f = Math.max(1, Math.floor(files));
    if (count >= LAYOUT_KEY || f >= LAYOUT_KEY) return squadLayout(type, count, f, formation);
    const kind = `${type.id}:${formation}`;
    let byKind = this.layouts.get(kind);
    if (!byKind) {
      byKind = new Map();
      this.layouts.set(kind, byKind);
    }
    const key = count * LAYOUT_KEY + f;
    let l = byKind.get(key);
    if (!l) {
      l = squadLayout(type, count, f, formation);
      byKind.set(key, l);
    }
    return l;
  }

  /**
   * Write a matrix that lays flat geometry on the walking surface at (x, z), tilted to the local slope,
   * with its +z axis along `facing` and lifted by `lift` meters.
   */
  private writeOnSurface(out: Float32Array, o: number, x: number, z: number, facing: number, lift: number): void {
    writeFlat(this.map, out, o, x, z, Math.sin(facing), Math.cos(facing), lift, 1, 1);
  }
}

/**
 * Write a matrix that lays flat geometry on the walking surface at (x, z), tilted to the local slope:
 * +z along the ground direction (dirX, dirZ) scaled by `sz`, +x across it scaled by `sx`, lifted `lift` m.
 */
function writeFlat(
  map: MapData,
  out: Float32Array | number[],
  o: number,
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  lift: number,
  sx: number,
  sz: number,
): void {
  const h = markerSurfaceAt(map, x, z);
  const gx = (markerSurfaceAt(map, x + SLOPE_STEP, z) - h) / SLOPE_STEP;
  const gz = (markerSurfaceAt(map, x, z + SLOPE_STEP) - h) / SLOPE_STEP;
  // Up = surface normal.
  let nx = -gx;
  let ny = 1;
  let nz = -gz;
  let l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
  nx *= l;
  ny *= l;
  nz *= l;
  // Forward = the ground direction lifted onto the slope plane.
  let fx = dirX;
  let fy = gx * dirX + gz * dirZ;
  let fz = dirZ;
  l = 1 / Math.sqrt(fx * fx + fy * fy + fz * fz);
  fx *= l;
  fy *= l;
  fz *= l;
  // Right = up x forward.
  const rx = ny * fz - nz * fy;
  const ry = nz * fx - nx * fz;
  const rz = nx * fy - ny * fx;
  out[o] = rx * sx;
  out[o + 1] = ry * sx;
  out[o + 2] = rz * sx;
  out[o + 3] = 0;
  out[o + 4] = nx;
  out[o + 5] = ny;
  out[o + 6] = nz;
  out[o + 7] = 0;
  out[o + 8] = fx * sz;
  out[o + 9] = fy * sz;
  out[o + 10] = fz * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = h + lift;
  out[o + 14] = z;
  out[o + 15] = 1;
}
