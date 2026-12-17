// Squad icons for strategic zoom (docs/TECH.md sections 12, 15.9, 22.5 and 23.4): a shield badge per military
// squad in player colour, with a glyph for the unit line (siege engines by kind: rams, ladders, stone and bolt
// throwers, bombards; chariots, slingers and fire pot throwers have their own) and a status mark (crossed
// swords when engaged, a white flag when retreating). Civil units (one person or cart each, and many of them)
// get small round tokens with a role glyph, drawn as a few point layers instead of one sprite each. Constant screen size, drawn on top of
// the world, faded by strategicT. Buildings fade into blocks in BuildingRenderer, so they need no icons here.
// Fog of war (section 24.7): enemy squads the viewer cannot see and sheltered squads get no icon; a badge
// shrinks away (or grows back) over SQUAD_FADE as its squad leaves or comes into sight.

import * as THREE from 'three';
import type { Selection } from '../input/Selection';
import { surfaceAt } from '../sim/map/heightfield';
import type { Squad } from '../sim/types';
import { SIM_DT, type World } from '../sim/World';
import {
  badgeCanvas,
  drawTokenDisc,
  drawTokenGlyph,
  drawTokenRing,
  glyphOf,
  onBadgeArt,
  type BadgeGlyph,
  type BadgeMark,
  type CivilGlyph,
} from '../ui/badge';
import { playerColor } from '../ui/dom';
import { squadVisibility, type SquadVisibility } from './fog/visibility';

/** On-screen badge size in CSS pixels (the shield fills most of it). */
const ICON_PX = 34;
/** Selected badges draw this much larger, with a white outline. */
const SELECTED_SCALE = 1.22;
/** Meters above the walking surface. */
const LIFT = 4;
/** Badge texture size in pixels. */
const TEX_SIZE = 128;
/** Draw after the world and the unit layers. */
const RENDER_ORDER = 1000;
/** Civil token size in CSS pixels (texture square; the disc fills 80 percent), and its texture size. */
const TOKEN_PX = 22;
const TOKEN_TEX = 64;

const CIVIL_ROLES: readonly CivilGlyph[] = ['citizen', 'scout', 'supply', 'merchant', 'caravan', 'scholar', 'priest'];

interface Icon {
  sprite: THREE.Sprite;
  color: number;
  /** Badge glyph (a line upgrade can change it in place). */
  glyph: BadgeGlyph;
  generalId?: string;
  isSelected: boolean;
  mark: BadgeMark;
  /** Sync pass that last saw this squad (for removing icons of squads that are gone). */
  seen: number;
}

const noRaycast = (): void => {};

/** Status mark for a squad: a retreat beats the fight. */
function markOf(sq: Squad): BadgeMark {
  if (sq.retreating) return 'retreating';
  return sq.engaged ? 'engaged' : 'none';
}

/** One draw call of screen-sized point sprites. Grows when it runs out of room. */
class TokenLayer {
  readonly points: THREE.Points;
  readonly material: THREE.PointsMaterial;
  private readonly geometry = new THREE.BufferGeometry();
  private pos: Float32Array;
  private col: Float32Array | null;
  private capacity: number;
  count = 0;

  constructor(group: THREE.Group, texture: THREE.Texture, tinted: boolean, renderOrder: number, sizePx: number) {
    this.capacity = 64;
    this.pos = new Float32Array(this.capacity * 3);
    this.col = tinted ? new Float32Array(this.capacity * 3) : null;
    this.attach();
    this.material = new THREE.PointsMaterial({
      map: texture,
      // CSS pixels: three scales point sizes by the pixel ratio itself.
      size: sizePx,
      sizeAttenuation: false,
      vertexColors: tinted,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    this.points.raycast = noRaycast;
    this.points.visible = false;
    group.add(this.points);
  }

  begin(): void {
    this.count = 0;
  }

  /** Append a point (grows the buffers when full: rare, then never again at that size). */
  push(x: number, y: number, z: number, c: THREE.Color | null): void {
    if (this.count >= this.capacity) this.grow();
    const i = this.count * 3;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    if (this.col && c) {
      this.col[i] = c.r;
      this.col[i + 1] = c.g;
      this.col[i + 2] = c.b;
    }
    this.count++;
  }

  commit(): void {
    const n = this.count;
    this.points.visible = n > 0;
    if (n === 0) return;
    this.geometry.setDrawRange(0, n);
    const p = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    p.clearUpdateRanges();
    p.addUpdateRange(0, n * 3);
    p.needsUpdate = true;
    if (this.col) {
      const c = this.geometry.getAttribute('color') as THREE.BufferAttribute;
      c.clearUpdateRanges();
      c.addUpdateRange(0, n * 3);
      c.needsUpdate = true;
    }
  }

  hide(): void {
    this.points.visible = false;
  }

  private grow(): void {
    const cap = this.capacity * 2;
    const pos = new Float32Array(cap * 3);
    pos.set(this.pos);
    this.pos = pos;
    if (this.col) {
      const col = new Float32Array(cap * 3);
      col.set(this.col);
      this.col = col;
    }
    this.capacity = cap;
    // Free the old GPU buffers; the geometry uploads the new ones on its next draw.
    this.geometry.dispose();
    this.attach();
  }

  private attach(): void {
    const p = new THREE.BufferAttribute(this.pos, 3);
    p.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', p);
    if (this.col) {
      const c = new THREE.BufferAttribute(this.col, 3);
      c.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute('color', c);
    }
  }
}

/** A canvas texture drawn once by `draw`. */
function tokenTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = TOKEN_TEX;
  c.height = TOKEN_TEX;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, TOKEN_TEX);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class StrategicView {
  private readonly world: World;
  private readonly visibility: SquadVisibility;
  private readonly group = new THREE.Group();
  private readonly icons = new Map<number, Icon>();
  private readonly materials = new Map<string, THREE.SpriteMaterial>();
  private readonly materialList: THREE.SpriteMaterial[] = [];
  private readonly unsubscribeBadgeArt: () => void;
  /** Renderer size in CSS pixels, captured while rendering (the badge size depends on it). */
  private readonly viewSize = new THREE.Vector2();
  private readonly tmp = new THREE.Vector3();
  private readonly captureSize = (renderer: THREE.WebGLRenderer): void => {
    renderer.getSize(this.viewSize);
  };
  private pass = 0;
  private opacity = 0;

  /** Civil tokens: tinted discs, white glyphs per role, white selection rings. Built on first use. */
  private discs: TokenLayer | null = null;
  private rings: TokenLayer | null = null;
  private readonly glyphs = new Map<CivilGlyph, TokenLayer>();
  private readonly tokenLayers: TokenLayer[] = [];
  /** Linear player colours for the token discs, by owner. */
  private readonly ownerRgb = new Map<number, THREE.Color>();
  private tokenOpacity = -1;

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.visibility = squadVisibility(world);
    this.group.name = 'strategic-icons';
    this.group.visible = false;
    scene.add(this.group);
    // Play-test icons: badge files that load late redraw their canvases in place; upload them again.
    this.unsubscribeBadgeArt = onBadgeArt(() => {
      for (const m of this.materialList) if (m.map) m.map.needsUpdate = true;
      for (const l of this.tokenLayers) if (l.material.map) l.material.map.needsUpdate = true;
    });
  }

  dispose(): void {
    this.unsubscribeBadgeArt();
    this.group.removeFromParent();
    // Three shares sprite geometry globally. Only the badge materials and token layers belong to us.
    for (const m of this.materialList) {
      m.map?.dispose();
      m.dispose();
    }
    for (const layer of this.tokenLayers) {
      layer.points.geometry.dispose();
      layer.material.map?.dispose();
      layer.material.dispose();
    }
  }

  /** Viewport size in CSS pixels. Game calls this on resize so badges keep their pixel size. */
  setViewportSize(width: number, height: number): void {
    this.viewSize.set(width, height);
  }

  /** Queue the two point programs and a representative badge without revealing any squads. */
  prepareZoom(compile: (object: THREE.Object3D) => void, renderer: Pick<THREE.WebGLRenderer, 'initTexture'>): void {
    this.ensureTokens();
    this.glyphLayer('citizen');
    this.glyphLayer('scout');
    compile(this.group);
    for (const layer of this.tokenLayers) if (layer.material.map) renderer.initTexture(layer.material.map);
    // All the shields share one program, even in a match starting with only civilians.
    const color = playerColor(this.world.players, 0);
    compile(new THREE.Sprite(this.material(color, 'spear', false, 'none')));
  }

  sync(alpha: number, selection: Selection, strategicT: number, camera: THREE.Camera): void {
    if (strategicT <= 0) {
      this.group.visible = false;
      // Squads destroyed while zoomed in still lose their icons (only runs when one is gone).
      if (this.icons.size > this.militaryCount()) this.sweepGone();
      return;
    }
    this.group.visible = true;
    const opacity = Math.min(1, strategicT);
    if (opacity !== this.opacity) {
      this.opacity = opacity;
      for (const m of this.materialList) m.opacity = opacity;
    }

    // With sizeAttenuation off, a sprite of scale s covers s * P[5] in NDC height at any distance.
    const viewH = this.viewSize.y > 0 ? this.viewSize.y : window.innerHeight || 1;
    const proj = camera.projectionMatrix.elements;
    const p0 = Math.abs(proj[0]!) || 1;
    const p5 = Math.abs(proj[5]!) || 1;
    const base = (2 * ICON_PX) / (p5 * viewH);
    // Off-screen test margin in NDC: a full selected badge, so nothing pops at the screen edge.
    const marginX = base * SELECTED_SCALE * p0;
    const marginY = base * SELECTED_SCALE * p5;
    // The camera moved this frame; make its view matrix current before culling.
    camera.updateMatrixWorld();
    const viewInv = camera.matrixWorldInverse;
    const projM = camera.projectionMatrix;

    const map = this.world.map;
    const squads = this.world.squads;
    const visibility = this.visibility;
    const now = this.world.time - (1 - alpha) * SIM_DT;
    const pass = ++this.pass;
    let military = 0;
    for (const layer of this.tokenLayers) layer.begin();
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      const civil = sq.type.role !== 'military';
      let icon: Icon | undefined;
      if (!civil) {
        military++;
        icon = this.icons.get(sq.id);
        const glyph = glyphOf(sq.type);
        const generalId = glyph === 'general' ? sq.type.id : undefined;
        if (!icon) {
          icon = this.createIcon(sq.owner, glyph, generalId);
          this.icons.set(sq.id, icon);
        } else if (icon.glyph !== glyph || icon.generalId !== generalId) {
          icon.glyph = glyph;
          icon.generalId = generalId;
          icon.sprite.material = this.material(icon.color, glyph, icon.isSelected, icon.mark, generalId);
        }
        icon.seen = pass;
      }
      if (sq.destroyed) {
        if (icon) icon.sprite.visible = false;
        continue;
      }
      // Out of sight: civil tokens go at once, badges shrink away.
      const presence = civil ? (visibility.shown(sq) ? 1 : 0) : visibility.fade(sq, now);
      if (presence <= 0) {
        if (icon) icon.sprite.visible = false;
        continue;
      }

      // Interpolated centre of the live soldiers.
      let sx = 0;
      let sz = 0;
      let n = 0;
      const list = sq.soldiers;
      for (let j = 0; j < list.length; j++) {
        const so = list[j]!;
        if (!so.alive) continue;
        sx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
        sz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
        n++;
      }
      if (n === 0) {
        if (icon) icon.sprite.visible = false;
        continue;
      }
      const x = sx / n;
      const z = sz / n;
      const y = surfaceAt(map, x, z) + LIFT;

      if (civil) {
        // The GPU clips points off screen; no culling needed for a handful of draw calls.
        this.pushToken(sq, x, y, z, selection.has(sq.id));
        continue;
      }
      const sprite = icon!.sprite;

      // Cull off-screen badges with a margin so they never pop at the screen edge.
      const v = this.tmp.set(x, y, z).applyMatrix4(viewInv);
      if (v.z >= 0) {
        sprite.visible = false;
        continue;
      }
      v.applyMatrix4(projM);
      if (v.x < -1 - marginX || v.x > 1 + marginX || v.y < -1 - marginY || v.y > 1 + marginY) {
        sprite.visible = false;
        continue;
      }

      sprite.visible = true;
      sprite.position.set(x, y, z);
      const sel = selection.has(sq.id);
      const mark = markOf(sq);
      const ic = icon!;
      if (sel !== ic.isSelected || mark !== ic.mark) {
        ic.isSelected = sel;
        ic.mark = mark;
        sprite.material = this.material(ic.color, ic.glyph, sel, mark, ic.generalId);
        sprite.renderOrder = sel ? RENDER_ORDER + 1 : RENDER_ORDER;
      }
      const s = (sel ? base * SELECTED_SCALE : base) * presence;
      sprite.scale.set(s, s, 1);
    }
    for (const layer of this.tokenLayers) layer.commit();
    this.styleTokens(opacity);

    if (this.icons.size > military) this.sweep(pass);
  }

  /** Squads that draw a badge sprite (everything but civil units). */
  private militaryCount(): number {
    let n = 0;
    const squads = this.world.squads;
    for (let i = 0; i < squads.length; i++) if (squads[i]!.type.role === 'military') n++;
    return n;
  }

  /** Queue a civil unit's token: tinted disc, role glyph, and a ring when selected. */
  private pushToken(sq: Squad, x: number, y: number, z: number, selected: boolean): void {
    const role = sq.type.role as CivilGlyph;
    this.ensureTokens();
    let rgb = this.ownerRgb.get(sq.owner);
    if (!rgb) {
      rgb = new THREE.Color(playerColor(this.world.players, sq.owner));
      this.ownerRgb.set(sq.owner, rgb);
    }
    if (selected) this.rings!.push(x, y, z, null);
    this.discs!.push(x, y, z, rgb);
    this.glyphLayer(role).push(x, y, z, null);
  }

  /** Token opacity follows the zoom. */
  private styleTokens(opacity: number): void {
    if (!this.discs) return;
    if (opacity !== this.tokenOpacity) {
      this.tokenOpacity = opacity;
      for (const layer of this.tokenLayers) layer.material.opacity = opacity;
    }
  }

  private ensureTokens(): void {
    if (this.discs) return;
    const ringTex = tokenTexture((ctx, s) => drawTokenRing(ctx, s));
    const discTex = tokenTexture((ctx, s) => drawTokenDisc(ctx, s, 0xffffff));
    this.rings = new TokenLayer(this.group, ringTex, false, RENDER_ORDER - 3, TOKEN_PX);
    this.discs = new TokenLayer(this.group, discTex, true, RENDER_ORDER - 2, TOKEN_PX);
    this.tokenLayers.push(this.rings, this.discs);
    this.tokenOpacity = -1;
  }

  private glyphLayer(role: CivilGlyph): TokenLayer {
    let layer = this.glyphs.get(role);
    if (!layer) {
      const r = CIVIL_ROLES.includes(role) ? role : 'citizen';
      const tex = tokenTexture((ctx, s) => drawTokenGlyph(ctx, s, r));
      layer = new TokenLayer(this.group, tex, false, RENDER_ORDER - 1, TOKEN_PX);
      layer.begin();
      this.glyphs.set(role, layer);
      this.tokenLayers.push(layer);
      this.tokenOpacity = -1;
    }
    return layer;
  }

  /** Mark the icons of squads still in the world as seen, then drop the rest. */
  private sweepGone(): void {
    const pass = ++this.pass;
    const squads = this.world.squads;
    for (let i = 0; i < squads.length; i++) {
      const icon = this.icons.get(squads[i]!.id);
      if (icon) icon.seen = pass;
    }
    this.sweep(pass);
  }

  /** Drop icons of squads that left the world. */
  private sweep(pass: number): void {
    for (const [id, icon] of this.icons) {
      if (icon.seen === pass) continue;
      this.group.remove(icon.sprite);
      this.icons.delete(id);
    }
  }

  private createIcon(owner: number, glyph: BadgeGlyph, generalId?: string): Icon {
    const color = playerColor(this.world.players, owner);
    const sprite = new THREE.Sprite(this.material(color, glyph, false, 'none', generalId));
    sprite.name = 'squad-icon';
    sprite.renderOrder = RENDER_ORDER;
    // We cull by hand with a margin; the built-in sprite test uses the tiny world scale.
    sprite.frustumCulled = false;
    sprite.raycast = noRaycast;
    sprite.onBeforeRender = this.captureSize;
    sprite.visible = false;
    this.group.add(sprite);
    return { sprite, color, glyph, generalId, isSelected: false, mark: 'none', seen: 0 };
  }

  /** Shared material per (player colour, glyph, selected, mark). Textures are drawn once, on first use. */
  private material(color: number, glyph: BadgeGlyph, selected: boolean, mark: BadgeMark, generalId?: string): THREE.SpriteMaterial {
    const key = `${color}:${generalId ?? glyph}:${selected ? 1 : 0}:${mark}`;
    let m = this.materials.get(key);
    if (m) return m;
    const tex = new THREE.CanvasTexture(badgeCanvas(TEX_SIZE, color, glyph, selected, mark, generalId));
    tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: this.opacity,
      depthTest: false,
      depthWrite: false,
      sizeAttenuation: false,
      toneMapped: false,
      fog: false,
    });
    this.materials.set(key, m);
    this.materialList.push(m);
    return m;
  }
}
