import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import type { PageEntry, SearchResult, Token, TocNode, SearchResults } from './types';
import type { SearchAPI } from './api';
import { SearchTabsProvider } from './contexts/SearchTabsContext';
import { SearchFormProvider } from './contexts/SearchFormContext';
import { resetTocPaneMemory } from './hooks/useTocPane';
import { installLayout, installResizeObserver, type FakeLayout, withPageBundle } from './components/reader/testLayout';
import App from './App';

/**
 * Reading two texts side by side, through the whole app.
 *
 * The second text stands beside the main reader and belongs to no tab. It
 * is opened from a result's own button or from Browse Texts, and neither
 * moves the main reader or adds a tab. Opening another in its place keeps
 * the first to go back to; Open as main gives it a tab and closes the pane.
 */

const BOOKS = [
  { id: 7, title: 'كتاب سبعة', author_id: 1, parts: 1, in_corpus: true, page_count: 3 },
  { id: 8, title: 'كتاب ثمانية', author_id: 1, parts: 1, in_corpus: true, page_count: 4 },
];

function spineOf(id: number): PageEntry[] {
  const n = id === 7 ? 3 : 4;
  return Array.from({ length: n }, (_, i) => ({ part_index: 0, page_id: i + 1, part_label: '1', page_number: String(i + 1) }));
}

const hit = (id: number, page: number): SearchResult =>
  ({ id, part_index: 0, page_id: page, part_label: '1', page_number: String(page), body: `نص ${page}`, score: 1, matched_token_indices: [0] }) as unknown as SearchResult;

const api = withPageBundle({
  combinedSearch: vi.fn(async (): Promise<SearchResults> => ({ query: 'نص', mode: 'surface', total_hits: 2, results: [hit(7, 2), hit(7, 3)], elapsed_ms: 1 })),
  getWalkStatus: vi.fn(async () => null),
  listBookPages: vi.fn(async (id: number) => spineOf(id)),
  getPage: vi.fn(async (id: number, part: number, page: number) => ({ id, part_index: part, page_id: page, part_label: '1', page_number: String(page), body: `نص ${page}`, score: 1, matched_token_indices: [] }) as unknown as SearchResult),
  getPageTokens: vi.fn(async (_i: number, _p: number, page: number) => ['نص', String(page)].map((surface, idx) => ({ idx, surface, lemma: surface, root: null, pos: 'noun' })) as unknown as Token[]),
  getBookToc: vi.fn(async () => [{ id: 1, parent: 0, title: 'باب', part_index: 0, page_id: 1, page_number: '1', depth: 0, children: [] }] as unknown as TocNode[]),
  getPageByLabel: vi.fn(async () => null),
  getMatchPositionsCombined: vi.fn(async () => [0]),
  getNameMatchPositions: vi.fn(async () => []),
  getAllBooks: vi.fn(async () => BOOKS),
  getBook: vi.fn(async () => null),
  getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
  getGenres: vi.fn(async () => []),
} as unknown as SearchAPI);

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
// jsdom has no layout, so the virtual lists would render nothing: every row is "in view".
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (opts: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: opts.count }, (_, index) => ({ index, key: index, start: index * 56, size: 56 })),
    getTotalSize: () => opts.count * 56,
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
  installResizeObserver(() => 900);
  layout = installLayout({ viewportHeight: 600, pageHeight: () => 900 });
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  });
});

afterEach(() => {
  layout?.restore();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const status = () => screen.getByTestId('text-selection-status');
const resultRows = () => within(screen.getByTestId('results-pane')).queryAllByText('كتاب سبعة');

/** Render the app, run a search, and wait for the reader to open the first hit. */
async function boot() {
  render(
    <SearchTabsProvider>
      <SearchFormProvider>
        <App />
      </SearchFormProvider>
    </SearchTabsProvider>
  );
  await waitFor(() => expect(status()).toHaveTextContent('(All)'));
  fireEvent.change(screen.getByPlaceholderText('ابحث'), { target: { value: 'نص' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(resultRows().length).toBe(2));
  await waitFor(() => expect(document.querySelector('[data-page-index]')).toBeTruthy());
  await layout.settle();
}

/** The reader's book, as its header names it. */
const readerTitle = () => within(screen.getByTestId('reader-pane')).getByTitle('View book details');

const second = () => screen.getByTestId('second-pane');
const secondTitle = () => within(second()).getByTitle('View book details');
const tabTitles = () => screen.getAllByTestId('search-tab').map((el) => el.getAttribute('title'));

describe('the second text', () => {
  it('opens from a result beside the main reader, which stays where it was', async () => {
    await boot();
    expect(screen.queryByTestId('second-pane')).not.toBeInTheDocument();
    expect(readerTitle()).toHaveTextContent('كتاب سبعة');

    fireEvent.click(screen.getAllByTestId('open-second')[1]);

    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب سبعة'));
    // The result's page, in the second pane.
    await waitFor(() => expect(second().querySelector('[data-page-index="2"]')).toBeTruthy());
    // The main reader gives it room and is otherwise untouched: same tab, same results, no new search.
    expect((screen.getByTestId('reader-pane') as HTMLElement).style.marginInlineEnd).toBe('50%');
    expect(tabTitles()).toEqual(['نص']);
    expect(resultRows().length).toBe(2);
    expect(api.combinedSearch).toHaveBeenCalledTimes(1);
    // The contents pane of the main reader is open; here it never opens by itself.
    fireEvent.click(within(screen.getByTestId('reader-pane')).getByRole('button', { name: 'Contents' }));
    expect(within(screen.getByTestId('reader-pane')).getByTestId('toc-pane')).toBeInTheDocument();
    expect(within(second()).queryByTestId('toc-pane')).not.toBeInTheDocument();
    fireEvent.click(within(second()).getByRole('button', { name: 'Contents' }));
    expect(within(second()).getByTestId('toc-pane')).toBeInTheDocument();
    // Its header has no Search in Text; its bar has no Back yet.
    expect(within(second()).queryByRole('button', { name: 'Search in Text' })).not.toBeInTheDocument();
    expect(within(second()).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();

    fireEvent.click(within(second()).getByRole('button', { name: 'Close the second text' }));
    expect(screen.queryByTestId('second-pane')).not.toBeInTheDocument();
    expect((screen.getByTestId('reader-pane') as HTMLElement).style.marginInlineEnd).toBe('');
  });

  it('opens from Browse Texts, is replaced by a result, and Back returns to it', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Browse Texts' }));
    fireEvent.click(await screen.findByText('كتاب ثمانية'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Side by Side' }));

    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب ثمانية'));
    // The browser closed, no tab was added, and the main reader still has its book.
    expect(screen.queryByRole('button', { name: 'Open Text' })).not.toBeInTheDocument();
    expect(tabTitles()).toEqual(['نص']);
    expect(readerTitle()).toHaveTextContent('كتاب سبعة');

    // Another text is already beside the main one: asked about first.
    fireEvent.click(screen.getAllByTestId('open-second')[0]);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Replace current second text?');
    expect(secondTitle()).toHaveTextContent('كتاب ثمانية');
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب سبعة'));
    fireEvent.click(within(second()).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب ثمانية'));
    // And Back again is the text just left.
    fireEvent.click(within(second()).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب سبعة'));
  });

  it('moves to a tab of its own with Open as main, and the pane closes', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Browse Texts' }));
    fireEvent.click(await screen.findByText('كتاب ثمانية'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Side by Side' }));
    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب ثمانية'));

    fireEvent.click(within(second()).getByRole('button', { name: 'Open as main' }));

    await waitFor(() => expect(tabTitles()).toEqual(['نص', 'كتاب ثمانية']));
    expect(screen.queryByTestId('second-pane')).not.toBeInTheDocument();
    await waitFor(() => expect(readerTitle()).toHaveTextContent('كتاب ثمانية'));
  });

  it('is not offered from Browse Texts while no text is open in the main reader', async () => {
    render(
      <SearchTabsProvider>
        <SearchFormProvider>
          <App />
        </SearchFormProvider>
      </SearchTabsProvider>
    );
    await waitFor(() => expect(status()).toHaveTextContent('(All)'));
    fireEvent.click(screen.getByRole('button', { name: 'Browse Texts' }));
    fireEvent.click(await screen.findByText('كتاب ثمانية'));
    expect(await screen.findByRole('button', { name: 'Open Text' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Side by Side' })).not.toBeInTheDocument();
  });

  it('links the two readers on request', async () => {
    await boot();
    fireEvent.click(screen.getAllByTestId('open-second')[0]);
    await waitFor(() => expect(secondTitle()).toHaveTextContent('كتاب سبعة'));
    const link = within(second()).getByRole('button', { name: 'Link scrolling' });
    expect(link).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(link);
    expect(link).toHaveAttribute('aria-pressed', 'true');
  });
});
