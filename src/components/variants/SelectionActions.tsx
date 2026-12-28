import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { PassageSource } from '../../types/passage';
import { selectionIn, selectWholeWords } from '../../utils/readerSelection';

/** Ctrl+Shift+F, or Cmd+Shift+F on a Mac. */
export function isFindVariantsShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
}

interface SelectionActionsProps {
  /** The reader whose text can be selected. */
  rootRef: React.RefObject<HTMLElement | null>;
  /** The passage under a range, or null when it is none. */
  passageOf: (range: Range) => PassageSource | null;
  onFind: (source: PassageSource) => void;
}

interface Point {
  x: number;
  y: number;
}

/**
 * What a selection in the reader offers: a button beside it, the same on a
 * right click (with Copy, which the browser's own menu would have had), and
 * a shortcut.
 */
export function SelectionActions({ rootRef, passageOf, onFind }: SelectionActionsProps) {
  const { t } = useTranslation('variants');
  const [button, setButton] = useState<Point | null>(null);
  const [menu, setMenu] = useState<Point | null>(null);
  const fns = useRef({ passageOf, onFind });
  fns.current = { passageOf, onFind };

  /** The passage selected here, if there is one. */
  const current = useCallback((): PassageSource | null => {
    const range = selectionIn(rootRef.current);
    return range ? fns.current.passageOf(range) : null;
  }, [rootRef]);

  const place = useCallback(() => {
    const root = rootRef.current;
    const range = selectionIn(root);
    if (!root || !range || !fns.current.passageOf(range)) {
      setButton(null);
      return;
    }
    const rects = range.getClientRects?.() ?? [];
    const end = rects.length > 0 ? rects[rects.length - 1] : { left: 0, top: 0, bottom: 0 };
    const pane = root.getBoundingClientRect();
    // Scrolled out of the pane: nothing to stand beside.
    const gone = pane.height > 0 && (end.bottom < pane.top || end.top > pane.bottom);
    setButton(gone ? null : { x: end.left, y: end.bottom + 6 });
  }, [rootRef]);

  const find = useCallback(() => {
    const source = current();
    setButton(null);
    setMenu(null);
    if (!source) return;
    window.getSelection()?.removeAllRanges();
    fns.current.onFind(source);
  }, [current]);

  useEffect(() => {
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    // The button waits for the end of the drag; a cleared selection takes it away at once.
    const onSelection = () => {
      if (!selectionIn(rootRef.current)) setButton(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
      if (!isFindVariantsShortcut(e) || !selectionIn(rootRef.current)) return;
      e.preventDefault();
      find();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !rootRef.current?.contains(e.target) || !current()) return;
      e.preventDefault();
      setButton(null);
      setMenu({ x: e.clientX, y: e.clientY });
    };
    const onScroll = (e: Event) => {
      setMenu(null);
      if (selectionIn(rootRef.current) && e.target instanceof Node && rootRef.current?.contains(e.target)) later();
    };
    const onMouseDown = () => setMenu(null);
    const onMouseUp = (e: MouseEvent) => {
      // A right click opens the menu instead.
      if (e.button === 0) later();
    };
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keyup', later);
    window.addEventListener('resize', later);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keyup', later);
      window.removeEventListener('resize', later);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [rootRef, place, find, current]);

  const copy = async () => {
    // Whole words, as the reader marks them, though the drag ended inside one.
    const text = selectWholeWords(rootRef.current) ?? window.getSelection()?.toString() ?? '';
    setMenu(null);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      document.execCommand?.('copy');
    }
  };

  /** Pressing one of these must not clear the selection it acts on. */
  const keep = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
  };
  const within = (p: Point, width: number, height: number) => ({
    left: Math.max(8, Math.min(p.x, window.innerWidth - width)),
    top: Math.max(8, Math.min(p.y, window.innerHeight - height)),
  });

  if (menu) {
    const items = [
      { label: t('selection.find'), run: find, hint: 'Ctrl+Shift+F' },
      { label: t('selection.copy'), run: () => void copy(), hint: '' },
    ];
    return createPortal(
      <div
        role="menu"
        onMouseDown={keep}
        style={within(menu, 220, 80)}
        className="fixed z-40 min-w-[200px] py-1 rounded-lg border border-app-border-medium bg-white shadow-lg"
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={item.run}
            className="w-full px-3 py-1.5 flex items-center justify-between gap-4 text-start text-sm text-app-text-primary hover:bg-app-surface-variant"
          >
            {item.label}
            {item.hint && <span className="text-[11px] text-app-text-tertiary">{item.hint}</span>}
          </button>
        ))}
      </div>,
      document.body
    );
  }
  if (!button) return null;
  return createPortal(
    <button
      type="button"
      onMouseDown={keep}
      onClick={find}
      title={t('selection.title')}
      data-testid="find-variants"
      style={within(button, 130, 40)}
      className="fixed z-40 h-8 px-3 rounded-md bg-app-brand hover:bg-app-brand-hover text-white text-xs font-semibold shadow-lg"
    >
      {t('selection.find')}
    </button>,
    document.body
  );
}
