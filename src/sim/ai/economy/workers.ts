// Who gathers what (docs/TECH.md section 25.4): the governor's preset by phase, bent now and then toward
// what the AI is short of and away from what it has plenty of. The governor does the moving, so there is
// one hand on the gatherers. Levels are free stock (beyond the savings and the prices of the top wants)
// over a comfortable amount. How often it looks is planning depth by difficulty (Easy keeps the preset).

import type { Resource } from '../../../data/resources';
import { GATHER_RESOURCES } from '../../economy/governorShares';
import { GOVERNOR_WEIGHTS } from '../../economy/tuning';
import type { EconCtx } from './ctx';
import { GOVERNOR_BY_PHASE } from './tuning';

/** Comfortable free stock (beyond savings) per resource. Timber is wanted by nearly everything; stone and metal far less early on. */
const COMFORT: Record<Resource, number> = { food: 150, timber: 200, stone: 80, metal: 80, wealth: 100, knowledge: 100, oil: 80 };
/** Most a shortage raises a share, and the share a capped resource keeps (its workers stay when nothing else has room). */
const MOST = 4;
const CAPPED = 0.1;

export class Workers {
  private nextAt = 0;

  run(ctx: EconCtx): void {
    if (ctx.time < this.nextAt || !ctx.canIssue) return;
    const { ps, bank, player, rebalanceEvery: every } = ctx;
    // Raiders lean military while building up.
    const phase = ctx.board.phase;
    const focus = phase === 'build' && ctx.personality.style === 'raider' ? 'military' : GOVERNOR_BY_PHASE[phase];
    if (every <= 0) {
      if (ps.governor !== focus) ctx.issue({ kind: 'setGovernor', player, focus, weights: null });
      return;
    }
    this.nextAt = ctx.time + every;
    const preset = GOVERNOR_WEIGHTS[focus as keyof typeof GOVERNOR_WEIGHTS];
    const weights = { ...preset };
    let sum = 0;
    for (const r of GATHER_RESOURCES) {
      const level = (bank.res[r] - bank.keep[r] - bank.wish[r]) / COMFORT[r];
      weights[r] *= ps.capped[r] ? CAPPED : level > 0 ? 2 / (1 + level) : Math.min(MOST, 2 - level);
      sum += weights[r];
    }
    // Halfway from the last split, so one big price does not send everyone across town and back.
    for (const r of GATHER_RESOURCES) {
      weights[r] /= sum;
      if (ps.governor === 'custom') weights[r] = (weights[r] + ps.weights[r]) / 2;
    }
    ctx.issue({ kind: 'setGovernor', player, focus: 'custom', weights });
  }
}
