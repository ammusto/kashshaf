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
    const filters = await screen.findByRole('button', { name: 'Filters' });
    expect(screen.queryByTestId('tag-panel')).toBeNull();
    fireEvent.click(filters);
    expect(screen.getByTestId('tag-panel')).toBeInTheDocument();
    expect(screen.queryByText('Genre:')).toBeNull();
    expect(screen.getByRole('button', { name: /All Texts \(3\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/^Commentary/));
    expect(screen.getByRole('button', { name: /All Texts \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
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
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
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
    expect(built).toHaveTextContent('Commentary on كتاب واحد');
    fireEvent.click(within(built).getByRole('button', { name: 'Open this work' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    fireEvent.click(within(built).getByRole('button', { name: /built on this work/ }));
    expect(onSelect).toHaveBeenCalledWith([2], 'كتاب واحد');
  });

  it('words a relation it does not know generically', async () => {
    render(
      <BooksProvider api={makeApi('tags')}>
        <Waiting>
          <BookDetailView book={{ id: 3, title: 'كتاب ثلاثة', tags: '[]' }} authorsMap={new Map()} genresMap={new Map()} />
        </Waiting>
      </BooksProvider>
    );
    expect(await screen.findByTestId('book-relations')).toHaveTextContent('Based on شيء');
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
    await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('2 Texts'));
  });

  it('is left as it is when none remain, so that it does not come to mean all texts', async () => {
    render(<BooksProvider api={makeApi('tags')}><Shell initial={[998, 999]} /></BooksProvider>);
    await waitFor(() => expect(screen.getByTestId('text-selection-status')).toHaveTextContent('2 Texts'));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent('2 Texts');
  });
});
