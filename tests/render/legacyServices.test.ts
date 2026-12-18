import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { legacyService } from '../../src/data/legacy';
import type { NationId } from '../../src/data/nations';
import { ModelCache, buildModel } from '../../src/render/buildings/models';
import { serviceVariant } from '../../src/render/buildings/serviceLooks';
import { indexBuildingFaces } from '../../src/render/buildings/finish';
import { residents } from '../../src/render/buildings/courtyard';
import { buildCart, wagonKind, WAGON_KINDS } from '../../src/render/units/cart/cartModel';
import { faceDepth } from '../../src/render/faceDepth';

describe('national service artwork', () => {
  it('grows the five pyramid stages without changing a previously cached stage', () => {
    const cache = new ModelCache();
    const additions: string[] = [];
    let height = 0;
    const first = serviceVariant('mexica','temple',-1,'mx_pyramid');
    for (let stage=1; stage<=5; stage++) {
      if (stage>1) additions.push('mx_stage'+stage);
      const variant = serviceVariant('mexica','temple',-1,'mx_pyramid',additions);
      const m = cache.model('temple','mexica',2,variant);
      expect(m.fit).toBeGreaterThan(.95);
      expect(m.height).toBeGreaterThan(height);
      height = m.height;
    }
    expect(cache.model('temple','mexica',2,first).height).toBeLessThan(height/2);
    expect(cache.built).toBe(5);
    cache.dispose();
  });

  it('each upgrade changes the host geometry and keeps its footprint', () => {
    const samples: [NationId,BuildingTypeId,string[]][] = [
      ['haudenosaunee','house',['ha_medicine','ha_bows']],
      ['inca','farm',['in_expand','in_weave']],
      ['inca','market',['in_exchange','in_share']],
      ['mexica','barracks',['mx_jaguar','mx_eagle','mx_shield','mx_skull']],
      ['khmer','temple',['kh_inner','kh_outer','kh_grain','kh_monastery']],
      ['byzantines','house',['by_books','by_cellar']],
      ['kievan_rus','forge',['kr_guild_smith']],
      ['mongols','temple',['mo_council']],
      ['chinese','university',['cn_print','cn_ministry_war']],
      ['chinese','farm',['cn_silk']],
      ['persians','market',['pe_spice']],
      ['persians','mine',['pe_mint']],
    ];
    for (const [n,t,adds] of samples) {
      let previous = 0;
      for (let i=0; i<=adds.length; i++) {
        const variant = serviceVariant(n,t,-1,legacyService(n,t),adds.slice(0,i));
        const m = buildModel(t,n,2,variant);
        expect(m.triangles,n+' '+t).not.toBe(previous);
        previous = m.triangles;
        const g = m.geometry, bounds = g.boundingBox!;
        expect(Math.max(-bounds.min.x,bounds.max.x)).toBeLessThan(m.w/2);
        expect(Math.max(-bounds.min.z,bounds.max.z)).toBeLessThan(m.d/2);
        expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
        expect(g.getAttribute('bDepth').count).toBe(m.triangles*3);
        g.dispose();
      }
    }
  });

  it('finds the same free courtyard on the raised arcade after instancing', () => {
    const v = serviceVariant('byzantines','market',2,'by_arcade',['by_cellar']);
    const a = buildModel('market','byzantines',2,v);
    const b = buildModel('market','byzantines',2,v);
    indexBuildingFaces(b.geometry);
    expect(residents(b)).toEqual(residents(a));
    expect(residents(a).length).toBeGreaterThan(0);
    expect(residents(a).every(p=>p.y>4 && p.y<6)).toBe(true);
    a.geometry.dispose();
    b.geometry.dispose();
  });

  it('keeps a normal caravan and gives each packed wagon distinct cargo', () => {
    expect(wagonKind()).toBe('caravan');
    const shapes: ArrayLike<number>[] = [];
    for (const k of WAGON_KINDS) {
      const model = buildCart('mongols',wagonKind(k));
      const geometry = model.built.geometry;
      expect(model.kind).toBe(k);
      expect(geometry.getAttribute('bDepth').count).toBe(geometry.getAttribute('position').count);
      // Canopies can share a height. Compare the entire load instead.
      const positions = geometry.getAttribute('position').array;
      expect(positions.every(Number.isFinite)).toBe(true);
      for (const previous of shapes) {
        expect(previous.length!==positions.length || positions.some((v,i)=>v!==previous[i])).toBe(true);
      }
      shapes.push(positions);
      geometry.dispose();
    }
    expect(shapes).toHaveLength(5);
  });

  it('separates layers within depth precision without displacing unrelated bones', () => {
    const panel = (z:number) => [0,0,z,1,0,z,0,1,z];
    const p = [...panel(.001),...panel(0),...panel(.02),...panel(0)];
    const parts = Array(36).fill(0);
    parts.fill(1,27);
    expect(Array.from(faceDepth(p,parts))).toEqual([1,1,1,0,0,0,0,0,0,0,0,0]);
  });
});
