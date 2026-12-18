import { useEffect, useRef } from 'react';

/** What Escape would close, the last opened on top. */
const open: { close: () => void }[] = [];

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
  const top = open[open.length - 1];
  if (!top) return;
  e.preventDefault();
  top.close();
}

/**
 * Escape closes this dialog while it is open, and only it when others are
 * open beneath. Null when it is closed, or cannot be closed. Tabs and the
 * second text are not dialogs: they never use this.
 */
export function useEscape(close: (() => void) | null) {
  const latest = useRef(close);
  latest.current = close;
  const active = close !== null;
  useEffect(() => {
    if (!active) return;
    const entry = { close: () => latest.current?.() };
    if (open.push(entry) === 1) window.addEventListener('keydown', onKeyDown);
    return () => {
      open.splice(open.indexOf(entry), 1);
      if (open.length === 0) window.removeEventListener('keydown', onKeyDown);
    };
  }, [active]);
}
