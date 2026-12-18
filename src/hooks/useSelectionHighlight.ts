import { useEffect } from 'react';
import { selectedWords } from '../utils/readerSelection';

/**
 * Text being selected in the reader looks as a marked passage does: whole
 * words in the app's own colour (`[data-picked]` in index.css, which also
 * hides the browser's selection there). The mark is an attribute put on the
 * words directly, so dragging over a page renders nothing.
 */
export function useSelectionHighlight(rootRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    let picked = new Set<Element>();
    let frame = 0;
    const update = () => {
      const root = rootRef.current;
      const sel = window.getSelection();
      const now = new Set<Element>(root && sel && !sel.isCollapsed && sel.rangeCount > 0 ? selectedWords(root, sel.getRangeAt(0)) : []);
      picked.forEach((el) => !now.has(el) && el.removeAttribute('data-picked'));
      now.forEach((el) => el.setAttribute('data-picked', ''));
      picked = now;
    };
    const onSelection = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    document.addEventListener('selectionchange', onSelection);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', onSelection);
      picked.forEach((el) => el.removeAttribute('data-picked'));
    };
  }, [rootRef]);
}
