import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Whether the contents pane is open, and how wide.
 *
 * Open or closed is a session-wide choice: the pane opens the first time a
 * book is loaded in the reader from a result click, and after that it stays
 * in whatever state the user leaves it, across books and tabs, until the
 * app is closed. Width is kept across sessions, like the search sidebar's.
 */

/**
 * Session memory, deliberately module-level: it must outlive the reader. It
 * is also shared: every tab keeps its own reader mounted, and all of them
 * show the one pane state, so the readers subscribe to it here.
 */
let openMemory: boolean | null = null;
let widthMemory: number | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Tests need a fresh session. */
export function resetTocPaneMemory() {
  openMemory = null;
  widthMemory = null;
  emit();
}

/** The contents pane: dragged between these, and this wide until it is. */
export const TOC_MIN_WIDTH = 250;
export const TOC_MAX_WIDTH = 450;
export const TOC_DEFAULT_WIDTH = 325;
/** What the reader needs before the contents pane yields its width. */
export const READER_MIN_WIDTH = 520;
const WIDTH_KEY = 'tocWidth';

export function clampTocWidth(w: number): number {
  return Math.min(TOC_MAX_WIDTH, Math.max(TOC_MIN_WIDTH, Math.round(w)));
}

function readWidth(): number {
  try {
    const saved = localStorage.getItem(WIDTH_KEY);
    return saved ? clampTocWidth(parseInt(saved, 10)) : TOC_DEFAULT_WIDTH;
  } catch {
    return TOC_DEFAULT_WIDTH;
  }
}

export interface TocPane {
  /** The user's choice. */
  open: boolean;
  toggle: () => void;
  close: () => void;
  /** A book was just loaded from a result click: the first time, open. */
  openedFromResult: () => void;
  /** The user asked to read a text: open, whatever the session's state. */
  openExplicitly: () => void;
  width: number;
  setWidth: (w: number) => void;
}

/** The key the shortcut listens for: Ctrl+T, or Cmd+T on a Mac. */
export function isTocShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 't';
}

function setOpen(next: boolean) {
  if (openMemory === next) return;
  openMemory = next;
  emit();
}

const toggle = () => setOpen(!(openMemory ?? false));
const close = () => setOpen(false);
const openedFromResult = () => {
  // Only the session's first: after that the user's own state stands.
  if (openMemory === null) setOpen(true);
};
const openExplicitly = () => setOpen(true);
/** Open the pane from outside a reader: Open Text does, whichever tab's reader is in front. */
export const openTocPane = openExplicitly;
const setWidth = (w: number) => {
  const clamped = clampTocWidth(w);
  widthMemory = clamped;
  try {
    localStorage.setItem(WIDTH_KEY, String(clamped));
  } catch {
    /* no storage: the width lasts the session */
  }
  emit();
};
const getOpen = () => openMemory ?? false;
const getWidth = () => (widthMemory ??= readWidth());

// One shortcut listener however many readers are mounted: one each would
// toggle the pane once per tab.
let mountedReaders = 0;
const onKey = (e: KeyboardEvent) => {
  if (!isTocShortcut(e)) return;
  e.preventDefault();
  toggle();
};

const NOTHING = () => {};

/**
 * `own`: a pane of this reader's alone, which starts closed and opens only
 * from its own Contents button. The second text's reader has one: nothing
 * the session remembers, no result click, no Open Text and no shortcut
 * opens it. Only the width is shared.
 */
export function useTocPane(own = false): TocPane {
  const shared = useSyncExternalStore(subscribe, getOpen);
  const width = useSyncExternalStore(subscribe, getWidth);
  const [ownOpen, setOwnOpen] = useState(false);

  useEffect(() => {
    if (own) return;
    if (mountedReaders++ === 0) window.addEventListener('keydown', onKey);
    return () => {
      if (--mountedReaders === 0) window.removeEventListener('keydown', onKey);
    };
  }, [own]);

  if (own) {
    return {
      open: ownOpen,
      toggle: () => setOwnOpen((v) => !v),
      close: () => setOwnOpen(false),
      openedFromResult: NOTHING,
      openExplicitly: NOTHING,
      width,
      setWidth,
    };
  }
  return { open: shared, toggle, close, openedFromResult, openExplicitly, width, setWidth };
}
