// Growth rings for Rus and Byzantine cities. The live wall remains until the entire new
// perimeter stands. Enemies can interrupt construction, and breaches still need repairs.
import { BUILDINGS } from '../../data/buildings';
import { blockBatch } from '../cities';
import { cityfortOrder, imperialEncloses, imperialNetwork, isImperial, isRus } from '../cities/urban';
import { removeEconomyBuilding } from '../economy/construction';
import { econOf } from '../economy/state';
import type { City } from '../types';
import type { World } from '../World';
import { styleOf } from './common';
import { cityInside, insideAt } from './inside';
import { nextRing, placePiece, refitSlots } from './place';
import { planDrafts, planForOrder } from './plan';

function survey(world: World, c: City): void {
  const owner = c.owner;
  const empire = isImperial(world, owner);
  const districts = empire ? imperialNetwork(world, owner) : [c];
  if (empire && (!c.capital || !c.fortLayout)) return;
  const included = new Set(districts.map(d => d.id));
  const old = world.buildings.filter(b => b.owner === owner && b.city === c.id &&
    b.fort && b.fort.ring > 0 && BUILDINGS[b.type].kind === 'piece');
  // Never conjure a fresh defensive line to heal a breach or cancel an unfinished wall.
  if (old.some(b => b.state !== 'done' || b.integrity < b.maxIntegrity)) {
    if (old.some(b => b.state === 'site' || b.state === 'done' && b.integrity < b.maxIntegrity)) c.survey = true;
    return;
  }
  const inside = cityInside(world, c);
  if (inside && !world.buildings.some(b => b.owner === owner && b.state !== 'razed' && included.has(b.city) &&
    (empire ? imperialEncloses(b.type) : cityfortOrder(world, owner, b.type)) &&
    !insideAt(inside, b.x, b.z))) return;
  const layout = 'tight';
  const { plan } = planForOrder(world, c, layout);
  const drafts = plan && planDrafts(plan);
  if (!plan || !drafts) {
    // On difficult terrain leave existing walls alone. A later urban project retries.
    c.noCurtain = true;
    return;
  }
  delete c.noCurtain;
  const ring = nextRing(world);
  const { era, style } = styleOf(world, owner);
  const econ = econOf(world);
  const sections: number[] = [];
  blockBatch(world, () => {
    for (const d of drafts) {
      const b = placePiece(world, owner, c.id, d, ring, layout, era, style, empire ? 1 : 0.7);
      b.municipal ??= 'curtain';
      // The town's existing construction levy funds these pieces. No extra cancel refunds.
      econ.sitePaid.set(b.id, {});
      sections.push(b.id);
    }
  });
  c.fortLayout = layout;
  c.fortEra = era;
  c.curtain = { sections, retire: old.map(b => b.id) };
  for (const district of districts) refitSlots(world, district, drafts);
  world.events.push({ kind: 'fortifyPlaced', owner, city: c.id, layout, pieces: sections.length }, world.tick);
}

export function stepCityWalls(world: World): void {
  if (world.tick % 10 !== 0) return;
  for (const c of world.cities) {
    if (!(c.survey || c.curtain) || c.ruined || !(isRus(world, c.owner) || isImperial(world, c.owner))) continue;
    if (c.curtain) {
      const { sections, retire } = c.curtain;
      if (sections.some(id => world.getBuilding(id)?.state === 'site')) continue;
      delete c.curtain;
      if (!sections.every(id => {
        const b = world.getBuilding(id);
        return b && b.state === 'done' && b.city === c.id && b.owner === c.owner;
      })) {
        delete c.survey;
        continue;
      }
      blockBatch(world, () => {
        for (const id of retire) {
          const b = world.getBuilding(id);
          if (b && b.owner === c.owner && b.city === c.id) removeEconomyBuilding(world, econOf(world), b);
        }
      });
      // Give the piece registry one step to release the old seals before replanning.
      continue;
    }
    delete c.survey;
    survey(world, c);
  }
}
