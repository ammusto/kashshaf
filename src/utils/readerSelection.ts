import type { Token } from '../types';
import type { PassageSource, PassageWord } from '../types/passage';
import { MAX_PASSAGE_WORDS } from './passage';

/**
 * Words of the corpus under a selection made in the reader.
 *
 * Every word on a page is drawn in spans that carry its token index, inside
 * an element that carries its page's index, so a selection is read off those
 * and never from its text: what is selected is which tokens, and a half
 * selected word counts as a word.
 */

/** A page's share of a selection: its words `[from, to]`. */
interface SelectedOnPage {
  page: number;
  from: number;
  to: number;
}

/** The range covers some of the element's text, not only touches its edge. */
function covers(range: Range, el: Element): boolean {
  const first = el.firstChild;
  const last = el.lastChild;
  if (!first || !last) return false;
  const own = document.createRange();
  own.setStart(first, 0);
  own.setEnd(last, last.nodeType === Node.TEXT_NODE ? (last.textContent?.length ?? 0) : last.childNodes.length);
  return range.compareBoundaryPoints(Range.START_TO_END, own) > 0 && range.compareBoundaryPoints(Range.END_TO_START, own) < 0;
}

/** The word elements a range covers, on every page in it. */
export function selectedWords(root: Element, range: Range): Element[] {
  return [...root.querySelectorAll('[data-page-index]')]
    .filter((page) => range.intersectsNode(page))
    .flatMap((page) => [...page.querySelectorAll('[data-token]')].filter((el) => covers(range, el)));
}

export function selectedTokens(root: Element, range: Range): SelectedOnPage[] {
  const out: SelectedOnPage[] = [];
  for (const pageEl of root.querySelectorAll('[data-page-index]')) {
    if (!range.intersectsNode(pageEl)) continue;
    let from = Infinity;
    let to = -Infinity;
    for (const el of pageEl.querySelectorAll('[data-token]')) {
      if (!covers(range, el)) continue;
      const token = Number(el.getAttribute('data-token'));
      from = Math.min(from, token);
      to = Math.max(to, token);
    }
    if (from <= to) out.push({ page: Number(pageEl.getAttribute('data-page-index')), from, to });
  }
  return out.sort((a, b) => a.page - b.page);
}

/** The document's selection, when it has text and lies in `root`. */
export function selectionIn(root: Element | null): Range | null {
  const sel = typeof window === 'undefined' ? null : window.getSelection();
  if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return root.contains(range.startContainer) && root.contains(range.endContainer) ? range : null;
}

/**
 * Widens the selection to whole words: a word it only partly covers is taken
 * in from its first letter to its last. The reader marks such a word whole
 * (`selectedWords`), so this makes what is copied what is shown. Returns the
 * selection's text, or null when there is no selection in `root`.
 */
export function selectWholeWords(root: Element | null): string | null {
  const range = selectionIn(root);
  const sel = window.getSelection();
  if (!root || !range || !sel) return null;
  const words = selectedWords(root, range);
  if (words.length > 0) {
    // A word may be drawn in several spans, all carrying its token.
    const spansOf = (el: Element) => {
      const page = el.closest('[data-page-index]');
      const token = el.getAttribute('data-token');
      return page ? [...page.querySelectorAll('[data-token]')].filter((s) => s.getAttribute('data-token') === token) : [el];
    };
    const first = spansOf(words[0])[0];
    const lastSpans = spansOf(words[words.length - 1]);
    const last = lastSpans[lastSpans.length - 1];
    const whole = range.cloneRange();
    const edges = document.createRange();
    edges.setStartBefore(first);
    edges.setEndAfter(last);
    let widened = false;
    if (whole.compareBoundaryPoints(Range.START_TO_START, edges) > 0) {
      whole.setStart(edges.startContainer, edges.startOffset);
      widened = true;
    }
    if (whole.compareBoundaryPoints(Range.END_TO_END, edges) < 0) {
      whole.setEnd(edges.endContainer, edges.endOffset);
      widened = true;
    }
    if (widened) {
      sel.removeAllRanges();
      sel.addRange(whole);
    }
  }
  return sel.toString();
}

/** A loaded page as the reader holds it. */
interface LoadedPage {
  entry: { part_index: number; page_id: number };
  tokens: Token[];
}

const known = (s: string | null | undefined, placeholder: string) => (s && s !== placeholder ? s : null);

/**
 * The passage under a selection, or null when it is not two words or a page
 * in the middle of it has not been loaded. Cut at `MAX_PASSAGE_WORDS`.
 */
export function passageOf(bookId: number, root: Element, range: Range, pageAt: (index: number) => LoadedPage | undefined): PassageSource | null {
  const parts = selectedTokens(root, range);
  if (parts.length === 0) return null;
  const words: PassageWord[] = [];
  const last = parts[parts.length - 1].page;
  for (let page = parts[0].page; page <= last && words.length < MAX_PASSAGE_WORDS; page++) {
    const loaded = pageAt(page);
    if (!loaded) return null;
    const part = parts.find((p) => p.page === page);
    // A page with no words of its own in the middle of a selection adds none.
    if (!part) continue;
    const from = page === parts[0].page ? part.from : 0;
    const to = page === last ? part.to : loaded.tokens.length - 1;
    for (const t of loaded.tokens.slice(from, to + 1)) {
      words.push({
        surface: t.surface,
        lemma: known(t.lemma, 'unknown'),
        root: known(t.root, ''),
        part_index: loaded.entry.part_index,
        page_id: loaded.entry.page_id,
        token: t.idx,
      });
    }
  }
  return words.length >= 2 ? { bookId, words: words.slice(0, MAX_PASSAGE_WORDS) } : null;
}

/** The passage's words on a page, for marking it there. */
export function sourceTokensOn(source: PassageSource, bookId: number, page: { part_index: number; page_id: number }): number[] {
  if (source.bookId !== bookId) return [];
  return source.words.filter((w) => w.part_index === page.part_index && w.page_id === page.page_id).map((w) => w.token);
}
