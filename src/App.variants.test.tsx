import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import type { PageEntry, SearchResult, SearchResults, Token } from './types';
import type { FormCheck, PassageHit, PassageQuery, PassageResults } from './types/passage';
import type { SearchAPI } from './api';
import { SearchTabsProvider } from './contexts/SearchTabsContext';
import { SearchFormProvider } from './contexts/SearchFormContext';
import { resetTocPaneMemory } from './hooks/useTocPane';
import { installLayout, installResizeObserver, type FakeLayout } from './components/reader/testLayout';
import App from './App';

/**
 * The Variants search through the whole app: a passage highlighted in the
 * reader, terms made of its words, and one search, when Search is pressed
 * and at no other time.
 */

const BOOKS = [
  { id: 7, title: 'كتاب سبعة', author_id: 1, parts: 1, in_corpus: true, page_count: 3 },
  { id: 8, title: 'كتاب ثمانية', author_id: 1, parts: 1, in_corpus: true, page_count: 3 },
];
const TEXT = ['خرج', 'رسول', 'الله', 'الي', 'السوق'];
const spine: PageEntry[] = [1, 2, 3].map((n) => ({ part_index: 0, page_id: n, part_label: '1', page_number: String(n) }));
const row = (id: number, page: number, extra: object = {}) =>
  ({ id, part_index: 0, page_id: page, part_label: '1', page_number: String(page), body: TEXT.join(' '), score: 1, matched_token_indices: [0], ...extra }) as unknown as SearchResult;

const passageHit = (id: number, page: number, places: number): PassageHit =>
  ({
    ...row(id, page),
    matched_token_indices: [0, 4],
    terms_matched: 2,
    places_in_book: places,
    fragments: [{ part_index: 0, page_id: page, start_token: 0, text: TEXT.join(' '), words: [0, 4], terms: [0, 1] }],
  }) as unknown as PassageHit;

const answer = (results: PassageHit[], more: Partial<PassageResults> = {}): PassageResults => ({
  results,
  total_rows: results.length,
  total_places: results.reduce((n, h) => n + h.places_in_book, 0),
  total_books: results.length,
  terms_total: 2,
  window: 50,
  was_capped: false,
  elapsed_ms: 5,
  ...more,
});

const passageSearch = vi.fn(async (_q: PassageQuery, _f: unknown, book: number | null): Promise<PassageResults> =>
  book === null ? answer([passageHit(8, 2, 2), passageHit(7, 3, 1)]) : answer([passageHit(8, 2, 2), passageHit(8, 3, 2)])
);
const check = (pages: number): FormCheck => ({ cleaned: 'x', words: [{ value: 'x', pages, exact: true }], completions: pages > 0 ? [{ value: 'خرجة', pages: 3 }] : [], elapsed_us: 1 });
const checkWordForm = vi.fn(async (_field: string, value: string) => check(value.includes('قق') ? 0 : 12));
const fillWordForm = vi.fn(async () => ({ surface: 'ذهب', lemma: 'ذهب', root: 'ذ.ه.ب' }));

const api = {
  combinedSearch: vi.fn(async (): Promise<SearchResults> => ({ query: 'x', mode: 'surface', total_hits: 1, results: [row(7, 1)], elapsed_ms: 1 })),
  getWalkStatus: vi.fn(async () => null),
  listBookPages: vi.fn(async () => spine),
  getPageBundle: vi.fn(async (id: number, _part: number, page: number) => ({
    page: row(id, page),
    tokens: TEXT.map((surface, idx) => ({ idx, surface, lemma: surface, root: surface === 'الي' ? null : 'ر.ر.ر', pos: 'noun' })) as unknown as Token[],
    matches: [],
    continues_prev: false,
    continues_next: false,
  })),
  getBookToc: vi.fn(async () => []),
  getAllBooks: vi.fn(async () => BOOKS),
  getBook: vi.fn(async () => null),
  getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
  getGenres: vi.fn(async () => []),
  passageSearch,
  checkWordForm,
  fillWordForm,
} as unknown as SearchAPI;

vi.mock('./contexts/OperatingModeContext', () => ({
  useOperatingMode: () => ({
    mode: 'online',
    corpusDownloaded: false,
    loading: false,
    api,
    setMode: vi.fn(),
    refreshCorpusStatus: vi.fn(async () => {}),
    capabilities: null,
    refreshCapabilities: vi.fn(async () => {}),
  }),
  saveOnlineModePreference: vi.fn(async () => {}),
}));
vi.mock('./utils/platform', () => ({ isWebTarget: () => true, isDesktopTarget: () => false, getApiBaseUrl: () => '' }));
vi.mock('./utils/announcements', () => ({ getEligibleAnnouncements: vi.fn(async () => []) }));
// The history is the desktop's database here; the web build's own does as well.
vi.mock('./utils/storage', async (original) => {
  const real = await original<typeof import('./utils/storage')>();
  return { ...real, addToHistory: real.webAddToHistory, getSearchHistory: real.webGetSearchHistory, getAppSetting: real.webGetAppSetting, setAppSetting: real.webSetAppSetting };
});
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (opts: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: opts.count }, (_, index) => ({ index, key: index, start: index * 48, size: 48 })),
    getTotalSize: () => opts.count * 48,
    scrollToIndex: () => {},
    scrollToOffset: () => {},
    measureElement: () => {},
    measure: () => {},
  }),
}));

let layout: FakeLayout;

beforeEach(() => {
  resetTocPaneMemory();
  localStorage.clear();
  localStorage.setItem('kashshaf_app_settings', JSON.stringify({ 'ui.show_experimental': 'true', 'ui.auto_collapse_sidebar': 'true' }));
  installResizeObserver(() => 900);
  layout = installLayout({ viewportHeight: 600, pageHeight: () => 900 });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
  );
});

afterEach(() => {
  layout?.restore();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const app = () =>
  render(
    <SearchTabsProvider>
      <SearchFormProvider>
        <App />
      </SearchFormProvider>
    </SearchTabsProvider>
  );

/** The app with a text open in the main reader, from a Terms search. */
async function boot() {
  app();
  await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('All Texts'));
  fireEvent.change(screen.getByPlaceholderText('ابحث'), { target: { value: 'رسول' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(screen.getByTestId('reader-pane').querySelector('[data-page-index="0"] [data-token="4"]')).toBeTruthy());
  await layout.settle();
}

/** Select words `[a, b]` of a page, as a drag over them would. */
async function select(root: Element, page: number, a: number, b: number) {
  const word = (n: number) => root.querySelector(`[data-page-index="${page}"] [data-token="${n}"]`)!;
  await waitFor(() => expect(word(b)).toBeTruthy());
  const range = document.createRange();
  range.setStart(word(a).firstChild!, 1);
  range.setEnd(word(b).lastChild!, 1);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  fireEvent.mouseUp(window, { button: 0 });
}

const panel = () => screen.getByTestId('variants-form');
const words = () => within(screen.getByTestId('passage-words')).getAllByRole('button');
const click = (el: Element) => {
  fireEvent.mouseDown(el, { button: 0 });
  fireEvent.mouseUp(window, { button: 0 });
};
/** The query line as it is copied, without the marks that keep its order on screen. */
const queryLine = () => screen.getByTestId('query-line').textContent!.replace(/[\u2068\u2069]/g, '');
const searchButton = () => within(panel()).getByRole('button', { name: 'Search' });

/** Highlight the first page's text in the main reader and ask for variants. */
async function findInMain() {
  await boot();
  await select(screen.getByTestId('reader-pane'), 0, 0, 4);
  fireEvent.click(await screen.findByTestId('find-variants'));
  await waitFor(() => expect(panel()).toBeInTheDocument());
}

/** The same, with two terms chosen and Search pressed. */
async function searched() {
  await findInMain();
  click(words()[0]);
  click(words()[4]);
  fireEvent.click(searchButton());
  // With that setting on, the sidebar folds for a search, as for any other: open it again.
  fireEvent.click(await screen.findByTitle(/Open sidebar/));
  await waitFor(() => expect(screen.getAllByTestId('passage-row')).toHaveLength(2));
}

describe('the variants search', () => {
  it('opens on a selection with its words laid out, nothing chosen and nothing run', async () => {
    await findInMain();
    expect(words().map((w) => w.textContent)).toEqual(TEXT);
    expect(words().every((w) => w.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(screen.queryByTestId('term-box')).not.toBeInTheDocument();
    expect(searchButton()).toBeDisabled();
    expect(within(panel()).getByRole('status')).toHaveTextContent('Add at least two terms');
    // The passage stays marked in the reader it was highlighted in.
    expect(screen.getByTestId('reader-pane').querySelectorAll('[data-highlight="page"]').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('second-pane')).not.toBeInTheDocument();
    expect(passageSearch).not.toHaveBeenCalled();
  });

  it('marks whole words while they are selected, and no longer once they are not', async () => {
    await boot();
    const pane = screen.getByTestId('reader-pane');
    await select(pane, 0, 1, 3);
    fireEvent(document, new Event('selectionchange'));
    const picked = () => [...pane.querySelectorAll('[data-picked]')].map((e) => e.textContent);
    await waitFor(() => expect(picked()).toEqual(TEXT.slice(1, 4)));
    window.getSelection()!.removeAllRanges();
    fireEvent(document, new Event('selectionchange'));
    await waitFor(() => expect(picked()).toEqual([]));
  });

  it('shows a text\'s details over its title, as any result does', async () => {
    await searched();
    const title = within(screen.getAllByTestId('passage-row')[0]).getByText('كتاب ثمانية');
    expect(screen.queryByText('مؤلف')).not.toBeInTheDocument();
    fireEvent.mouseEnter(title.parentElement!);
    expect(await screen.findByText('مؤلف')).toBeInTheDocument();
    fireEvent.mouseLeave(title.parentElement!);
    expect(screen.queryByText('مؤلف')).not.toBeInTheDocument();
  });

  it('opens on a right click and on the shortcut too', async () => {
    await boot();
    const pane = screen.getByTestId('reader-pane');
    await select(pane, 0, 1, 3);
    fireEvent.contextMenu(pane.querySelector('[data-page-index="0"] [data-token="2"]')!);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Find variants/ }));
    await waitFor(() => expect(words().map((w) => w.textContent)).toEqual(TEXT.slice(1, 4)));
    await select(pane, 0, 0, 1);
    fireEvent.keyDown(window, { key: 'F', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(words().map((w) => w.textContent)).toEqual(TEXT.slice(0, 2)));
    expect(passageSearch).not.toHaveBeenCalled();
  });

  it('makes a term of a clicked word and a phrase of words dragged over, and still runs nothing', async () => {
    await findInMain();
    click(words()[0]);
    fireEvent.mouseDown(words()[1], { button: 0 });
    fireEvent.mouseEnter(words()[2]);
    fireEvent.mouseUp(window, { button: 0 });
    const boxes = screen.getAllByTestId('term-box');
    expect(boxes.map((b) => b.textContent)).toEqual([expect.stringContaining('Term 1'), expect.stringContaining('Phrase 1')]);
    expect(queryLine()).toBe('(surface خرج OR lemma خرج) AND (surface رسول الله OR lemma رسول الله); within 50 words');
    // Closed until clicked; then its rows, with the root unticked.
    expect(within(boxes[0]).queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(within(boxes[0]).getByRole('button', { expanded: false }));
    expect(within(boxes[0]).getAllByRole('textbox')).toHaveLength(3);
    expect(within(boxes[0]).getByRole('checkbox', { name: /use the root/ })).not.toBeChecked();
    expect(searchButton()).toBeEnabled();
    expect(passageSearch).not.toHaveBeenCalled();
  });

  it('checks what is typed against the corpus, offers completions, and marks the term edited', async () => {
    await findInMain();
    click(words()[0]);
    const box = screen.getByTestId('term-box');
    fireEvent.click(within(box).getByRole('button', { expanded: false }));
    const surface = within(box).getByRole('textbox', { name: 'Term 1: surface' });
    checkWordForm.mockClear();
    // Three keystrokes, one question.
    for (const v of ['خر', 'خرج', 'خرجه']) fireEvent.change(surface, { target: { value: v } });
    expect(checkWordForm).not.toHaveBeenCalled();
    fireEvent.mouseDown((await within(box).findByText('خرجة')).closest('button')!);
    expect(checkWordForm.mock.calls.filter((c) => c[0] === 'surface').map((c) => c[1])).toEqual(['خرجه']);
    expect(surface).toHaveValue('خرجة');
    expect(within(box).getByText('edited')).toBeInTheDocument();
    // Counts are not shown; only a word the corpus lacks is remarked on.
    expect(box).not.toHaveTextContent(/pages|12/);
    expect(within(box).queryByText('not in the corpus')).not.toBeInTheDocument();
    fireEvent.change(surface, { target: { value: 'قققق' } });
    await waitFor(() => expect(surface).toHaveAttribute('aria-invalid', 'true'));
    expect(within(box).getAllByText('not in the corpus').length).toBeGreaterThan(0);
    expect(passageSearch).not.toHaveBeenCalled();
  });

  it('takes a synonym and fills in its other rows', async () => {
    await findInMain();
    click(words()[0]);
    const box = screen.getByTestId('term-box');
    fireEvent.click(within(box).getByRole('button', { expanded: false }));
    fireEvent.click(within(box).getByRole('button', { name: 'Add synonym' }));
    const synonym = within(box).getByTestId('synonym');
    expect(within(synonym).getByRole('button', { name: 'Fill in' })).toBeDisabled();
    fireEvent.change(within(synonym).getByRole('textbox', { name: 'Synonym 1: surface' }), { target: { value: 'ذهب' } });
    fireEvent.click(within(synonym).getByRole('button', { name: 'Fill in' }));
    await waitFor(() => expect(within(synonym).getByRole('textbox', { name: 'Synonym 1: root' })).toHaveValue('ذهب'));
    expect(fillWordForm).toHaveBeenCalledWith('surface', 'ذهب');
    fireEvent.click(within(box).getByRole('button', { name: 'Add synonym' }));
    expect(within(box).queryByRole('button', { name: 'Add synonym' })).not.toBeInTheDocument();
    expect(queryLine()).toContain('[surface ذهب OR lemma ذهب]');
  });

  it('on Search moves the text to the second window, with its passage marked, and lists results in the main one', async () => {
    await searched();
    expect(passageSearch).toHaveBeenCalledTimes(1);
    const [query] = passageSearch.mock.calls[0];
    expect(query.min_terms).toBe(2);
    // By date, as in the other searches.
    expect(query.sort).toBe('earliest');
    expect(query.source).toEqual([{ id: 7, part_index: 0, page_id: 1, from: 0, to: 5 }]);
    const second = screen.getByTestId('second-pane');
    expect(within(second).getByTitle('View book details')).toHaveTextContent('كتاب سبعة');
    await waitFor(() => expect(second.querySelectorAll('[data-highlight="page"]')).toHaveLength(5));
    const first = screen.getAllByTestId('passage-row')[0];
    expect(first).toHaveTextContent('2 of 2');
    expect([...first.querySelectorAll('[data-term]')].map((e) => [e.textContent, e.getAttribute('title')])).toEqual([
      ['خرج1', 'Term 1'],
      ['السوق2', 'Term 2'],
    ]);
    expect(screen.getByTestId('passage-summary')).toHaveTextContent('3 passages, texts: 2');
  });

  it('leaves the results as they are after an edit, marked out of date, until Search is pressed again', async () => {
    await searched();
    expect(screen.queryByTestId('results-stale')).not.toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Same page' }));
    expect(screen.getByTestId('results-stale')).toBeInTheDocument();
    expect(screen.getAllByTestId('passage-row')).toHaveLength(2);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(passageSearch).toHaveBeenCalledTimes(1);
    // Put back as it was, they are up to date again.
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Within' }));
    expect(screen.queryByTestId('results-stale')).not.toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Same page' }));
    fireEvent.click(searchButton());
    await waitFor(() => expect(passageSearch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('results-stale')).not.toBeInTheDocument());
    // The same tab, not another.
    expect(screen.getAllByTestId('search-tab')).toHaveLength(2);
  });

  it('takes a number of words, marks the results out of date, and searches with it only on Search', async () => {
    await searched();
    const box = within(panel()).getByRole('spinbutton');
    expect(box).toHaveValue(50);
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.queryByTestId('results-stale')).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: '20' } });
    expect(screen.getByTestId('results-stale')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: '9999' } });
    fireEvent.blur(box);
    expect(box).toHaveValue(20);
    expect(passageSearch).toHaveBeenCalledTimes(1);
    fireEvent.click(searchButton());
    await waitFor(() => expect(passageSearch).toHaveBeenCalledTimes(2));
    expect(passageSearch.mock.calls[1][0]).toMatchObject({ distance: 'words', window: 20 });
  });

  it('opens the first result beside the source, with the list beneath, and another when its row is clicked', async () => {
    await searched();
    const reader = () => screen.getByTestId('reader-pane');
    const title = () => within(reader()).getByTitle('View book details');
    await waitFor(() => expect(title()).toHaveTextContent('كتاب ثمانية'));
    await waitFor(() =>
      expect([...reader().querySelectorAll('[data-page-index="1"] [data-highlight="true"]')].map((e) => e.textContent)).toEqual(['خرج', 'السوق'])
    );
    expect(within(screen.getByTestId('second-pane')).getByTitle('View book details')).toHaveTextContent('كتاب سبعة');
    const rows = () => within(screen.getByTestId('results-pane')).getAllByTestId('passage-row');
    expect(rows()[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(rows()[1]);
    await waitFor(() => expect(title()).toHaveTextContent('كتاب سبعة'));
    expect(rows()[1]).toHaveAttribute('aria-selected', 'true');
    expect(passageSearch).toHaveBeenCalledTimes(1);
  });

  it('opens out the other places of one book', async () => {
    await searched();
    fireEvent.click(screen.getByTitle('Show 1 more place in this text'));
    await waitFor(() => expect(screen.getAllByTestId('passage-place')).toHaveLength(1));
    expect(passageSearch.mock.calls[1][2]).toBe(8);
    fireEvent.click(screen.getByTitle('Show only the best place'));
    expect(screen.queryByTestId('passage-place')).not.toBeInTheDocument();
  });

  it('moves nothing when the passage was highlighted in the second window', async () => {
    await searched();
    const second = screen.getByTestId('second-pane');
    const page = second.querySelector('[data-page-index="0"]');
    await select(second, 0, 0, 2);
    fireEvent.click(await screen.findByTestId('find-variants'));
    await waitFor(() => expect(words()).toHaveLength(3));
    click(words()[0]);
    click(words()[1]);
    fireEvent.click(searchButton());
    await waitFor(() => expect(passageSearch).toHaveBeenCalledTimes(2));
    // The same reader, the same page element: it was not opened again.
    expect(screen.getByTestId('second-pane').querySelector('[data-page-index="0"]')).toBe(page);
    expect(within(second).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it('chooses a number of words by a click anywhere on it, and opens Help at its own page', async () => {
    await findInMain();
    click(words()[0]);
    click(words()[4]);
    const within50 = within(panel()).getByRole('radio', { name: 'Within' });
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Same page' }));
    expect(within50).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(within(panel()).getByText('words'));
    expect(within50).toHaveAttribute('aria-checked', 'true');
    expect(panel()).not.toHaveTextContent('Searching all texts');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(screen.getByTestId('variants-empty')).getByRole('button', { name: 'Help' }));
    expect(await screen.findByText('About Variant Search')).toBeInTheDocument();
  });

  it('says so when nothing is found, and does not try anything else', async () => {
    passageSearch.mockResolvedValueOnce(answer([]));
    await findInMain();
    click(words()[0]);
    click(words()[4]);
    fireEvent.click(searchButton());
    expect(await within(screen.getByTestId('reader-pane')).findByText('No results found')).toBeInTheDocument();
    expect(await screen.findByTestId('no-passages')).toHaveTextContent('No passage has 2 of these 2 terms this close together.Try a wider distance.');
    expect(passageSearch).toHaveBeenCalledTimes(1);
  });

  it('keeps recent searches; one brought back waits for Search', async () => {
    await searched();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Clear' }));
    expect(screen.getByTestId('variants-empty')).toHaveTextContent(/^Highlight text in a book to find variants\. To learn more, look at Help/);
    const recent = () => screen.queryByText('Recent Variant Searches');
    fireEvent.click(screen.getByRole('button', { name: 'Recent variant searches' }));
    expect(recent()).not.toBeNull();
    // Escape closes the list, and nothing under it.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(recent()).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByTestId('second-pane')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recent variant searches' }));
    const dialog = recent()!.closest('.fixed') as HTMLElement;
    fireEvent.click(await within(dialog).findByText('خرج · السوق'));
    expect(screen.getAllByTestId('term-box')).toHaveLength(2);
    expect(searchButton()).toBeEnabled();
    expect(passageSearch).toHaveBeenCalledTimes(1);
  });
});

describe('an experimental feature', () => {
  it('is nowhere to be found until Settings is asked for it, and confirmed', async () => {
    localStorage.clear();
    await boot();
    const tab = () => screen.queryByRole('button', { name: 'Variants' });
    const open = screen.queryByTitle(/Open sidebar/);
    if (open) fireEvent.click(open);
    expect(tab()).toBeNull();
    await select(screen.getByTestId('reader-pane'), 0, 0, 4);
    await layout.settle();
    expect(screen.queryByTestId('find-variants')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const box = () => screen.getByTestId('setting-experimental') as HTMLInputElement;
    expect(box().checked).toBe(false);
    fireEvent.click(box());
    expect(screen.getByText(/still under development and have not been fully tested/)).toBeInTheDocument();
    // Escape is Cancel: Settings stays, and nothing has changed.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(box().checked).toBe(false);
    expect(tab()).toBeNull();
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(box().checked).toBe(true);
    expect(tab()).toBeInTheDocument();
    // Off again at once, the search in hand or not.
    fireEvent.click(tab()!);
    expect(screen.getByTestId('variants-empty')).toBeInTheDocument();
    fireEvent.click(box());
    expect(tab()).toBeNull();
    expect(screen.queryByTestId('variants-empty')).toBeNull();
  });
});

describe('a search that finds nothing', () => {
  it('says so in the reader as well as in the results', async () => {
    vi.mocked(api.combinedSearch).mockResolvedValueOnce({ query: 'x', mode: 'surface', total_hits: 0, results: [], elapsed_ms: 1 } as unknown as SearchResults);
    app();
    await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('All Texts'));
    expect(screen.getByTestId('reader-pane')).toHaveClass('bg-app-bg');
    fireEvent.change(screen.getByPlaceholderText('ابحث'), { target: { value: 'رسول' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await within(screen.getByTestId('reader-pane')).findByText('No results found')).toBeInTheDocument();
    expect(within(screen.getByTestId('results-pane')).getByText('No results found')).toBeInTheDocument();
    expect(screen.getByTestId('reader-pane')).toHaveClass('bg-white');
  });
});
