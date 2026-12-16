// Two instanced draws for all visible bridges. The frame uses the regular building batch.
import * as THREE from 'three';
import { ModelBatch } from './Batch';
import { shadeArchitecture } from './finish';
import { AXLE, bridgeDeck, bridgeLink, CHAIN_X, EYE_Y, EYE_Z, HINGE, HOIST } from './kit/drawbridge';
import { Mesher } from './kit/Mesher';
import type { BuildingMaterials } from './material';

interface Placement {
  x: number; y: number; z: number;
  cos: number; sin: number;
  kx: number; kz: number;
  gx: number; gz: number;
  lift: number;
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const QUARTER = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
const PITCH = 0.25;

export class DrawbridgeMotion {
  readonly deck: ModelBatch;
  readonly links: ModelBatch;
  private readonly frame = new THREE.Matrix4();
  private readonly leaf = new THREE.Matrix4();
  private readonly link = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly anchor = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly point = new THREE.Vector3();

  constructor(parent: THREE.Group, materials: BuildingMaterials) {
    const make = (name: string, build: (m: Mesher) => void, count: number): ModelBatch => {
      const m = new Mesher();
      build(m);
      const { geometry } = m.buildArchitecture();
      shadeArchitecture(geometry);
      return new ModelBatch(parent, geometry, materials.main, materials.depth, name, count);
    };
    this.deck = make('drawbridge:deck', bridgeDeck, 4);
    this.links = make('drawbridge:links', bridgeLink, 128);
  }

  add(s: Placement, col: THREE.Color, fire: number): void {
    // Same terrain plane as the posts. Rotate about the back edge in that frame, before facing.
    const frame = this.frame.set(
      s.cos * s.kx, 0, s.sin * s.kz, s.x,
      s.gx * s.kx, 1, s.gz * s.kz, s.y,
      -s.sin * s.kx, 0, s.cos * s.kz, s.z,
      0, 0, 0, 1,
    );
    const angle = s.lift * (82 * Math.PI / 180);
    const leaf = this.leaf.makeRotationX(-angle).setPosition(0, AXLE, HINGE).premultiply(frame);
    this.deck.addMatrix(leaf.elements, 1, col.r, col.g, col.b, fire);
    // Wind the links onto each pulley as the leaf rises. Keep their size and spacing constant.
    for (let sign = -1; sign <= 1; sign += 2) {
      const x = sign * CHAIN_X;
      const anchor = this.anchor.set(x, EYE_Y, EYE_Z).applyMatrix4(leaf);
      const dir = this.direction.set(x, HOIST, HINGE).applyMatrix4(frame).sub(anchor);
      const length = dir.length();
      const link = this.link.makeRotationFromQuaternion(this.rotation.setFromUnitVectors(FORWARD, dir.normalize()));
      for (let d = 0; d < length; d += PITCH) {
        link.setPosition(this.point.copy(anchor).addScaledVector(dir, d));
        this.links.addMatrix(link.elements, 1, col.r, col.g, col.b, fire);
        link.multiply(QUARTER);
      }
    }
  }

  /** ModelBatch owns the instance data. These two geometries live outside ModelCache. */
  disposeGeometry(): void {
    this.deck.mesh.geometry.dispose();
    this.links.mesh.geometry.dispose();
  }
}
