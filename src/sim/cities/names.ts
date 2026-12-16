// City names per nation (GDD 5): historically flavoured, the capital's name first. A name is never
// used twice in one game; when a list runs out, names come round again with a numeral.

import { HORIZON, fromKits, type NationId } from '../../data/nations';
import type { World } from '../World';

export const CITY_NAMES = fromKits<readonly string[]>({
  japan: [
    'Kyo', 'Nara', 'Edo', 'Sakai', 'Hakata', 'Kamakura', 'Nagoya', 'Sendai', 'Kanazawa', 'Himeji', 'Hagi',
    'Kagoshima', 'Nagasaki', 'Kumamoto', 'Odawara', 'Sunpu', 'Izumo', 'Matsue', 'Hiroshima', 'Kokura', 'Okayama',
  ],
  egypt: [
    'Memphis', 'Thebes', 'Abydos', 'Faiyum', 'Aswan', 'Edfu', 'Dendera', 'Giza', 'Saqqara', 'Heliopolis', 'Bubastis',
    'Tanis', 'Sais', 'Amarna', 'Hermopolis', 'Elephantine', 'Kom Ombo', 'Esna', 'Buto', 'Avaris', 'Rosetta',
  ],
  england: [
    'Winchester', 'York', 'Norwich', 'Lincoln', 'Bristol', 'Canterbury', 'Exeter', 'Chester', 'Oxford', 'Durham',
    'Coventry', 'Gloucester', 'Salisbury', 'Worcester', 'Nottingham', 'Ipswich', 'Hereford', 'Shrewsbury', 'Carlisle',
    'Bath', 'Colchester',
  ],
  rome: [
    'Roma', 'Ostia', 'Capua', 'Neapolis', 'Ravenna', 'Mediolanum', 'Constantinopolis', 'Antiochia', 'Nicaea',
    'Thessalonica', 'Aquileia', 'Verona', 'Brundisium', 'Tarentum', 'Syracusae', 'Lugdunum', 'Massilia', 'Carthago Nova',
    'Londinium', 'Trapezus', 'Smyrna',
  ],
}, (_, id) => HORIZON[id].cities);

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const roman = (n: number): string => (n < ROMAN.length ? ROMAN[n]! : String(n));

/** Names handed out in each world so far. */
const used = new WeakMap<World, Set<string>>();

/**
 * A name for a new city of `owner` (from their nation's list, or `nation`'s for a city-state; never
 * repeats in one game). Call it once per city founded: the name counts as used from then on.
 */
export function nextCityName(world: World, owner: number, nation?: NationId): string {
  let taken = used.get(world);
  if (taken === undefined) {
    taken = new Set();
    used.set(world, taken);
  }
  for (const c of world.cities) taken.add(c.name);
  const id = nation ?? world.players.find((p) => p.id === owner)?.nation ?? 'england';
  const list = CITY_NAMES[id] ?? CITY_NAMES.england;
  for (let round = 1; ; round++) {
    for (const base of list) {
      const name = round === 1 ? base : `${base} ${roman(round)}`;
      if (!taken.has(name)) {
        taken.add(name);
        return name;
      }
    }
  }
}
