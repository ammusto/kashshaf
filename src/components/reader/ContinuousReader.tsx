import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { perfMark, perfMeasure } from '../../utils/perf';
import type { PageEntry, Token } from '../../types';
import { PageView } from './PageView';
import { columnLayout, estimateHeight, indexAtScroll, type ScrollDirection } from '../../utils/pageWindow';
import type { PageStack } from '../../hooks/usePageStack';

/**
 * The scrolling column of pages.
 *
 * Only the pages near the one in view are mounted; everything above and below
 * is a spacer as tall as those pages were measured to be, so the scrollbar
 * stands for the whole book. In a book too tall for a browser to lay out
 * (tens of thousands of pages) the spacers are shrunk by one factor and the
 * mounted pages keep their height: see `columnLayout`.
 *
 * There is one way the view moves: `goTo(index)`. Opening at a page, Go, a
 * clicked result and a contents entry all call it and nothing else, so there
 * is one rule to get right. Between those, the column scrolls: the wheel,
 * the arrow keys, the scrollbar. There are no Prev/Next buttons.
 *
 *  - **target mounted and measured**: one smooth scroll that puts the page's
 *    measured top at the top of the pane, with the gap above it showing.
 *    Nothing else happens — the window does not move until the scroll has
 *    landed, so the target cannot shift under it, and there is no pin
 *    adjustment or correction afterwards.
 *  - **target not mounted**: the window is mounted around it before the first
 *    paint, the spacer above sized by estimate, the page put at the top of
 *    the pane and pinned. No scroll. Nothing is followed until the page has
 *    loaded and been measured.
 *
 * In both cases the page under the top edge of the pane is the target on the
 * first settled frame. That is also how the page in view is *observed*: the
 * page under a probe just below the top edge, from the elements' own boxes.
 * Placement and observation use the same point, so they cannot disagree — a
 * midpoint rule disagreed with a top placement on every page shorter than
 * half the viewport, and the header and the view drifted apart.
 *
 * The visible content is pinned across every re-render: if the page in view
 * has moved because something above it mounted, unmounted or was measured,
 * the scroll position is corrected by exactly that much before paint. A
 * page that changes height after mounting (a ResizeObserver report) is
 * re-pinned synchronously, in the same frame, for the same reason.
 *
 * Scrolls the reader makes itself are not read back: an instant placement is
 * recognised by where it landed, a glide is flagged until it has landed.
 *
 * A held scrollbar is the exception to following. While the thumb is held
 * the window does not move, nothing is fetched and nothing is re-pinned: a
 * window that remounted under the pointer changed the height of the column,
 * the thumb no longer stood for the same place, and the correction and the
 * pointer fought each other. Instead a label shows the page the pane is
 * over, and on release that page is placed, once.
 */

interface ContinuousReaderProps {
  stack: PageStack;
  /** Highlights for a page, by its spine index. */
  matchesFor: (index: number) => readonly number[];
  /** A proximity search's page-level terms on a page, drawn in a second colour. */
  pageTermsFor?: (index: number) => readonly number[];
  /** Whether a highlighted match runs off the top or the bottom of a page. */
  continuesFor?: (index: number) => { prev: boolean; next: boolean };
  onWordClick: (e: React.MouseEvent, token: Token) => void;
  /** Called with the page the reader is on whenever it changes. */
  onActivePage: (entry: PageEntry, index: number) => void;
  /** Single-part books print the page number alone. */
  multiPart: boolean;
  onBackgroundClick?: () => void;
  /**
   * The user scrolled the column by this many pixels (the wheel, the keys).
   * Not the reader's own scrolls: a placement, a glide, a correction that
   * holds the view still, a scroll made through `scrollByLinked`, or a held
   * scrollbar. What a second reader linked to this one follows.
   */
  onUserScroll?: (delta: number) => void;
}

/**
 * Each page's place in its part, from 1, by spine index. A page with no
 * printed number is called by this, and Go finds it by this.
 */
export function positionsInPart(spine: readonly PageEntry[]): number[] {
  const out = new Array<number>(spine.length);
  let n = 0;
  for (let i = 0; i < spine.length; i++) {
    n = i > 0 && spine[i - 1].part_index === spine[i].part_index ? n + 1 : 1;
    out[i] = n;
  }
  return out;
}

/** The part as it is shown and typed: its printed label, or its number in the book where it has none. */
export function shownPart(entry: PageEntry): string {
  return entry.part_label || String(entry.part_index + 1);
}

/** The page as it is shown and typed: its printed number, or its place in the part where it has none. */
export function shownPage(entry: PageEntry, position?: number): string {
  return entry.page_number || String(position ?? entry.page_id);
}

/** The page label as the book prints it: `1:24` in a multi-part book, `24` in one part. */
export function pageLabel(entry: PageEntry, multiPart: boolean, position?: number): string {
  if (!multiPart) return shownPage(entry, position);
  return `${shownPart(entry)}:${shownPage(entry, position)}`;
}

/** What the header and the app drive. */
export interface ContinuousReaderHandle {
  /** The one way the view moves. */
  goTo: (index: number) => void;
  /**
   * Scroll by a distance on behalf of a reader linked to this one. The pages
   * are followed as for a scroll of the user's, but it is not reported
   * through `onUserScroll`. Returns the distance moved: 0 while a placement
   * or a glide is in flight or the scrollbar is held, less than asked at
   * either end of the book.
   */
  scrollByLinked: (delta: number) => number;
  /** The scrolling element. */
  scrollElement: () => HTMLElement | null;
}

/**
 * The gap between cards, in px (`pb-6` on each page, `pt-6` on the column).
 * A page is placed so that this much of the gap above it shows, and the
 * observation probe sits just inside the page below it.
 */
export const CARD_GAP = 24;

/** The longest a glide is given before the reader stops waiting for it. */
const GLIDE_MAX_MS = 1200;

/** A placement in progress: the target, until it has loaded and been measured. */
interface Placement {
  index: number;
}

export const ContinuousReader = forwardRef<ContinuousReaderHandle, ContinuousReaderProps>(function ContinuousReader(
  {
    stack,
    matchesFor,
    pageTermsFor,
    continuesFor,
    onWordClick,
    onActivePage,
    multiPart,
    onBackgroundClick,
    onUserScroll,
  }: ContinuousReaderProps,
  ref
) {
  const { t } = useTranslation('reader');
  const { spine, mounted, pages, offsets, heights, measure, setAnchorIndex, setVisible, anchorIndex, request } = stack;
  const containerRef = useRef<HTMLDivElement>(null);
  const elements = useRef<Map<number, HTMLElement>>(new Map());
  const [placing, setPlacing] = useState<Placement | null>(null);
  /** The placement in progress, readable from the scroll handler without a render. */
  const placingRef = useRef<Placement | null>(null);
  placingRef.current = placing;
  /** A glide is in flight; its landing is being watched. */
  const gliding = useRef(false);
  const rafPending = useRef(false);
  /** The page in view, where its top sat and at what scroll position, so a re-render can put it back. */
  const pinned = useRef<{ index: number; top: number; scroll: number } | null>(null);
  /** Where the reader last put the scroll itself, while that is still true. */
  const selfTop = useRef<number | null>(null);
  /** The scroll position last reported, for the direction of travel. */
  const lastTop = useRef(0);
  /**
   * The scroll position a linked reader has been told about: every scroll
   * event moves it, and so does every scroll the reader makes itself, so
   * the difference at a scroll of the user's is the user's alone.
   */
  const linkTop = useRef(0);
  const onUserScrollRef = useRef(onUserScroll);
  onUserScrollRef.current = onUserScroll;
  /** What was last reported in view, so the same report is not made twice. */
  const lastReported = useRef<{ indices: number[]; direction: ScrollDirection } | null>(null);
  /** Which way the user last scrolled; forward until they have. */
  const lastDirection = useRef<ScrollDirection>(1);
  /** The scrollbar is held: nothing is followed until it is let go. */
  const dragging = useRef(false);
  /** The page under the top of the pane while the scrollbar is held. */
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const isSelfScroll = (top: number) =>
    (selfTop.current !== null && Math.abs(top - selfTop.current) <= 2) || gliding.current;
  /** An instant scroll is over at once: only the event it caused is ignored. */
  const holdFrame = useCallback((expected: number) => {
    selfTop.current = expected;
    requestAnimationFrame(() => {
      selfTop.current = null;
    });
  }, []);

  // ---------------------------------------------------------------- geometry

  /** A page's top, in scroll-content coordinates, from its own box. */
  const topOf = useCallback((el: HTMLElement): number => {
    const c = containerRef.current!;
    return c.scrollTop + el.getBoundingClientRect().top - c.getBoundingClientRect().top;
  }, []);

  /**
   * The page in view: the mounted page under a probe just inside the top
   * edge of the pane, past the gap. `null` when the probe is over a spacer,
   * which a dragged scrollbar can do.
   */
  const pageAtTop = useCallback((): number | null => {
    const c = containerRef.current;
    if (!c) return null;
    const probe = c.getBoundingClientRect().top + CARD_GAP + 1;
    let below: { index: number; top: number } | null = null;
    for (const [index, el] of elements.current) {
      const r = el.getBoundingClientRect();
      if (r.height === 0) continue;
      if (probe >= r.top && probe < r.bottom) return index;
      // The probe is in the column's own top padding, above the first card.
      if (r.top > probe && (!below || r.top < below.top)) below = { index, top: r.top };
    }
    return below && below.top - probe <= CARD_GAP + 1 ? below.index : null;
  }, []);

  /**
   * Tell the stack which mounted pages are in the pane and which way the
   * reader is moving: that, plus one page on, is what it fetches.
   */
  const reportVisible = useCallback(() => {
    const c = containerRef.current;
    if (!c || dragging.current) return;
    const top = c.getBoundingClientRect().top;
    const bottom = top + c.clientHeight;
    const seen: number[] = [];
    for (const [index, el] of elements.current) {
      const r = el.getBoundingClientRect();
      if (r.height === 0) continue;
      if (r.bottom > top && r.top < bottom) seen.push(index);
    }
    seen.sort((a, b) => a - b);
    // The direction is the user's last scroll, recorded by the scroll
    // handler, never read off `scrollTop` here: this runs after every
    // render, and `repin` nudges `scrollTop` in the same effect, so a
    // direction derived here flipped between renders, every report differed
    // from the last, and the state update repeated until React gave up
    // ("Maximum update depth exceeded", when the sidebar reopened over a
    // selection that spanned two cards).
    const direction = lastDirection.current;
    // And the same pages in the same direction are not reported twice. The
    // last report is kept here, not in state, so the comparison cannot
    // itself cause a render.
    const last = lastReported.current;
    if (last && last.direction === direction && last.indices.length === seen.length && last.indices.every((v, i) => v === seen[i])) {
      return;
    }
    lastReported.current = { indices: seen, direction };
    setVisible(seen, direction);
  }, [setVisible]);

  /** Remember where the page in view sits, so a re-render can put it back. */
  const pin = useCallback((index: number) => {
    const c = containerRef.current;
    const el = elements.current.get(index);
    if (!c || !el) return;
    pinned.current = { index, top: el.getBoundingClientRect().top - c.getBoundingClientRect().top, scroll: c.scrollTop };
  }, []);

  /**
   * Put the pinned page back where it was. Called before paint: from the
   * layout effect after every render, and synchronously from a resize
   * report, so a page that changed height after mounting moves nothing on
   * screen.
   *
   * Only what the layout moved is corrected. The column may have been
   * scrolled since the page was pinned (the wheel, or a linked reader), and
   * taking that back as well made the text skip at every page boundary.
   */
  const repin = useCallback(() => {
    const c = containerRef.current;
    const keep = pinned.current;
    // A held scrollbar owns the scroll position; a correction would fight it.
    if (!c || !keep || dragging.current) return;
    const el = elements.current.get(keep.index);
    if (!el) return;
    const before = c.scrollTop;
    let scrolled = before - keep.scroll;
    // A column that got shorter is cut back to its new end by the browser: that is layout, not scrolling.
    const end = c.scrollHeight - c.clientHeight;
    if (scrolled < 0 && end > 0 && before >= end - 1) scrolled = 0;
    const shift = el.getBoundingClientRect().top - c.getBoundingClientRect().top - keep.top + scrolled;
    if (Math.abs(shift) < 0.5) return;
    holdFrame(before + shift);
    c.scrollTop = before + shift;
    const applied = c.scrollTop - before;
    linkTop.current += applied;
    keep.scroll = c.scrollTop - scrolled;
  }, [holdFrame]);

  const registerPage = useCallback((index: number, el: HTMLElement | null) => {
    if (el) elements.current.set(index, el);
    else elements.current.delete(index);
  }, []);

  /** A page reported its height: record it, and hold the view still. */
  const onMeasure = useCallback(
    (index: number, height: number) => {
      measure(index, height);
      repin();
    },
    [measure, repin]
  );

  // The spacers, and the scroll position read back through them. In a book
  // too tall for the browser to lay out they are shrunk, so a position over
  // a spacer is not a real offset: it goes through the same layout.
  const positions = useMemo(() => positionsInPart(spine), [spine]);
  const layout = useMemo(() => columnLayout(mounted, offsets), [mounted, offsets]);
  const pageAtScroll = useCallback((y: number) => indexAtScroll(mounted, offsets, layout, y), [mounted, offsets, layout]);

  // ---------------------------------------------------------------- following

  const handleScroll = useCallback(() => {
    if (rafPending.current) return;
    rafPending.current = true;
    requestAnimationFrame(() => {
      rafPending.current = false;
      const c = containerRef.current;
      if (!c || spine.length === 0) return;
      const moved = c.scrollTop - linkTop.current;
      linkTop.current = c.scrollTop;
      // Until a placement or a glide has landed nothing is followed: the
      // only scrolls are the reader's own.
      if (placingRef.current || gliding.current) return;
      // Every scroll of the reader's own is already out of `moved`, so a
      // correction in the same frame does not hide a scroll of the user's.
      if (isSelfScroll(c.scrollTop) && Math.abs(moved) < 0.5) return;
      // A held scrollbar: say which page the pane is over, and nothing else.
      if (dragging.current) {
        setDragIndex(pageAtTop() ?? pageAtScroll(c.scrollTop + CARD_GAP + 1));
        return;
      }
      // A scroll of the user's: the one place the direction of travel is read.
      if (c.scrollTop !== lastTop.current) lastDirection.current = c.scrollTop < lastTop.current ? -1 : 1;
      lastTop.current = c.scrollTop;
      // Geometry first; the estimated offsets only answer for a fling that
      // has outrun the mounted window, where there is nothing to measure.
      const index = pageAtTop() ?? pageAtScroll(c.scrollTop + CARD_GAP + 1);
      setAnchorIndex(index);
      pin(index);
      reportVisible();
      if (Math.abs(moved) >= 0.5) onUserScrollRef.current?.(moved);
    });
    // `isSelfScroll` closes over refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageAtScroll, setAnchorIndex, spine.length, pageAtTop, pin, reportVisible]);

  // ---------------------------------------------------------------- scrollbar

  /** The scrollbar was let go: settle on the page the pane is over, once. */
  const endDrag = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    setDragIndex(null);
    const c = containerRef.current;
    if (!c || spine.length === 0) return;
    if (c.scrollTop !== lastTop.current) lastDirection.current = c.scrollTop < lastTop.current ? -1 : 1;
    lastTop.current = c.scrollTop;
    const over = pageAtTop();
    if (over !== null) {
      // Still inside the mounted window: follow as an ordinary scroll does.
      setAnchorIndex(over);
      pin(over);
      reportVisible();
      return;
    }
    // Over a spacer: mount the window around that page and place it.
    const index = pageAtScroll(c.scrollTop + CARD_GAP + 1);
    pinned.current = null;
    setAnchorIndex(index);
    setPlacing({ index });
  }, [pageAtScroll, spine.length, pageAtTop, pin, reportVisible, setAnchorIndex]);

  /** A press on the scrollbar itself: outside the pane's content box. */
  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const c = containerRef.current;
    if (!c || e.target !== c || e.button !== 0) return;
    const x = e.clientX - c.getBoundingClientRect().left - c.clientLeft;
    if (x >= 0 && x < c.clientWidth) return;
    if (placingRef.current || gliding.current) return;
    dragging.current = true;
  }, []);

  // The release is listened for on the window: it can land anywhere, and a
  // browser that swallows it over the scrollbar still reports the next
  // pointer move with no button down.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragging.current && e.buttons === 0) endDrag();
    };
    window.addEventListener('mouseup', endDrag, true);
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
    window.addEventListener('blur', endDrag);
    window.addEventListener('mousemove', onMove, true);
    return () => {
      window.removeEventListener('mouseup', endDrag, true);
      window.removeEventListener('pointerup', endDrag, true);
      window.removeEventListener('pointercancel', endDrag, true);
      window.removeEventListener('blur', endDrag);
      window.removeEventListener('mousemove', onMove, true);
    };
  }, [endDrag]);

  // ---------------------------------------------------------------- goTo

  /** A glide to a mounted, measured page: one smooth scroll, then nothing. */
  const glideTo = useCallback(
    (target: number): boolean => {
      const c = containerRef.current;
      const el = elements.current.get(target);
      if (!c || !el) return false;
      const top = Math.max(0, topOf(el) - CARD_GAP);
      pinned.current = null;
      gliding.current = true;
      const started = now();
      const from = c.scrollTop;
      let last = from;
      let moved = false;
      let still = 0;
      c.scrollTo({ top, behavior: 'smooth' });
      // Landing is watched frame by frame: at the target, or no longer
      // moving after having moved, or out of time. Only then is the anchor
      // updated, so the window does not move under the glide.
      const tick = () => {
        const cur = containerRef.current;
        if (!cur || !gliding.current) {
          gliding.current = false;
          return;
        }
        const at = cur.scrollTop;
        if (Math.abs(at - from) > 0.5) moved = true;
        still = Math.abs(at - last) < 0.5 ? still + 1 : 0;
        last = at;
        const landed = Math.abs(at - top) <= 1 || (moved && still >= 3) || now() - started > GLIDE_MAX_MS;
        if (!landed) {
          requestAnimationFrame(tick);
          return;
        }
        gliding.current = false;
        linkTop.current = cur.scrollTop;
        const observed = pageAtTop() ?? target;
        setAnchorIndex(observed);
        pin(observed);
      };
      requestAnimationFrame(tick);
      return true;
    },
    [topOf, pageAtTop, setAnchorIndex, pin]
  );

  /**
   * The one way the view moves. A mounted, measured target is glided to;
   * anything else is placed: the window mounted around it before paint, the
   * page at the top of the pane, pinned, no scroll.
   */
  const goTo = useCallback(
    (index: number) => {
      if (spine.length === 0) return;
      const target = Math.min(Math.max(index, 0), spine.length - 1);
      const ready = pages.has(target) && heights.has(target) && elements.current.has(target);
      if (ready && glideTo(target)) return;
      pinned.current = null;
      gliding.current = false;
      setAnchorIndex(target);
      setPlacing({ index: target });
    },
    [spine.length, pages, heights, glideTo, setAnchorIndex]
  );

  const scrollByLinked = useCallback((delta: number): number => {
    const c = containerRef.current;
    if (!c || placingRef.current || gliding.current || dragging.current) return 0;
    const before = c.scrollTop;
    c.scrollTop = before + delta;
    // Already told: the scroll event this causes is followed, not reported.
    linkTop.current = c.scrollTop;
    return c.scrollTop - before;
  }, []);
  const scrollElement = useCallback(() => containerRef.current, []);

  useImperativeHandle(ref, () => ({ goTo, scrollByLinked, scrollElement }), [goTo, scrollByLinked, scrollElement]);

  // --- a request from outside (opening at a page, a clicked result, a
  //     contents entry): goTo, like everything else
  /** The page a request asked for, until its first highlight has been brought into view. */
  const reveal = useRef<number | null>(null);
  useEffect(() => {
    if (!request) return;
    reveal.current = request.index;
    goTo(request.index);
    // The request's sequence number identifies a new one; goTo is read at
    // that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq]);

  // --- the match on a requested page: a placement or a glide puts the
  //     page's top at the top of the pane, which on a long page can leave
  //     the highlighted words below the fold. Once the page has landed, is
  //     loaded and measured, and its highlights are drawn, the pane is moved
  //     down within the page so the first highlight sits a third of the way
  //     down. Never above the page's top, so the page in view is unchanged.
  useLayoutEffect(() => {
    const target = reveal.current;
    if (target === null) return;
    if (placing || gliding.current) return;
    const c = containerRef.current;
    const el = elements.current.get(target);
    if (!c || !el || !pages.has(target) || !heights.has(target)) return;
    reveal.current = null;
    // A match, or the passage a variants search is made from.
    const hl = el.querySelector<HTMLElement>('[data-highlight="true"]') ?? el.querySelector<HTMLElement>('[data-highlight="page"]');
    if (!hl) return;
    const cTop = c.getBoundingClientRect().top;
    const r = hl.getBoundingClientRect();
    if (r.height === 0) return;
    const hlTop = c.scrollTop + r.top - cTop;
    const hlBottom = hlTop + r.height;
    const viewBottom = c.scrollTop + c.clientHeight;
    if (hlBottom <= viewBottom - CARD_GAP) return;
    const pageTop = Math.max(0, topOf(el) - CARD_GAP);
    const top = Math.max(pageTop, Math.round(hlTop - c.clientHeight / 3));
    if (Math.abs(top - c.scrollTop) < 0.5) return;
    holdFrame(top);
    c.scrollTop = top;
    linkTop.current = c.scrollTop;
    pin(target);
  });

  // --- a placement: the page at the top of the pane before paint, kept
  //     there until it has loaded and been measured
  useLayoutEffect(() => {
    if (!placing) return;
    const c = containerRef.current;
    if (!c) return;
    if (placing.index < mounted.start || placing.index >= mounted.end) return;
    const target = elements.current.get(placing.index);
    if (!target) return;
    const top = Math.max(0, topOf(target) - CARD_GAP);
    if (Math.abs(top - c.scrollTop) > 0.5) {
      holdFrame(top);
      c.scrollTop = top;
      linkTop.current = c.scrollTop;
    }
    pin(placing.index);
    if (pages.has(placing.index) && heights.has(placing.index)) {
      setPlacing(null);
      perfMark('reader:placed');
      perfMeasure('reader:click-to-placed', 'reader:click');
      // The frame after this commit is the first the page is painted in.
      requestAnimationFrame(() => {
        perfMark('reader:first-paint');
        perfMeasure('reader:click-to-first-paint', 'reader:click');
      });
    }
  }, [placing, pages, heights, mounted, topOf, holdFrame, pin]);

  // A new spine (another book) starts the stack's view over; so does the
  // record of what was last reported.
  useEffect(() => {
    lastReported.current = null;
  }, [spine]);

  // --- hold the visible content still across every re-render, and say
  //     what is in view now that it is
  useLayoutEffect(() => {
    repin();
    reportVisible();
  });

  // --- tell the rest of the app where the reader is
  //
  // During a placement the reader is, by definition, on the page it was asked
  // for; no frame in between is reported.
  const activeEntry = spine[anchorIndex];
  useEffect(() => {
    if (!activeEntry) return;
    if (placing && placing.index !== anchorIndex) return;
    onActivePage(activeEntry, anchorIndex);
  }, [activeEntry, anchorIndex, onActivePage, placing]);

  const { before, after } = layout;
  // A page not yet fetched stands at the height the offsets assume for it,
  // so what is below it does not move when it arrives.
  const placeholderHeight = Math.max(200, estimateHeight(heights) - CARD_GAP);

  const items: React.ReactNode[] = [];
  for (let i = mounted.start; i < mounted.end; i++) {
    const entry = spine[i];
    if (!entry) continue;
    const loaded = pages.get(i);
    const startsPart = i > 0 && spine[i - 1].part_index !== entry.part_index;
    if (!loaded) {
      items.push(
        <div key={`${entry.part_index}:${entry.page_id}`} data-page-index={i} ref={(el) => registerPage(i, el)} className="pb-6">
          <div
            className="bg-app-surface border border-app-border-light rounded-xl shadow-app-sm
                       px-10 py-12 text-sm text-app-text-tertiary"
            style={{ minHeight: placeholderHeight }}
          >
            {t('continuous.loadingPage', { label: pageLabel(entry, multiPart, positions[i]) })}
          </div>
        </div>
      );
      continue;
    }
    items.push(
      <PageView
        key={`${entry.part_index}:${entry.page_id}`}
        index={i}
        body={loaded.body}
        tokens={loaded.tokens}
        matched={matchesFor(i)}
        pageTerms={pageTermsFor?.(i)}
        continues={continuesFor?.(i)}
        label={pageLabel(entry, multiPart, positions[i])}
        startsPart={startsPart}
        partLabel={t('continuous.part', { part: entry.part_label ? entry.part_label : entry.part_index + 1 })}
        onWordClick={onWordClick}
        onMeasure={onMeasure}
        onMount={registerPage}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      onMouseDown={handleMouseDown}
      onClick={onBackgroundClick}
      // The reader holds its own place; the browser's scroll anchoring would correct it a second time.
      style={{ overflowAnchor: 'none' }}
      className="flex-1 overflow-y-auto bg-app-bg scrollbar-wide"
      data-testid="reader-scroll"
    >
      {/* Each card carries its own gap below it (PageView's `pb-6`), so a
          spacer is exactly as tall as the pages it stands in for. */}
      {/* The page the pane is over while the scrollbar is held. Zero height,
          so showing it moves nothing. */}
      {dragIndex !== null && spine[dragIndex] && (
        <div className="sticky top-0 h-0 z-10 pointer-events-none" aria-hidden>
          <div
            data-testid="scroll-page-label"
            dir="ltr"
            className="absolute top-3 end-3 px-3 py-1.5 rounded bg-app-text-primary/85 text-white text-sm tabular-nums shadow-app-md"
          >
            {pageLabel(spine[dragIndex], multiPart, positions[dragIndex])}
          </div>
        </div>
      )}
      <div className="max-w-[1200px] mx-auto px-6 pt-6">
        <div style={{ height: before }} aria-hidden data-testid="spacer-before" />
        {items}
        <div style={{ height: after }} aria-hidden data-testid="spacer-after" />
      </div>
    </div>
  );
});
