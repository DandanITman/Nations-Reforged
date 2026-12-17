import { el } from '../ui/dom';
import type { Access } from './protocol';

export const ACCESS_NAME: Record<Access, string> = {
  open: 'Open', password: 'Password or invite', invite: 'Invite only',
};

export function button(text: string, onClick: () => void, className = 'rw-menu-btn rw-menu-btn-quiet'): HTMLButtonElement {
  const control = el('button', className, text);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

export function field(label: string, control: HTMLElement): HTMLLabelElement {
  const row = el('label', 'rw-setup-field');
  row.append(el('span', 'rw-settings-label', label), control);
  return row;
}

export function input(label: string, length: number, type = 'text'): HTMLInputElement {
  const control = el('input', 'rw-input');
  control.type = type;
  control.maxLength = length;
  control.setAttribute('aria-label', label);
  control.spellcheck = false;
  control.autocomplete = 'off';
  return control;
}

export function select<T extends string | number>(
  label: string, values: readonly T[], current: T, name: (value: T) => string, change?: (value: T) => void,
): HTMLSelectElement {
  const control = el('select', 'rw-input');
  control.setAttribute('aria-label', label);
  for (const value of values) {
    const option = el('option', '', name(value));
    option.value = String(value);
    option.selected = value === current;
    control.append(option);
  }
  if (change) control.addEventListener('change', () => change(values[control.selectedIndex]));
  return control;
}
