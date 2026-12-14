// Building models (docs/TECH.md 22.4 and 23.4): every kit type (city buildings and standalone forts) x
// nation x era builds valid geometry inside its footprint, caching works, sites and rubble build, and
// the shader patches apply. Wall pieces are drawn by render/forts (tests/render/forts*.test.ts); their
// nominal-size stand-ins here only need to build. Wonders and map sites keep their own look whatever
// the era (tests/render/wonders.test.ts and buildingsSites.test.ts).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { patchDepthShader, patchMainShader } from '../../src/render/buildings/material';
import { buildModel, buildRubbleModel, buildSiteModel, ModelCache, MODEL_KEYS, modelKey, NATION_IDS, TYPE_IDS, type BuildingModel } from '../../src/render/buildings/models';
import { Layer, TWO_SIDED } from '../../src/render/buildings/kit/Mesher';

/** Slack for footprint checks (m). */
const EPS = 1e-3;

/** Types with an authored kit model per era: city buildings and standalone forts. */
const KIT_TYPES = TYPE_IDS.filter((t) => BUILDINGS[t].kind === 'normal' || BUILDINGS[t].kind === 'fort');
const PIECE_TYPES = TYPE_IDS.filter((t) => BUILDINGS[t].kind === 'piece');

function checkGeometry(m: BuildingModel, w: number, d: number): void {
  const g = m.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = g.getAttribute('color');
  const info = g.getAttribute('bInfo');
  expect(pos.count).toBeGreaterThan(0);
  expect(pos.count % 3).toBe(0);
  expect(nor.count).toBe(pos.count);
  expect(col.count).toBe(pos.count);
  expect(info.count).toBe(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error(`non-finite vertex ${i}`);
    if (Math.abs(x) > w / 2 + EPS || Math.abs(z) > d / 2 + EPS) throw new Error(`vertex ${i} outside footprint: ${x.toFixed(3)}, ${z.toFixed(3)}`);
    expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
    const c = col.getX(i) + col.getY(i) + col.getZ(i);
    if (!(c >= 0 && c < 6)) throw new Error(`bad colour at ${i}`);
    const paint = info.getX(i);
    // Two-sided cloth carries a flag on top of its layer.
    const layer = Math.round(info.getY(i));
    const flag = info.getY(i) - layer;
    if (paint !== 0 && paint !== 1) throw new Error(`bad paint ${paint}`);
    if (layer !== Layer.Core && layer !== Layer.Prop && layer !== Layer.Site) throw new Error(`bad layer ${layer}`);
    if (flag !== 0 && flag !== TWO_SIDED) throw new Error(`bad two-sided flag ${flag}`);
    if (!(Math.abs(info.getZ(i)) <= 1)) throw new Error(`bad sway ${info.getZ(i)}`);
  }
}

describe('building models', () => {
  for (const type of KIT_TYPES) {
    for (const nation of NATION_IDS) {
      it(`${type} ${nation}: 4 eras build inside the footprint`, () => {
        const def = BUILDINGS[type];
        const tris: number[] = [];
        for (let era = 1; era <= 4; era++) {
          const m = buildModel(type, nation, era);
          checkGeometry(m, def.w, def.d);
          // Authored inside the footprint: the safety fit barely scales, if at all.
          expect(m.fit, `${type} ${nation} era ${era} fit`).toBeGreaterThan(0.97);
          expect(m.triangles).toBeGreaterThan(80);
          expect(m.triangles, `${type} ${nation} era ${era}`).toBeLessThan(6000);
          expect(m.height).toBeGreaterThan(type === 'farm' ? 1.5 : 2.5);
          expect(m.radius).toBeGreaterThan(m.height / 2);
          tris.push(m.triangles);
          m.geometry.dispose();
        }
        // Eras change the model (materials and forms), so the four are not all the same size.
        expect(new Set(tris).size).toBeGreaterThan(1);
      });
    }
  }

  it('wall piece stand-ins build finite geometry fitted to their nominal footprint', () => {
    for (const type of PIECE_TYPES) {
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const m = buildModel(type, nation, era);
          checkGeometry(m, BUILDINGS[type].w, BUILDINGS[type].d);
          expect(m.triangles).toBeGreaterThan(30);
          m.geometry.dispose();
        }
      }
    }
  });

  it('every building shows the owner colour somewhere', () => {
    for (const type of KIT_TYPES) {
      for (const nation of NATION_IDS) {
        for (const era of [1, 4]) {
          const m = buildModel(type, nation, era);
          const info = m.geometry.getAttribute('bInfo');
          let player = 0;
          for (let i = 0; i < info.count; i++) if (info.getX(i) === 1) player++;
          expect(player / 3, `${type} ${nation} ${era}`).toBeGreaterThan(1);
          m.geometry.dispose();
        }
      }
    }
  });

  it('keeps the stable low, the paired barracks standards visible and the temple tallest at strategic zoom', () => {
    for (const nation of NATION_IDS) for (let era = 1; era <= 4; era++) {
      const stable = buildModel('stable', nation, era);
      const barracks = buildModel('barracks', nation, era);
      const temple = buildModel('temple', nation, era);
      const label = `${nation} era ${era}`;
      // Small yard props disappear first. Both standards must still clear the stable's roofline.
      const info = barracks.geometry.getAttribute('bInfo');
      const pos = barracks.geometry.getAttribute('position');
      const standards = new Set<number>();
      for (let i = 0; i < pos.count; i++) {
        if (Math.round(info.getY(i)) !== Layer.Core || info.getX(i) !== 1) continue;
        if (pos.getZ(i) > 0 && pos.getY(i) > stable.height + 0.5) standards.add(Math.sign(pos.getX(i)));
      }
      expect(standards, label).toEqual(new Set([-1, 1]));
      let shrineHeight = 0;
      const shrine = temple.geometry.getAttribute('position');
      const layers = temple.geometry.getAttribute('bInfo');
      for (let i = 0; i < shrine.count; i++) {
        if (Math.round(layers.getY(i)) === Layer.Core) shrineHeight = Math.max(shrineHeight, shrine.getY(i));
      }
      expect(shrineHeight, label).toBeGreaterThan(barracks.height + 0.5);
      stable.geometry.dispose();
      barracks.geometry.dispose();
      temple.geometry.dispose();
    }
  });

  it('the Town Hall is the biggest and tallest-bannered building of each nation and era', () => {
    // City buildings only: standalone forts stand apart and may be as big, and a nation's signature
    // building (play-test round 10b: keep, castra, relay station, stables) is meant to rival the hall.
    const city = TYPE_IDS.filter((t) => BUILDINGS[t].kind === 'normal' && BUILDINGS[t].nation === undefined);
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        const hall = buildModel('town_hall', nation, era);
        for (const type of city) {
          if (type === 'town_hall') continue;
          const m = buildModel(type, nation, era);
          expect(hall.radius, `${nation} ${era} vs ${type}`).toBeGreaterThan(m.radius * 0.9);
          m.geometry.dispose();
        }
        expect(hall.height).toBeGreaterThan(7);
        hall.geometry.dispose();
      }
    }
  });

  it('banners sway: flags carry sway weights', () => {
    const m = buildModel('town_hall', 'england', 3);
    const info = m.geometry.getAttribute('bInfo');
    let sway = 0;
    for (let i = 0; i < info.count; i++) if (info.getZ(i) !== 0) sway++;
    expect(sway).toBeGreaterThan(12);
  });

  it('banner cloth is marked two-sided, walls are not', () => {
    for (const nation of NATION_IDS) {
      const m = buildModel('town_hall', nation, 2);
      const info = m.geometry.getAttribute('bInfo');
      let two = 0;
      for (let i = 0; i < info.count; i++) if (Math.abs(info.getY(i) - Math.round(info.getY(i))) > 0.1) two++;
      // Both faces of every cloth panel are flagged; most vertices are ordinary one-sided faces.
      expect(two, nation).toBeGreaterThan(12);
      expect(two % 6, nation).toBe(0);
      expect(two, nation).toBeLessThan(info.count / 4);
    }
  });

  it('model keys are dense and unique', () => {
    const seen = new Set<number>();
    for (const type of TYPE_IDS) {
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const k = modelKey(type, nation, era);
          expect(k).toBeGreaterThanOrEqual(0);
          expect(k).toBeLessThan(MODEL_KEYS);
          seen.add(k);
        }
      }
    }
    expect(seen.size).toBe(MODEL_KEYS);
    expect(MODEL_KEYS).toBe(TYPE_IDS.length * NATION_IDS.length * 4);
    // Out-of-range eras clamp.
    expect(modelKey('farm', 'egypt', 0)).toBe(modelKey('farm', 'egypt', 1));
    expect(modelKey('farm', 'egypt', 9)).toBe(modelKey('farm', 'egypt', 4));
  });
});

describe('model cache', () => {
  it('builds lazily and returns the same model on the next call', () => {
    const cache = new ModelCache();
    expect(cache.built).toBe(0);
    const a = cache.model('barracks', 'japan', 2);
    expect(cache.built).toBe(1);
    const b = cache.model('barracks', 'japan', 2);
    expect(b).toBe(a);
    expect(cache.built).toBe(1);
    const c = cache.model('barracks', 'japan', 3);
    expect(c).not.toBe(a);
    expect(cache.site('barracks', 'japan', 2)).toBe(cache.site('barracks', 'japan', 2));
    expect(cache.ruin('barracks', 'japan', 2)).toBe(cache.ruin('barracks', 'japan', 2));
    expect(cache.crop('egypt')).toBe(cache.crop('egypt'));
    expect(cache.built).toBe(5);
    cache.dispose();
    expect(cache.built).toBe(0);
    expect(cache.model('barracks', 'japan', 2)).not.toBe(a);
  });
});

describe('sites, rubble and crops', () => {
  it('shows the shed frame above an unstarted field in every nation and era', () => {
    for (const nation of NATION_IDS) for (let era = 1; era <= 4; era++) {
      const site = buildSiteModel('farm', nation, era);
      const info = site.geometry.getAttribute('bInfo');
      const pos = site.geometry.getAttribute('position');
      let frame = 0;
      for (let i = 0; i < pos.count; i++) {
        if (info.getY(i) === Layer.Site && pos.getX(i) < -2 && pos.getZ(i) > 2 && pos.getY(i) > 1.8) frame++;
      }
      expect(frame, `${nation} era ${era}`).toBeGreaterThan(24);
      site.geometry.dispose();
    }
  });

  const pick: [BuildingTypeId, NationId, number][] = [
    ['town_hall', 'japan', 3],
    ['farm', 'egypt', 1],
    ['mine', 'england', 4],
    ['barracks', 'japan', 3],
    ['stable', 'rome', 2],
    ['temple', 'egypt', 2],
    ['siege_works', 'japan', 1],
    ['university', 'england', 2],
  ];
  for (const [type, nation, era] of pick) {
    it(`${type} ${nation} ${era}: site has scaffolding inside the footprint, rubble builds`, () => {
      const def = BUILDINGS[type];
      const site = buildSiteModel(type, nation, era);
      checkGeometry(site, def.w, def.d);
      const info = site.geometry.getAttribute('bInfo');
      let extra = 0;
      for (let i = 0; i < info.count; i++) if (info.getY(i) === Layer.Site) extra++;
      expect(extra / 3).toBeGreaterThan(type === 'farm' ? 10 : 100);
      const ruin = buildRubbleModel(type, nation, era);
      checkGeometry(ruin, def.w, def.d);
      const whole = buildModel(type, nation, era);
      expect(ruin.height).toBeLessThan(whole.height);
    });
  }

  it('crop layers sit inside the farm field and grow from y = 0', () => {
    const cache = new ModelCache();
    const def = BUILDINGS.farm;
    for (const nation of NATION_IDS) {
      const c = cache.crop(nation);
      checkGeometry(c, def.w, def.d);
      const pos = c.geometry.getAttribute('position');
      let minY = Infinity;
      for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i));
      expect(minY).toBeGreaterThanOrEqual(-1e-6);
      expect(c.height).toBeGreaterThan(0.7);
      expect(c.height).toBeLessThan(1.3);
      // Crops take their colour per farm (paint 1 on every vertex), on the prop layer.
      const info = c.geometry.getAttribute('bInfo');
      for (let i = 0; i < info.count; i += 97) {
        expect(info.getX(i)).toBe(1);
        expect(info.getY(i)).toBe(Layer.Prop);
      }
    }
    cache.dispose();
  });
});

describe('building shaders', () => {
  it('patch the Lambert and depth shaders', () => {
    for (const site of [false, true]) {
      const s = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
      patchMainShader(s, site);
      expect(s.vertexShader).toContain('attribute vec4 iData;');
      expect(s.vertexShader).toContain('gl_Position.z -= bDepth');
      expect(s.vertexShader).toContain('vColor.rgb = mix( vColor.rgb, vColor.rgb * iData.rgb, bInfo.x );');
      expect(s.vertexShader).not.toContain('#include <begin_vertex>');
      expect(s.fragmentShader).toContain('vBY > vBClip');
      expect(s.fragmentShader).toContain('vBClip < 9000.0');
      expect(s.fragmentShader).toContain('uStrategic');
      expect(s.fragmentShader.includes('gl_FrontFacing')).toBe(site);
      // three defines USE_INSTANCING for the vertex stage only: the fragment clip must not depend on it.
      const frag = s.fragmentShader.slice(s.fragmentShader.indexOf('varying float vBY;'));
      expect(frag).not.toContain('USE_INSTANCING');
      // Round 12: char and fire heat from the clip, right after the vertex colour; heat glows.
      expect(s.vertexShader).toContain('vBSoot =');
      expect(s.fragmentShader).toContain('varying float vBSoot;');
      expect(s.fragmentShader).toContain('uniform float uTime;');
      expect(s.fragmentShader).toContain('totalEmissiveRadiance += bFireGlow;');
      const fire = s.fragmentShader.indexOf('vec3 bFireGlow');
      expect(fire).toBeGreaterThan(s.fragmentShader.indexOf('#include <color_fragment>'));
      expect(fire).toBeLessThan(s.fragmentShader.indexOf('totalEmissiveRadiance += bFireGlow;'));
    }
    const d = { vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
    patchDepthShader(d);
    expect(d.vertexShader).toContain('bSw');
    expect(d.fragmentShader).toContain('vBY > vBClip');
    // Shadows hide site props and fade with the model; the clip must compile without USE_INSTANCING.
    expect(d.fragmentShader).toContain('vBClip < 9000.0');
    expect(d.fragmentShader).toContain('bBayer');
    expect(d.fragmentShader).not.toContain('USE_INSTANCING');
  });
});
