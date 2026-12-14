import { describe, expect, it } from 'vitest';
import { ROSTER, unitForAge } from '../../src/data/roster';
import { getUnitType, UNIT_TYPES, type UnitLine } from '../../src/data/units';
import { ClipBaker, likelyTypes } from '../../src/render/units/anim/clipBaker';
import { typeSet } from '../../src/render/units/anim/typeSet';
import { buildVisual } from '../../src/render/units/build';
import { VISUALS } from '../../src/render/units/visuals';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** Every object in `v` is plain data (what a worker can post back without losing methods). */
function plainOnly(v: unknown, path: string, out: string[]): void {
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'function') out.push(path);
    return;
  }
  if (ArrayBuffer.isView(v)) return;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (Array.isArray(v)) v.forEach((x, i) => plainOnly(x, `${path}[${i}]`, out));
  else if (proto !== Object.prototype && proto !== null) out.push(`${path} (${(v as object).constructor?.name})`);
  else for (const [k, x] of Object.entries(v)) plainOnly(x, `${path}.${k}`, out);
}

describe('clip baker (perf)', () => {
  it('foresees each line unit for this age and the next, without beasts or repeats', () => {
    const list = likelyTypes('england', 2);
    expect(new Set(list).size).toBe(list.length);
    for (const line of Object.keys(ROSTER.england) as UnitLine[]) {
      for (const age of [2, 3]) {
        const id = unitForAge('england', line, age);
        if (id !== null && getUnitType(id).mount !== 'beast') expect(list).toContain(id);
      }
    }
    for (const id of list) expect(getUnitType(id).mount).not.toBe('beast');
    expect(likelyTypes('england', 2)).toBe(list);
  });

  it('bakes sets of plain data that survive a worker post unchanged', () => {
    const ids = [...likelyTypes('japan', 3), ...likelyTypes('rome', 5)].slice(0, 12);
    expect(ids.length).toBeGreaterThan(4);
    for (const id of ids) {
      const type = getUnitType(id);
      const set = typeSet(type, buildVisual(VISUALS[type.visual]));
      const bad: string[] = [];
      plainOnly(set, id, bad);
      expect(bad).toEqual([]);
      expect(structuredClone(set)).toEqual(set);
      // The same set as a second bake on a fresh visual (the worker builds its own).
      expect(typeSet(type, buildVisual(VISUALS[type.visual]))).toEqual(set);
    }
  });

  it('stays idle without workers, so sets are baked on the main thread as before', () => {
    const baker = new ClipBaker();
    expect(baker.active).toBe(false);
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    baker.foresee(world, 2, () => false);
    expect(baker.take(UNIT_TYPES[0]!.id)).toBeUndefined();
    expect(baker.delivered).toBe(0);
    baker.dispose();
  });
});
