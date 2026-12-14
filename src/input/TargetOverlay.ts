// Ground previews for the target tools (docs/TECH.md section 24.7): the Hold Area circle, a front line or
// patrol route being drawn, picked cities, the Dig In facing arrow. A 2D canvas over the view, drawn from
// ground points projected each frame while a tool is out; cleared and hidden otherwise. Allocation free.

import type * as THREE from 'three';
import type { Vec2 } from '../core/math';
import { surfaceAt } from '../sim/map/heightfield';
import type { MapData } from '../sim/map/types';
import { el } from '../ui/dom';
import { ScreenProjector } from './ScreenProjector';

/** Lift of drawn points above the walking surface (m). */
const LIFT = 0.4;
/** Segments of a drawn circle. */
const CIRCLE_SEGMENTS = 56;

export const OVERLAY_COLOR = '#f0c75e';
export const OVERLAY_BAD = '#ec5a4f';

export class TargetOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly map: MapData;
  private readonly proj = new ScreenProjector();
  private shown = false;
  private dirty = false;
  private dpr = 1;
  private w = 0;
  private h = 0;

  constructor(parent: HTMLElement, map: MapData) {
    this.map = map;
    this.canvas = el('canvas', 'rw-target-overlay');
    this.canvas.hidden = true;
    this.ctx = this.canvas.getContext('2d');
    parent.append(this.canvas);
  }

  /** Start a frame: size the canvas to the viewport and capture the camera. Returns false without a 2D context. */
  begin(camera: THREE.Camera): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = Math.max(1, Math.round(w * dpr));
      this.canvas.height = Math.max(1, Math.round(h * dpr));
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    if (!this.shown) {
      this.shown = true;
      this.canvas.hidden = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.proj.begin(camera, w, h);
    this.dirty = true;
    return true;
  }

  /** Clear and hide (no tool out). */
  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.canvas.hidden = true;
    if (this.dirty && this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.dirty = false;
  }

  /** A ground circle (a ring with a faint fill). */
  circle(x: number, z: number, r: number, color = OVERLAY_COLOR): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.beginPath();
    let open = false;
    let any = false;
    for (let i = 0; i <= CIRCLE_SEGMENTS; i++) {
      const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      if (!this.project(x + Math.sin(a) * r, z + Math.cos(a) * r)) {
        open = false;
        continue;
      }
      if (open) ctx.lineTo(this.proj.sx, this.proj.sy);
      else ctx.moveTo(this.proj.sx, this.proj.sy);
      open = true;
      any = true;
    }
    if (!any) return;
    ctx.fillStyle = 'rgba(240, 199, 94, 0.08)';
    ctx.fill();
    this.stroke(color, false);
  }

  /** A polyline over the ground, with an optional live end point and a dashed closing leg (patrol loops). */
  polyline(points: readonly Vec2[], liveX: number, liveZ: number, closed: boolean, color = OVERLAY_COLOR): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const live = Number.isFinite(liveX);
    const n = points.length + (live ? 1 : 0);
    if (n < 1) return;
    ctx.beginPath();
    let open = false;
    for (let i = 0; i < n; i++) {
      const p = i < points.length ? points[i]! : null;
      const x = p ? p.x : liveX;
      const z = p ? p.z : liveZ;
      if (!this.project(x, z)) {
        open = false;
        continue;
      }
      if (open) ctx.lineTo(this.proj.sx, this.proj.sy);
      else ctx.moveTo(this.proj.sx, this.proj.sy);
      open = true;
    }
    this.stroke(color, false);
    if (closed && n >= 3) {
      const a = points[0]!;
      const lastX = live ? liveX : points[points.length - 1]!.x;
      const lastZ = live ? liveZ : points[points.length - 1]!.z;
      ctx.beginPath();
      if (this.project(lastX, lastZ)) {
        ctx.moveTo(this.proj.sx, this.proj.sy);
        if (this.project(a.x, a.z)) ctx.lineTo(this.proj.sx, this.proj.sy);
      }
      this.stroke(color, true);
    }
    for (const p of points) this.dot(p.x, p.z, color);
  }

  /** A small dot on the ground. */
  dot(x: number, z: number, color = OVERLAY_COLOR): void {
    const ctx = this.ctx;
    if (!ctx || !this.project(x, z)) return;
    ctx.beginPath();
    ctx.arc(this.proj.sx, this.proj.sy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.stroke();
  }

  /** A numbered marker (picked cities in Chain Conquest order). */
  badge(x: number, z: number, n: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.project(x, z)) return;
    const sx = this.proj.sx;
    const sy = this.proj.sy - 18;
    ctx.beginPath();
    ctx.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 15, 20, 0.85)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = OVERLAY_COLOR;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(n < 10 ? DIGITS[n]! : String(n), sx, sy + 0.5);
  }

  /** An arrow on the ground from (ax, az) toward (bx, bz) (the Dig In facing). */
  arrow(ax: number, az: number, bx: number, bz: number, color = OVERLAY_COLOR): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.project(ax, az)) return;
    const x0 = this.proj.sx;
    const y0 = this.proj.sy;
    if (!this.project(bx, bz)) return;
    const x1 = this.proj.sx;
    const y1 = this.proj.sy;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ux = dx / len;
    const uy = dy / len;
    const head = Math.min(16, len * 0.4);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.moveTo(x1 - ux * head - uy * head * 0.6, y1 - uy * head + ux * head * 0.6);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 - ux * head + uy * head * 0.6, y1 - uy * head - ux * head * 0.6);
    this.stroke(color, false);
  }

  private project(x: number, z: number): boolean {
    return this.proj.project(x, surfaceAt(this.map, x, z) + LIFT, z);
  }

  /** Dark under-stroke then the colour, so lines read on any ground. */
  private stroke(color: string, dashed: boolean): void {
    const ctx = this.ctx!;
    ctx.setLineDash(dashed ? DASH : NO_DASH);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.stroke();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
}

const DASH: number[] = [7, 6];
const NO_DASH: number[] = [];
const DIGITS: readonly string[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
