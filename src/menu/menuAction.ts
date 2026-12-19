import { el, withIcon } from '../ui/dom';

/** Keep the caption in the native button so clicking the text and pressing Enter work alike. */
export function setMenuAction<T extends HTMLElement>(control: T, label: string, art: string): T {
  const [category, id] = art.split('/');
  control.classList.add('rw-menu-action');
  control.textContent = '';
  control.append(el('span', 'rw-menu-caption', label));
  return withIcon(control, category!, id!);
}

export function menuAction(label: string, art: string, onClick?: () => void, extra = ''): HTMLButtonElement {
  const control = setMenuAction(el('button', `rw-menu-btn ${extra}`.trim()), label, art);
  control.type = 'button';
  if (onClick) control.addEventListener('click', onClick);
  return control;
}
