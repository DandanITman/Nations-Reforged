// Where people who are not from here come from and go to: a Free City's door, the trees of a wood or the edge of
// the map. Nobody appears or vanishes in an open field.
import type { Vec2 } from '../../core/math';
import { standingNear } from '../economy/trees';
import { doorOf } from '../economy/work';
import { NAV_BORDER } from '../nav/buildNav';
import type { City } from '../types';
import type { World } from '../World';

/** Nearest and farthest of the places tried first (m), and the step out along a heading. */
const NEAR = 40, FAR = 130, STEP = 6;
/** So many trunks this close hide a cart (m). */
const TRUNKS = 4, COVER = 7;
/** A gate is at most this far from its hall (m). */
const AT_CITY = 70;

/** Where the road from `to` ends at a Free City: its hall's door, or outside the gate when that is shut to `owner`. */
export function cityGate(w: World, owner: number, c: City, to: Vec2, heavy = false): Vec2 | undefined {
  const { nav } = w.map;
  const hall = w.getBuilding(c.townHall);
  if (hall?.state !== 'done') return undefined;
  const door = {x:0,z:0};
  doorOf(w,hall,3,door);
  const mover = nav.mover, wasHeavy = nav.heavy;
  nav.mover = owner;
  nav.heavy = heavy;
  const end = nav.findPath(to,door)?.at(-1);
  nav.mover = mover;
  nav.heavy = wasHeavy;
  return end && Math.hypot(end.x-hall.x,end.z-hall.z) < AT_CITY && Math.hypot(end.x-to.x,end.z-to.z) > NEAR ? {x:end.x,z:end.z} : undefined;
}

/**
 * A place out of sight from which `owner` can reach `to`, or undefined. `turn` picks the heading, so visits
 * come from different sides. A place within FAR wins over one far off.
 */
export function wayOut(w: World, owner: number, to: Vec2, turn: number, heavy = false): Vec2 | undefined {
  const { map } = w, { nav } = map;
  const mover = nav.mover, wasHeavy = nav.heavy;
  const edge = (NAV_BORDER+3)*nav.cell;
  const spot = {x:0,z:0};
  let best: Vec2 | undefined, bestD = Infinity;
  if (turn%3 === 0) for (const c of w.cities) {
    const d = c.freeCity && !c.ruined ? Math.hypot(c.x-to.x,c.z-to.z) : Infinity;
    const gate = d > NEAR && d < 2*FAR ? cityGate(w,owner,c,to,heavy) : undefined;
    if (gate) return gate;
  }
  nav.mover = owner;
  nav.heavy = heavy;
  const end = nav.cellAt(to.x,to.z);
  for (let i=0;i<8 && bestD>FAR;i++) {
    const a = (turn+i)*Math.PI/4, sin = Math.sin(a), cos = Math.cos(a);
    for (let r=NEAR+4;r<bestD;r+=STEP) {
      const x = to.x+sin*r, z = to.z+cos*r;
      const out = x<edge || z<edge || x>map.width-edge || z>map.depth-edge;
      if (!out && standingNear(w,x,z,COVER)<TRUNKS) continue;
      if (nav.nearestWalkableInto(Math.min(Math.max(x,edge),map.width-edge),Math.min(Math.max(z,edge),map.depth-edge),out ? 12 : COVER,spot) &&
          Math.hypot(spot.x-to.x,spot.z-to.z)>=NEAR && nav.connected(nav.cellAt(spot.x,spot.z),end)) {
        best = {...spot};
        bestD = r;
        break;
      }
      if (out) break;
    }
  }
  nav.mover = mover;
  nav.heavy = wasHeavy;
  return best;
}
