import type { MouseEvent } from 'react';

/**
 * For a cell that cuts its text off: on hover, give the whole text as the
 * tooltip, and none when everything already fits.
 */
export function fullTextOnHover(event: MouseEvent<HTMLElement>): void {
  const el = event.currentTarget;
  const cut = el.scrollWidth > el.clientWidth;
  const text = el.textContent?.trim() ?? '';
  if (cut && text) el.title = text;
  else el.removeAttribute('title');
}
