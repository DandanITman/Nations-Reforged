import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NATIONS } from '../../src/data/nations';
import { Townspeople, type TownRole } from '../../src/render/buildings/townspeople';
import { townCostume, townGoods } from '../../src/render/buildings/townspeopleKit';
import { poseVisitor } from '../../src/render/buildings/townspeoplePose';
import { buildVisual, GROUP_STRIDE, Paint } from '../../src/render/units/build';
import { Bone, bonePoint, BONES_SIZE, GRIP, HEEL, POSE_SIZE, TOE } from '../../src/render/units/rig';

const roles = Object.keys(townGoods) as TownRole[];

describe('courtyard visitors', () => {
  it('keeps all jobs in one painted unit mesh for each nation', () => {
    for (const { id } of Object.values(NATIONS)) {
      const { geometry, triangles } = buildVisual(townCostume(id));
      const part = geometry.getAttribute('rwPart');
      const groups = new Set<number>();
      let team = false;
      for (let i = 0; i < part.count; i++) {
        groups.add(Math.floor(part.getX(i) / GROUP_STRIDE));
        if (part.getY(i) === Paint.Player) team = true;
      }
      expect(groups).toEqual(new Set(Object.values(townGoods)));
      expect(team).toBe(true);
      expect(triangles).toBeLessThan(1500);
      geometry.dispose();
    }
  });

  it('preserves every transform when a crowd grows and clears both passes on hide', () => {
    const group = new THREE.Group();
    const people = new Townspeople(group);
    people.begin(1);
    people.end();
    expect(group.children).toHaveLength(0);
    people.begin(2);
    for (let i = 0; i < 96; i++) people.add(i + 1, 2, 3, i, 'rome', 0xcc4400, i, roles[i % roles.length], i / 2, true);
    people.end(0.7);
    expect(people.drawCalls).toBe(2);
    const meshes = group.children[0].children as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      expect(mesh.count).toBe(96);
      expect(mesh.castShadow).toBe(false);
      for (let i = 0; i < 96; i++) expect(mesh.instanceMatrix.array[i * 16 + 12]).toBe(i + 1);
    }
    people.begin(3);
    people.end();
    expect(people.visible).toBe(0);
    expect(group.children[0].visible).toBe(false);
    people.dispose();
    expect(group.children).toHaveLength(0);
  });

  it('plants the lowest heel or toe and keeps hands at the basket through a full step', () => {
    const pose = new Float32Array(POSE_SIZE), bones = new Float32Array(BONES_SIZE);
    const point = new THREE.Vector3(), rim = new THREE.Vector3();
    const left = new THREE.Box3();
    for (let i = 0; i < 48; i++) {
      poseVisitor(pose, bones, 'basket', i / 24, 0.32, i / 24, 1);
      let low = Infinity;
      for (const foot of [Bone.ShinL, Bone.ShinR]) {
        for (const sole of [HEEL, TOE]) {
          bonePoint(bones, foot, sole, point);
          low = Math.min(low, point.y);
          if (foot === Bone.ShinL) left.expandByPoint(point);
        }
      }
      expect(low).toBeCloseTo(0, 5);
      for (const side of [-1, 1]) {
        bonePoint(bones, side === 1 ? Bone.ForearmL : Bone.ForearmR, GRIP, point);
        bonePoint(bones, Bone.Torso, [0.215 * side, 0.098, 0.382], rim);
        expect(point.distanceTo(rim)).toBeLessThan(0.05);
      }
    }
    expect(left.max.z - left.min.z).toBeGreaterThan(0.6);
    expect(left.max.y).toBeGreaterThan(0.1);
  });

  it('reaches out to sell, writes on the tablet and gestures while chatting', () => {
    const pose = new Float32Array(POSE_SIZE), bones = new Float32Array(BONES_SIZE);
    const hand = new THREE.Vector3();
    for (const role of ['seller', 'scribe', 'talk'] as const) {
      const range = new THREE.Box3();
      for (let i = 0; i < 72; i++) {
        poseVisitor(pose, bones, role, i / 10, 0.4, 0, 0);
        bonePoint(bones, Bone.ForearmR, GRIP, hand);
        range.expandByPoint(hand);
      }
      expect(range.max.x - range.min.x).toBeGreaterThan(0.1);
      expect(range.max.z - range.min.z).toBeGreaterThan(role === 'scribe' ? 0.12 : 0.24);
    }
  });
});
