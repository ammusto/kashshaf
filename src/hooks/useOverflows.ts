import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Whether an element's content is taller than it, so that it scrolls. Read
 * after every render (a form grows a row at a time) and when the element is
 * resized. For a scroller that should stand clear of its scrollbar only
 * when there is one.
 */
export function useOverflows(ref: RefObject<HTMLElement | null>): boolean {
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  });
  return overflows;
}
