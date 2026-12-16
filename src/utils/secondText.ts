/**
 * The second text: one book read beside the main reader.
 *
 * There is one for the whole app; it does not belong to a tab. Opening
 * another text in its place keeps the one that was there, at the page it
 * was on, so Back returns to it.
 */
import type { ClickedMatches } from '../types/search';
import type { PageAnchor } from '../hooks/usePageStack';
import type { HighlightRequest } from './highlightRequest';

export interface SecondText {
  bookId: number;
  /** Where the reader should be. */
  anchor: PageAnchor;
  /** The clicked result's own highlights, when it was opened from a result. */
  clickedMatches: ClickedMatches | null;
  /** The search it was opened from, as what every page is asked to highlight. */
  highlight: HighlightRequest | null;
}

export interface SecondState {
  current: SecondText | null;
  /** The text that was here before, at the page it was left on. */
  previous: SecondText | null;
}

export const NO_SECOND: SecondState = { current: null, previous: null };

/** `text` as it should be come back to: at the page it is on now. */
function leftAt(text: SecondText, at: PageAnchor | null): SecondText {
  return at ? { ...text, anchor: { part_index: at.part_index, page_id: at.page_id } } : text;
}

/** Open a text in the second pane. `at` is the page the pane is on now. */
export function openSecond(state: SecondState, text: SecondText, at: PageAnchor | null): SecondState {
  return { current: text, previous: state.current ? leftAt(state.current, at) : state.previous };
}

/** Back to the text that was here before; the one in view becomes the one to come back to. */
export function backSecond(state: SecondState, at: PageAnchor | null): SecondState {
  if (!state.previous) return state;
  return { current: state.previous, previous: state.current ? leftAt(state.current, at) : null };
}

/** The share of the width the second pane takes, kept between sessions. */
const WIDTH_KEY = 'kashshaf_second_pane_width';
export const SECOND_MIN_SHARE = 0.25;
export const SECOND_MAX_SHARE = 0.75;

export function clampShare(share: number): number {
  if (!Number.isFinite(share)) return 0.5;
  return Math.min(SECOND_MAX_SHARE, Math.max(SECOND_MIN_SHARE, share));
}

export function storedShare(): number {
  try {
    const saved = localStorage.getItem(WIDTH_KEY);
    return saved === null ? 0.5 : clampShare(Number(saved));
  } catch {
    return 0.5;
  }
}

export function rememberShare(share: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(clampShare(share)));
  } catch {
    // Not remembered.
  }
}
