// The general covers the Roman testudo (play-test round 8). The testudo forms only while its army's
// general is near (combat/testudo.ts, the aura test), so in a fight a general whose men include testudo
// foot stands close behind them: TESTUDO_COVER.behind meters behind the centre of the heavy foot
// blocks, on the side away from their enemies. When that spot is more than TESTUDO_COVER.reach from a
// block, he covers the blocks in melee (else the block nearest the enemy) and the rest wait. Used by
// the hand-ordered follow (follow.ts) and the army brain (armies/brain.ts, armies/drive.ts). Other
// nations never have testudo foot, so nothing changes for them. Deterministic: sim state only.

import { formsTestudo, TESTUDO_COVER } from '../../data/rome';
import { testudoNeedsGeneral } from '../combat/testudo';
import type { Squad } from '../types';
import type { World } from '../World';

/** Where the general should stand: world point and facing (toward the enemy). */
export interface CoverPoint {
  x: number;
  z: number;
  facing: number;
}

/** Testudo foot that want the general near now: formed, wanting to form, or fighting. */
export function wantsCover(sq: Squad): boolean {
  if (!formsTestudo(sq.type) || sq.destroyed || sq.garrison >= 0 || sq.retreating) return false;
  return sq.testudo || sq.engaged || testudoNeedsGeneral(sq) || sq.target !== -1 || sq.order.kind === 'attack';
}

const blocks: Squad[] = [];

/**
 * The cover point for a general among `squads` (any order, others are skipped), or false when no
 * testudo block of them wants cover now.
 */
export function coverPoint(world: World, squads: readonly Squad[], out: CoverPoint): boolean {
  blocks.length = 0;
  for (let i = 0; i < squads.length; i++) if (wantsCover(squads[i]!)) blocks.push(squads[i]!);
  if (blocks.length === 0) return false;
  // The enemy side: the blocks' targets, else the way they face.
  let ex = 0;
  let ez = 0;
  let m = 0;
  let fx = 0;
  let fz = 0;
  for (const b of blocks) {
    const e = b.target !== -1 ? world.getSquad(b.target) : undefined;
    if (e !== undefined && !e.destroyed) {
      ex += e.anchor.x;
      ez += e.anchor.z;
      m++;
    }
    fx += Math.sin(b.facing);
    fz += Math.cos(b.facing);
  }
  centreOf(blocks);
  let dx = m > 0 ? ex / m - cx : fx;
  let dz = m > 0 ? ez / m - cz : fz;
  let d = Math.hypot(dx, dz);
  if (!(d > 1e-3)) {
    dx = fx;
    dz = fz;
    d = Math.hypot(dx, dz);
    if (!(d > 1e-3)) return false;
  }
  dx /= d;
  dz /= d;
  let px = cx - dx * TESTUDO_COVER.behind;
  let pz = cz - dz * TESTUDO_COVER.behind;
  if (farthest(px, pz) > TESTUDO_COVER.reach) {
    // Spread wider than one general covers: the blocks in melee first, else the one nearest the enemy.
    let w = 0;
    for (let i = 0; i < blocks.length; i++) if (blocks[i]!.engaged) blocks[w++] = blocks[i]!;
    if (w === 0) {
      let best = blocks[0]!;
      let bestD = Infinity;
      for (const b of blocks) {
        const along = -((b.anchor.x - cx) * dx + (b.anchor.z - cz) * dz);
        if (along < bestD) {
          bestD = along;
          best = b;
        }
      }
      blocks[0] = best;
      w = 1;
    }
    blocks.length = w;
    centreOf(blocks);
    px = cx - dx * TESTUDO_COVER.behind;
    pz = cz - dz * TESTUDO_COVER.behind;
  }
  out.x = px;
  out.z = pz;
  out.facing = Math.atan2(dx, dz);
  return true;
}

let cx = 0;
let cz = 0;

function centreOf(list: readonly Squad[]): void {
  cx = 0;
  cz = 0;
  for (const b of list) {
    cx += b.anchor.x;
    cz += b.anchor.z;
  }
  cx /= list.length;
  cz /= list.length;
}

function farthest(px: number, pz: number): number {
  let r = 0;
  for (const b of blocks) r = Math.max(r, Math.hypot(b.anchor.x - px, b.anchor.z - pz));
  return r;
}
