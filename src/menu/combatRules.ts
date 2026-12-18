import { DEFAULT_COMBAT_RULES, PEACE_MINUTES, type CombatRules } from '../data/maps';
import { el } from '../ui/dom';

/** Identical choices for skirmish, room creation and the shared multiplayer lobby. */
export function combatControls(state: CombatRules, change?: (patch: CombatRules) => void) {
  const root = el('div', 'rw-setup-combat');
  const peace = el('select', 'rw-input rw-setup-peace');
  peace.setAttribute('aria-label', 'Peace time');
  for (const minutes of PEACE_MINUTES) {
    const option = el('option', '', minutes ? `${minutes} min` : 'Off');
    option.value = String(minutes);
    peace.append(option);
  }
  peace.value = String(state.peaceMinutes ?? DEFAULT_COMBAT_RULES.peaceMinutes);
  peace.addEventListener('change', () => change?.({ peaceMinutes: Number(peace.value) }));
  const timer = el('label', 'rw-setup-truce');
  timer.title = 'Give everyone time to build before fighting begins. Measured in game minutes.';
  timer.append(el('span', 'rw-settings-label', 'Peace time'), peace);

  const raiders = el('input', 'rw-settings-box rw-setup-raiders');
  raiders.type = 'checkbox';
  raiders.setAttribute('aria-label', 'Neutral raiders');
  raiders.checked = state.raiders ?? DEFAULT_COMBAT_RULES.raiders;
  raiders.addEventListener('change', () => change?.({ raiders: raiders.checked }));
  const raids = el('label', 'rw-settings-check rw-setup-check');
  raids.title = 'Allow neutral raiding parties to attack settlements. Rival armies and gold rushes are unaffected.';
  raids.append(el('span', '', 'Neutral raiders'), raiders);
  const fixed = el('small', 'rw-setup-fixed');
  fixed.hidden = true;
  root.append(timer, raids, fixed);

  return {
    root,
    values: () => ({ peaceMinutes: Number(peace.value), raiders: raiders.checked }),
    /** Older servers discard extra rules. Keep their actual defaults visible instead. */
    supported(available: boolean | undefined, olderPlayer = false) {
      fixed.textContent = olderPlayer ? 'All players must update their game to change peace time or raiders.'
        : 'This lobby server uses fixed peace and raider settings.';
      peace.disabled = raiders.disabled = !available;
      fixed.hidden = available !== false;
      if (!available) {
        peace.value = String(DEFAULT_COMBAT_RULES.peaceMinutes);
        raiders.checked = DEFAULT_COMBAT_RULES.raiders;
      }
    },
  };
}
