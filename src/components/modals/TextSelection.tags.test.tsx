import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { useState } from 'react';
import type { TagCatalogData } from '@kashshaf/shared';
import type { SearchAPI } from '../../api';
import { BooksProvider, useBooks } from '../../contexts/BooksContext';
import { TextSelectionModal } from './TextSelectionModal';
import { MetadataBrowser, BookDetailView } from './MetadataBrowser';
import { SelectionPruner } from '../SelectionPruner';
import { SelectionBar } from '../SelectionBar';

/**
 * Where the corpus has tags, they take the genre filter's place in Select
 * Texts and Browse Texts. Where it has none, or the server has no tag
 * routes, both are exactly as they were, genre filter included.
 */
const TAGS: TagCatalogData = {
  tags: [
    { id: 20, dimension: 'subject', slug: 'law', label: 'Law', parent_id: null, position: 1 },
    { id: 21, dimension: 'subject', slug: 'fiqh', label: 'fiqh', parent_id: 20, position: 1 },
    { id: 10, dimension: 'subject', slug: 'quran', label: 'Qurʾān', parent_id: null, position: 2 },
    { id: 30, dimension: 'form', slug: 'commentary', label: 'commentary', parent_id: null, position: 1 },
    { id: 41, dimension: 'affiliation', slug: 'hanafi', label: 'Ḥanafī', parent_id: null, position: 1 },
  ],
  books: [
    [1, 21, 20, 21, 41],
    [2, 21, 20, 21, 30, 41],
    [3, 10, 10],
  ],
  relations: [
    [2, 'commentary_on', 'كتاب واحد', null, 1],
    [3, 'made_up_relation', 'شيء', null, null],
  ],
};

function makeApi(tags: 'tags' | 'empty' | 'no-route' | 'failing') {
  const api = {
    getAllBooks: vi.fn(async () => [
      { id: 1, title: 'كتاب واحد', author_id: 1, genre_id: 2, token_count: 1000, parts: 1, in_corpus: true, tags: '[]' },
      { id: 2, title: 'كتاب اثنان', author_id: 1, genre_id: 2, token_count: 2500, parts: 1, in_corpus: true, tags: '[]' },
      { id: 3, title: 'كتاب ثلاثة', author_id: 1, genre_id: 3, token_count: 4000, parts: 1, in_corpus: true, tags: '[]' },
    ]),
    getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
    getGenres: vi.fn(async () => [[2, 'fiqh-genre'], [3, 'tafsir-genre']]),
    getBookTagDetail: vi.fn(async (id: number) => ({
      effective: [
        { tag_id: 21, is_primary: true, origin: 'book' },
        { tag_id: 20, is_primary: false, origin: 'implied' },
        { tag_id: 41, is_primary: false, origin: 'author' },
      ],
      own: [{ tag_id: 21, is_primary: true, is_override: false, source: 'some_new_source', confidence: 'low', note: 'by its title' }],
      relations: TAGS.relations.filter((r) => r[0] === id),
    })),
  } as unknown as SearchAPI;
  if (tags === 'tags') api.getTagCatalog = vi.fn(async () => TAGS);
  if (tags === 'empty') api.getTagCatalog = vi.fn(async () => ({ tags: [], books: [], relations: [] }));
  if (tags === 'failing') api.getTagCatalog = vi.fn(async () => Promise.reject(new Error('404')));
  return api;
}

function Picker() {
  const [selected, setSelected] = useState(() => new Set<number>());
  return <TextSelectionModal onClose={() => {}} selectedBookIds={selected} onSelectionChange={setSelected} />;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

describe('Select Texts with tags', () => {
  it('shows the tag panel in place of the genre dropdown and filters by it', async () => {
    render(<BooksProvider api={makeApi('tags')}><Picker /></BooksProvider>);
    // The filters start folded each time the window opens.
    const filters = await screen.findByRole('button', { name: 'Show Filters' });
    expect(screen.queryByTestId('tag-panel')).toBeNull();
    fireEvent.click(filters);
    expect(screen.getByTestId('tag-panel')).toBeInTheDocument();
    expect(screen.queryByText('Genre:')).toBeNull();
    expect(screen.getByRole('button', { name: /All Texts \(3\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/^Commentary/));
    expect(screen.getByRole('button', { name: /All Texts \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Filters \(1\)/ })).toBeInTheDocument();
    // Clear Filters clears the tags with the rest.
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByRole('button', { name: /All Texts \(3\)/ })).toBeInTheDocument();
  });
});

describe.each(['empty', 'no-route', 'failing'] as const)('Select Texts and Browse Texts without tags (%s)', (kind) => {
  it('keep the genre filter and show no tag panel', async () => {
    const { unmount } = render(<BooksProvider api={makeApi(kind)}><Picker /></BooksProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: /All Texts \(3\)/ })).toBeInTheDocument());
    expect(screen.getByText('Genre:')).toBeInTheDocument();
    expect(screen.queryByTestId('tag-panel')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show Filters' })).toBeNull();
    unmount();

    render(<BooksProvider api={makeApi(kind)}><MetadataBrowser onClose={() => {}} /></BooksProvider>);
    await waitFor(() => expect(screen.getByText('Genre:')).toBeInTheDocument());
    expect(screen.queryByTestId('tag-panel')).toBeNull();
    expect(screen.getByRole('button', { name: /^Genre/ })).toBeInTheDocument();
  });
});

describe('a book with tags in its detail view', () => {
  it('shows its tags, where they came from, and what it is built on', async () => {
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    render(
      <BooksProvider api={makeApi('tags')}>
        <Waiting>
          <BookDetailView
            book={{ id: 2, title: 'كتاب اثنان', author_id: 1, tags: '[]' }}
            authorsMap={new Map()}
            genresMap={new Map()}
            onSelectBooks={onSelect}
            onOpenBook={onOpen}
          />
        </Waiting>
      </BooksProvider>
    );
    const card = await screen.findByTestId('book-tags');
    expect(card).toHaveTextContent('Law › Fiqh');
    expect(card).toHaveTextContent('primary');
    await waitFor(() => expect(card).toHaveTextContent('from the author'));
    // How a tag was assigned is not shown; one line says what the tags are.
    expect(screen.queryByTestId('low-confidence')).toBeNull();
    expect(card).not.toHaveTextContent('Source:');
    const built = screen.getByTestId('book-relations');
    // Base Text: what this is to it, the work as a row, and the way to it. Nothing to select here.
    expect(built).toHaveTextContent('Base Text');
    expect(within(built).getByTestId('work-row')).toHaveTextContent('Commentary');
    expect(within(built).getByTestId('work-row')).toHaveTextContent('كتاب واحد');
    fireEvent.click(within(built).getByRole('button', { name: 'View Text' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(within(built).queryByRole('button', { name: /Select/ })).toBeNull();
    expect(screen.queryByTestId('book-derived')).toBeNull();
  });

  it('on a work others are built on, lists them under Source Text For and offers to select them', async () => {
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    render(
      <BooksProvider api={makeApi('tags')}>
        <Waiting>
          <BookDetailView
            book={{ id: 1, title: 'كتاب واحد', author_id: 1, tags: '[]' }}
            authorsMap={new Map()}
            genresMap={new Map()}
            onSelectBooks={onSelect}
            onOpenBook={onOpen}
          />
        </Waiting>
      </BooksProvider>
    );
    const derived = await screen.findByTestId('book-derived');
    expect(derived).toHaveTextContent('Source Text For');
    expect(within(derived).getByTestId('work-row')).toHaveTextContent('Commentary');
    expect(within(derived).getByTestId('work-row')).toHaveTextContent('كتاب اثنان');
    fireEvent.click(within(derived).getByRole('button', { name: 'View Text' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    fireEvent.click(within(derived).getByRole('button', { name: 'Select and search this work' }));
    expect(onSelect).toHaveBeenCalledWith([2], 'كتاب واحد');
    expect(screen.queryByTestId('book-relations')).toBeNull();
  });

  it('words a relation it does not know generically', async () => {
    render(
      <BooksProvider api={makeApi('tags')}>
        <Waiting>
          <BookDetailView book={{ id: 3, title: 'كتاب ثلاثة', tags: '[]' }} authorsMap={new Map()} genresMap={new Map()} />
        </Waiting>
      </BooksProvider>
    );
    const built = await screen.findByTestId('book-relations');
    expect(built).toHaveTextContent('Based on');
    expect(built).toHaveTextContent('شيء');
    // The work it is built on is not one the corpus holds.
    expect(built).toHaveTextContent('Base text is not in corpus');
    expect(within(built).queryByRole('button', { name: 'View Text' })).toBeNull();
  });
});

/** Renders its children once the catalogue has loaded. */
function Waiting({ children }: { children: React.ReactNode }) {
  const { loading } = useBooks();
  return loading ? null : <>{children}</>;
}

describe('a selection holding a text the corpus no longer has', () => {
  function Shell({ initial }: { initial: number[] }) {
    const [selected, setSelected] = useState(() => new Set(initial));
    return (
      <>
        <SelectionPruner selectedBookIds={selected} onChange={setSelected} />
        <SelectionBar onSelectTexts={() => {}} selectedTextsCount={selected.size} />
      </>
    );
  }

  it('counts the texts that remain', async () => {
    render(<BooksProvider api={makeApi('tags')}><Shell initial={[1, 2, 999]} /></BooksProvider>);
    await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('(2)'));
  });

  it('is left as it is when none remain, so that it does not come to mean all texts', async () => {
    render(<BooksProvider api={makeApi('tags')}><Shell initial={[998, 999]} /></BooksProvider>);
    await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('(2)'));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent('(2)');
  });
});

describe('the order of the catalogue by death date', () => {
  it('is by death date, then the author\'s name, then the title, whichever way the dates run', async () => {
    const books = [
      { id: 1, title: 'ج', author_id: 2, death_ah: 300, parts: 1, in_corpus: true },
      { id: 2, title: 'ب', author_id: 1, death_ah: 300, parts: 1, in_corpus: true },
      { id: 3, title: 'ا', author_id: 2, death_ah: 300, parts: 1, in_corpus: true },
      { id: 4, title: 'د', author_id: 3, death_ah: 200, parts: 1, in_corpus: true },
    ];
    const api = {
      getAllBooks: vi.fn(async () => books),
      getAuthors: vi.fn(async () => [[1, 'أحمد'], [2, 'زيد'], [3, 'محمد']]),
      getGenres: vi.fn(async () => []),
      getTagCatalog: vi.fn(async () => ({ tags: [], books: [], relations: [] })),
    } as unknown as SearchAPI;
    const sizes = ['offsetHeight', 'offsetWidth'] as const;
    for (const name of sizes) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 800 });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 800, top: 0, left: 0, right: 800, bottom: 800, x: 0, y: 0, toJSON: () => ({}) });
    try {
      render(<BooksProvider api={api}><MetadataBrowser onClose={() => {}} /></BooksProvider>);
      const titles = () => [...document.querySelectorAll('[dir="rtl"] > div:first-of-type')].map((el) => el.textContent).filter((text) => ['ا', 'ب', 'ج', 'د'].includes(text ?? ''));
      // Earliest first; among those who died in 300, أحمد before زيد, and زيد's two works in alphabetical order.
      await waitFor(() => expect(titles()).toEqual(['د', 'ب', 'ا', 'ج']));
      // The other way round by date, the same within a date.
      fireEvent.click(screen.getByRole('button', { name: /^Death/ }));
      await waitFor(() => expect(titles()).toEqual(['ب', 'ا', 'ج', 'د']));
    } finally {
      for (const name of sizes) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      rect.mockRestore();
    }
  });
});
