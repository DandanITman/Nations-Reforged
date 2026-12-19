import { getUnitType } from '../data/units';
import { levyPreview } from '../sim/nations/levy';
import type { Building } from '../sim/types';
import { unitTypeIconUrl } from './badge';
import type { BuildingPanelDeps } from './BuildingPanel';
import { el, playerColor, setText } from './dom';
import { iconOr } from './iconFiles';
import { CANCEL_ICON } from './icons';
import { captionedButton, panelButton } from './panelKit';

/** One permanent, empire-wide conversion. Keep confirmation separate from
 * the opener so double-clicking a portrait can never spend the levy. */
export function finalLevy(parent: HTMLElement, deps: BuildingPanelDeps, hall: Building): () => void {
  const { world, humanPlayer, issue, production, toast } = deps;
  const box = el('div', 'rw-bsection rw-projects rw-levy');
  const open = panelButton('rw-ibtn rw-ptile rw-levy-open');
  open.setAttribute('aria-label', 'Final Levy');
  const art = el('img');
  art.alt = '';
  art.draggable = false;
  const unit = getUnitType(levyPreview(world, hall).typeId);
  art.src = unitTypeIconUrl(playerColor(world.players, humanPlayer), unit);
  open.append(art);
  const offer = el('div', 'rw-levy-offer');
  const total = el('strong', 'rw-levy-total');
  const status = el('div', 'rw-levy-status');
  const choices = el('div', 'rw-levy-choices');
  const cancel = captionedButton('rw-ptile rw-levy-cancel', iconOr('commands', 'cancel', CANCEL_ICON), 'Cancel');
  const confirm = captionedButton('rw-ptile rw-levy-confirm', iconOr('hud', 'check', '✓'), 'Confirm');
  cancel.root.title = 'Cancel Final Levy';
  confirm.root.title = 'Confirm Final Levy. This is permanent.';
  cancel.root.setAttribute('aria-label', 'Cancel Final Levy');
  confirm.root.setAttribute('aria-label', 'Confirm Final Levy');
  choices.append(cancel.label, confirm.label);
  box.append(el('div', 'rw-bsection-head', 'Final Levy'), open, offer, total, status, choices);
  parent.append(box);

  let armed: number | null = null;
  const patch = (action: 'open' | 'cancel' | 'confirm' | 'refresh' = 'refresh') => {
    const live = world.getBuilding(hall.id);
    const p = levyPreview(world, live ?? hall);
    const queued = !p.used && production?.queues.player(humanPlayer).levyUsed;
    const reason = !live || live.owner !== humanPlayer ? 'Town Hall unavailable'
      : p.used ? 'Levy used' : queued ? 'Queued' : p.reason;
    if (action === 'cancel') armed = null;
    if (armed !== null && (reason || p.eligible !== armed)) {
      if (p.eligible !== armed && !p.used && !queued) toast('Farmer count changed. Review the Final Levy again.');
      armed = null;
    } else if (action === 'open' && !reason) {
      armed = p.eligible;
    } else if (action === 'confirm' && armed !== null) {
      const eligible = armed;
      armed = null;
      issue({ kind: 'mexicaLevy', player: humanPlayer, building: hall.id, eligible });
    }
    const asking = armed !== null;
    const preview = `−${p.farmers} farmers · +${p.squads} ${p.squads === 1 ? 'squad' : 'squads'}`;
    const troops = `+${p.soldiers} soldiers · All cities`;
    open.disabled = !!reason || asking;
    open.classList.toggle('off', !!reason);
    open.setAttribute('aria-expanded', String(asking));
    open.setAttribute('aria-description', reason || `${preview}. ${troops}. Permanent.`);
    open.title = `Final Levy · Once per match\nEach pair of assigned farmers becomes one squad of ${unit.name}. They muster at their farms across all cities. An unpaired farmer stays at work.\nYou lose those farmers permanently. Food income falls. No resource or extra population cost.` +
      (reason ? '\n' + reason : '');
    offer.hidden = total.hidden = !!reason && !queued;
    setText(offer, preview);
    setText(total, troops);
    setText(status, reason || (asking ? 'Permanent · Less food' : 'Once per match'));
    status.classList.toggle('used', p.used);
    choices.hidden = !asking;
  };

  open.addEventListener('click', () => patch('open'));
  cancel.root.addEventListener('click', () => patch('cancel'));
  confirm.root.addEventListener('click', () => patch('confirm'));
  return patch;
}
