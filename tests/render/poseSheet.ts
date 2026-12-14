// Dev tool: rasterise stick-figure pose sheets to PNG (no dependencies), to look at authored clips.

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { sampleAct, type ActClip } from '../../src/render/units/anim/act';
import type { V3 } from '../../src/render/units/anim/armIk';
import { bonePoint, BONES_SIZE, GRIP, HEEL, MAT_SIZE, solvePose, TOE } from '../../src/render/units/rig';

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

export class Canvas {
  readonly px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Uint8Array(w * h * 3).fill(250);
  }

  dot(x: number, y: number, r: number, c: readonly number[]): void {
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(this.w - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(this.h - 1, Math.ceil(y + r));
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        if ((i - x) ** 2 + (j - y) ** 2 > r * r) continue;
        const o = (j * this.w + i) * 3;
        this.px[o] = c[0]!;
        this.px[o + 1] = c[1]!;
        this.px[o + 2] = c[2]!;
      }
    }
  }

  line(ax: number, ay: number, bx: number, by: number, r: number, c: readonly number[]): void {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(0.5, r * 0.6)));
    for (let k = 0; k <= n; k++) this.dot(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, r, c);
  }

  save(path: string): void {
    const stride = this.w * 3 + 1;
    const raw = Buffer.alloc(stride * this.h);
    for (let j = 0; j < this.h; j++) {
      raw[j * stride] = 0;
      Buffer.from(this.px.buffer, this.px.byteOffset + j * this.w * 3, this.w * 3).copy(raw, j * stride + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', new Uint8Array(0)),
    ]);
    writeFileSync(path, png);
  }
}

export interface Hands {
  axisR: V3 | null;
  reachR: number;
  axisL: V3 | null;
  reachL: number;
}

const m = new Float32Array(BONES_SIZE);
const P = (b: number, p: readonly [number, number, number]): number[] => {
  const o = { x: 0, y: 0, z: 0 };
  bonePoint(m, b, p, o);
  return [o.x, o.y, o.z];
};
const J = (b: number): number[] => [m[b * MAT_SIZE + 3]!, m[b * MAT_SIZE + 7]!, m[b * MAT_SIZE + 11]!];
const rot = (b: number, a: V3): number[] => {
  const o = b * MAT_SIZE;
  return [
    m[o]! * a[0] + m[o + 1]! * a[1] + m[o + 2]! * a[2],
    m[o + 4]! * a[0] + m[o + 5]! * a[1] + m[o + 6]! * a[2],
    m[o + 8]! * a[0] + m[o + 9]! * a[1] + m[o + 10]! * a[2],
  ];
};

const BLUE = [40, 110, 220];
const RED = [220, 60, 40];
const INK = [40, 40, 40];

/** Draw one pose: left a 3/4 view from the front right, right a side view (facing right). */
export function drawPose(cv: Canvas, cx: number, cy: number, scale: number, pose: Float32Array, hands: Hands, lying = false): void {
  solvePose(pose, m);
  drawSolved(cv, cx, cy, scale, hands, lying, false);
}

/** Draw a bone set as is (heights kept: y = 0 is the ground). */
export function drawBones(cv: Canvas, cx: number, cy: number, scale: number, bones: Float32Array, hands: Hands): void {
  m.set(bones);
  drawSolved(cv, cx, cy, scale, hands, false, true);
}

function drawSolved(cv: Canvas, cx: number, cy: number, scale: number, hands: Hands, lying: boolean, raw: boolean): void {
  const pts: number[][] = [];
  const add = (p: number[]): number[] => {
    pts.push(p);
    return p;
  };
  const pel = add(J(0));
  const neck = add(J(2));
  const head = add(P(2, [0, 0.3, 0]));
  const nose = add(P(2, [0, 0.14, 0.16]));
  const shL = add(J(3));
  const elL = add(J(4));
  const fiL = add(P(4, GRIP));
  const shR = add(J(5));
  const elR = add(J(6));
  const fiR = add(P(6, GRIP));
  const hiL = add(J(7));
  const knL = add(J(8));
  const heL = add(P(8, HEEL));
  const toL = add(P(8, TOE));
  const hiR = add(J(9));
  const knR = add(J(10));
  const heR = add(P(10, HEEL));
  const toR = add(P(10, TOE));
  let low = Math.min(heL[1]!, toL[1]!, heR[1]!, toR[1]!);
  if (lying) for (const p of pts) low = Math.min(low, p[1]! - 0.1);
  if (raw) low = 0;
  for (const p of pts) p[1] = p[1]! - low;
  const wR = hands.axisR ? rot(6, hands.axisR) : null;
  const wL = hands.axisL ? rot(4, hands.axisL) : null;
  const yaw = (-35 * Math.PI) / 180;
  const views: [number, (p: number[]) => [number, number]][] = [
    [
      cx - scale * 0.85,
      (p) => {
        const x = p[0]! * Math.cos(yaw) + p[2]! * Math.sin(yaw);
        const z = -p[0]! * Math.sin(yaw) + p[2]! * Math.cos(yaw);
        return [-x, p[1]! - z * 0.18];
      },
    ],
    [cx + scale * 0.85, (p) => [p[2]!, p[1]!]],
  ];
  for (const [ox, proj] of views) {
    const S = (p: number[]): [number, number] => {
      const [x, y] = proj(p);
      return [ox + x * scale, cy - y * scale];
    };
    const ln = (a: number[], b: number[], r: number, c: readonly number[]): void => {
      const [ax, ay] = S(a);
      const [bx, by] = S(b);
      cv.line(ax, ay, bx, by, r, c);
    };
    cv.line(ox - scale * 0.8, cy, ox + scale * 0.8, cy, 1, [190, 190, 190]);
    ln(pel, neck, 4, INK);
    ln(neck, head, 5, INK);
    ln(shL, shR, 3, INK);
    ln(hiL, hiR, 3, INK);
    ln(shL, elL, 3, BLUE);
    ln(elL, fiL, 3, BLUE);
    ln(shR, elR, 3, RED);
    ln(elR, fiR, 3, RED);
    ln(hiL, knL, 3, BLUE);
    ln(knL, heL, 3, BLUE);
    ln(heL, toL, 2, BLUE);
    ln(hiR, knR, 3, RED);
    ln(knR, heR, 3, RED);
    ln(heR, toR, 2, RED);
    ln(head, nose, 2, [0, 160, 0]);
    if (wR) {
      const r = Math.min(hands.reachR, 1.6);
      const tip = [fiR[0]! + wR[0]! * r, fiR[1]! + wR[1]! * r, fiR[2]! + wR[2]! * r];
      const butt = [fiR[0]! - wR[0]! * 0.4, fiR[1]! - wR[1]! * 0.4, fiR[2]! - wR[2]! * 0.4];
      ln(butt, tip, 2, [150, 100, 30]);
      const [tx, ty] = S(tip);
      cv.dot(tx, ty, 4, [230, 170, 0]);
    }
    if (wL) {
      const r = Math.min(hands.reachL, 1.2);
      const tip = [fiL[0]! + wL[0]! * r, fiL[1]! + wL[1]! * r, fiL[2]! + wL[2]! * r];
      const butt = [fiL[0]! - wL[0]! * r * 0.6, fiL[1]! - wL[1]! * r * 0.6, fiL[2]! - wL[2]! * r * 0.6];
      ln(butt, tip, 2, [120, 60, 160]);
    }
  }
}

/** One row per clip (wrapping every `wrap` keys): its keys (or evenly spaced samples) across. */
export function sheet(path: string, clips: readonly ActClip[], hands: Hands, samples = 0, lying = false, wrap = 6): void {
  const cellW = 330;
  const cellH = 300;
  const scale = 105;
  const counts = clips.map((c) => (samples > 0 ? samples : c.keys.length));
  const rowsOf = counts.map((n) => Math.ceil(n / wrap));
  const rows = rowsOf.reduce((a, b) => a + b, 0);
  const cols = Math.min(wrap, Math.max(...counts));
  const cv = new Canvas(cellW * cols, cellH * rows);
  for (let i = 1; i < cols; i++) cv.line(i * cellW, 0, i * cellW, cellH * rows, 1, [120, 120, 200]);
  const tmp = new Float32Array(36);
  let row = 0;
  clips.forEach((c, ci) => {
    const n = counts[ci]!;
    cv.line(0, row * cellH, cellW * cols, row * cellH, 2, [60, 60, 160]);
    for (let i = 0; i < n; i++) {
      if (samples > 0) sampleAct(c, (c.dur * i) / (n - 1), tmp);
      else tmp.set(c.keys[i]!.pose);
      const r = row + Math.floor(i / wrap);
      drawPose(cv, (i % wrap) * cellW + cellW / 2, r * cellH + cellH - 22, scale, tmp, hands, lying);
    }
    row += rowsOf[ci]!;
  });
  cv.save(path);
}
