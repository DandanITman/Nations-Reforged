// Projects world points to canvas pixels with one cached view-projection matrix. Allocation free.

import * as THREE from 'three';

export class ScreenProjector {
  /** Canvas size in CSS pixels. */
  width = 1;
  height = 1;
  /** Result of the last successful project(), in canvas pixels (y down). */
  sx = 0;
  sy = 0;

  private invW = 1;
  private readonly vp = new THREE.Matrix4();

  /** Capture the camera's current view-projection and the canvas size. */
  begin(camera: THREE.Camera, width: number, height: number): void {
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  /** Project a world point into sx, sy. False when it is behind the camera or outside the depth range. */
  project(x: number, y: number, z: number): boolean {
    const e = this.vp.elements;
    const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
    if (w <= 1e-6) return false;
    const iw = 1 / w;
    const nz = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * iw;
    if (nz > 1) return false;
    const nx = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * iw;
    const ny = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * iw;
    this.invW = iw;
    this.sx = (nx * 0.5 + 0.5) * this.width;
    this.sy = (0.5 - ny * 0.5) * this.height;
    return true;
  }

  /** Vertical pixels per metre at the last projected point, for picking the whole figure up close. */
  verticalScale(): number {
    const e = this.vp.elements;
    return Math.abs((e[5]! * this.height * 0.5 - e[7]! * (this.height * 0.5 - this.sy)) * this.invW);
  }

  /** True when the last projected point lies inside the canvas. */
  onScreen(): boolean {
    return this.sx >= 0 && this.sy >= 0 && this.sx <= this.width && this.sy <= this.height;
  }
}
