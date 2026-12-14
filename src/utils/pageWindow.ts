/**
 * The arithmetic behind the reader's continuous scroll, with no DOM in it.
 *
 * The reader shows one book as a single scrolling column, but mounts only a
 * few pages of it. Two things have to agree for that to feel like one
 * document:
 *
 *  - **the window**: which pages are mounted (a few around the one in view);
 *  - **the spacers**: the height of everything above and below them.
 *
 * A page's height is known only once it has been rendered and measured, so
 * `heights` fills in as the reader is used and every unmeasured page counts
 * as the running mean. Because a page is measured *before* it is unmounted,
 * the spacer that replaces it is exactly as tall as it was: content above the
 * viewport keeps its total height, and the scroll position does not jump.
 */

/** Pages mounted before and after the one in view (so at most 7). */
export const MOUNTED_BEFORE = 3;
export const MOUNTED_AFTER = 3;

/**
 * Pages kept loaded outside the mounted window. A small margin means a
 * one-page scroll back does not refetch, while the cache stays a fixed size
 * however far the reader scrolls.
 */
export const CACHE_MARGIN = 2;

/** Height assumed for a page nothing has measured yet, in px. */
export const DEFAULT_PAGE_HEIGHT = 900;

export interface PageWindow {
  /** First mounted index, inclusive. */
  start: number;
  /** Last mounted index, exclusive. */
  end: number;
}

/** The mounted window around `anchor`, clamped to the book. */
export function windowFor(anchor: number, count: number): PageWindow {
  if (count <= 0) return { start: 0, end: 0 };
  const a = Math.min(Math.max(anchor, 0), count - 1);
  return {
    start: Math.max(0, a - MOUNTED_BEFORE),
    end: Math.min(count, a + MOUNTED_AFTER + 1),
  };
}

/** Which way the reader last moved; 1 (down, on into the book) before it has. */
export type ScrollDirection = 1 | -1;

/**
 * The pages worth fetching: the ones in view, and one beyond them in the
 * direction of travel, all within the mounted window. Not the whole window:
 * seven mounted pages would be seven requests, and a rate limit.
 */
export function wantedFor(visible: number[], direction: ScrollDirection, w: PageWindow): number[] {
  const inWindow = visible.filter((i) => i >= w.start && i < w.end);
  if (inWindow.length === 0) return [];
  const out = new Set(inWindow);
  const ahead = direction >= 0 ? Math.max(...inWindow) + 1 : Math.min(...inWindow) - 1;
  if (ahead >= w.start && ahead < w.end) out.add(ahead);
  return [...out].sort((a, b) => a - b);
}

/** Indices worth keeping loaded for `window`: the window plus a small margin. */
export function cacheRange(w: PageWindow, count: number): PageWindow {
  return {
    start: Math.max(0, w.start - CACHE_MARGIN),
    end: Math.min(count, w.end + CACHE_MARGIN),
  };
}

/** The height to assume for a page that has not been measured. */
export function estimateHeight(heights: ReadonlyMap<number, number>): number {
  if (heights.size === 0) return DEFAULT_PAGE_HEIGHT;
  let sum = 0;
  for (const h of heights.values()) sum += h;
  return sum / heights.size;
}

/**
 * Cumulative pixel offsets: `offsets[i]` is the height of pages before `i`,
 * and `offsets[count]` is the whole book. Measured heights are used where
 * they exist and the running mean everywhere else, so the scrollbar is
 * roughly honest from the first page and exact behind the reader.
 */
export function pageOffsets(count: number, heights: ReadonlyMap<number, number>): number[] {
  const estimate = estimateHeight(heights);
  const offsets = new Array<number>(count + 1);
  offsets[0] = 0;
  for (let i = 0; i < count; i++) {
    offsets[i + 1] = offsets[i] + (heights.get(i) ?? estimate);
  }
  return offsets;
}

/** Height of the spacer standing in for the pages before the window. */
export function spacerBefore(w: PageWindow, offsets: number[]): number {
  return offsets[Math.min(w.start, offsets.length - 1)] ?? 0;
}

/** Height of the spacer standing in for the pages after the window. */
export function spacerAfter(w: PageWindow, offsets: number[]): number {
  const total = offsets[offsets.length - 1] ?? 0;
  return Math.max(0, total - (offsets[Math.min(w.end, offsets.length - 1)] ?? total));
}

/**
 * The page containing pixel `y`, by binary search over `offsets`. Used to
 * re-anchor after a scroll that moved faster than the mounted window — a
 * dragged scrollbar can land in a stretch where nothing is mounted, and no
 * observer would fire there.
 */
export function indexAtOffset(offsets: number[], y: number): number {
  const count = offsets.length - 1;
  if (count <= 0) return 0;
  if (y <= 0) return 0;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The tallest the scrolling column is ever made, in px.
 *
 * A browser cannot lay out anything taller than a fixed limit: about 33.5
 * million px in Chromium and WebKit, about 17.9 million in Firefox. A book
 * of 42,000 pages at 1,500 px a page is 63 million: everything past the
 * limit (volume 55 or so of 110) could not be scrolled to, a jump there
 * landed on blank space, and the page in view was read off a scroll
 * position that could go no further. Ten million is under every limit.
 */
export const MAX_COLUMN_HEIGHT = 10_000_000;

/**
 * How the column is laid out around the mounted window.
 *
 * The mounted pages always have their real height, so reading and scrolling
 * through them is the same in any book. The spacers above and below stand
 * for the pages that are not mounted: at their real height where the whole
 * book fits under the limit (`scale` 1), and otherwise shrunk by one factor,
 * so that the column is exactly the limit tall and the scrollbar still
 * stands for the whole book in proportion.
 */
export interface ColumnLayout {
  /** The spacer above the mounted pages, as rendered. */
  before: number;
  /** The spacer below them, as rendered. */
  after: number;
  /** Rendered px per real px in the spacers: 1 unless the book is too tall. */
  scale: number;
}

export function columnLayout(w: PageWindow, offsets: number[], limit: number = MAX_COLUMN_HEIGHT): ColumnLayout {
  const last = offsets.length - 1;
  const total = offsets[last] ?? 0;
  const start = offsets[Math.min(w.start, last)] ?? 0;
  const end = offsets[Math.min(w.end, last)] ?? total;
  const realBefore = start;
  const realAfter = Math.max(0, total - end);
  const outside = realBefore + realAfter;
  if (total <= limit || outside <= 0) return { before: realBefore, after: realAfter, scale: 1 };
  const scale = Math.max(0, limit - (end - start)) / outside;
  return { before: realBefore * scale, after: realAfter * scale, scale };
}

/**
 * The page at scroll position `y` of a column laid out by [`columnLayout`]:
 * inside a spacer the position is first taken back to real px. Where the
 * column is not scaled this is [`indexAtOffset`].
 */
export function indexAtScroll(w: PageWindow, offsets: number[], layout: ColumnLayout, y: number): number {
  if (layout.scale === 1) return indexAtOffset(offsets, y);
  const last = offsets.length - 1;
  const start = offsets[Math.min(w.start, last)] ?? 0;
  const end = offsets[Math.min(w.end, last)] ?? start;
  const mounted = end - start;
  if (y < layout.before) return indexAtOffset(offsets, layout.scale > 0 ? y / layout.scale : 0);
  if (y < layout.before + mounted) return indexAtOffset(offsets, start + (y - layout.before));
  return indexAtOffset(offsets, layout.scale > 0 ? end + (y - layout.before - mounted) / layout.scale : end);
}

/** Keys of `loaded` that fall outside the range worth keeping. */
export function evictable(loaded: Iterable<number>, keep: PageWindow): number[] {
  const out: number[] = [];
  for (const i of loaded) {
    if (i < keep.start || i >= keep.end) out.push(i);
  }
  return out;
}
