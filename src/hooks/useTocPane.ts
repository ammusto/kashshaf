import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Whether the contents pane is open, and how wide.
 *
 * Open or closed is a session-wide choice: the pane opens the first time a
 * book is loaded in the reader from a result click, and after that it stays
 * in whatever state the user leaves it, across books and tabs, until the
 * app is closed. Width is kept across sessions, like the search sidebar's.
 *
 * The second text's pane has a width of its own: dragging one pane leaves
 * the other as it was. With two texts side by side there is little room,
 * so a pane opened then starts at its narrowest, to be widened from there.
 */

/**
 * Session memory, deliberately module-level: it must outlive the reader. It
 * is also shared: every tab keeps its own reader mounted, and all of them
 * show the one pane state, so the readers subscribe to it here.
 */
let openMemory: boolean | null = null;
let widthMemory: number | null = null;
/** The second text's pane. */
let secondWidthMemory: number | null = null;
/** Two texts are side by side. */
let beside = false;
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
  secondWidthMemory = null;
  beside = false;
  emit();
}

/** The contents pane: dragged between these, and this wide until it is. */
export const TOC_MIN_WIDTH = 250;
export const TOC_MAX_WIDTH = 450;
export const TOC_DEFAULT_WIDTH = 325;
/** What the reader needs before the contents pane yields its width. */
export const READER_MIN_WIDTH = 520;
const WIDTH_KEY = 'tocWidth';
const SECOND_WIDTH_KEY = 'tocWidthSecond';

export function clampTocWidth(w: number): number {
  return Math.min(TOC_MAX_WIDTH, Math.max(TOC_MIN_WIDTH, Math.round(w)));
}

function readWidth(key = WIDTH_KEY): number {
  try {
    const saved = localStorage.getItem(key);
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

/** Whether a second text is open beside the main one: App says so. */
export function setTocBeside(on: boolean) {
  beside = on;
}

const toggle = () => {
  const next = !(openMemory ?? false);
  // Opened beside a second text: at its narrowest. Not saved: the width the user set comes back with the room.
  if (next && beside) widthMemory = TOC_MIN_WIDTH;
  if (openMemory === next) return;
  openMemory = next;
  emit();
};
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
const setSecondWidth = (w: number) => {
  const clamped = clampTocWidth(w);
  secondWidthMemory = clamped;
  try {
    localStorage.setItem(SECOND_WIDTH_KEY, String(clamped));
  } catch {
    /* no storage: the width lasts the session */
  }
  emit();
};
const getSecondWidth = () => (secondWidthMemory ??= readWidth(SECOND_WIDTH_KEY));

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
 * opens it. Its width is its own too.
 */
export function useTocPane(own = false): TocPane {
  const shared = useSyncExternalStore(subscribe, getOpen);
  const width = useSyncExternalStore(subscribe, own ? getSecondWidth : getWidth);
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
      toggle: () => {
        // It is always beside the main text: opened at its narrowest.
        if (!ownOpen) {
          secondWidthMemory = TOC_MIN_WIDTH;
          emit();
        }
        setOwnOpen(!ownOpen);
      },
      close: () => setOwnOpen(false),
      openedFromResult: NOTHING,
      openExplicitly: NOTHING,
      width,
      setWidth: setSecondWidth,
    };
  }
  return { open: shared, toggle, close, openedFromResult, openExplicitly, width, setWidth };
}
