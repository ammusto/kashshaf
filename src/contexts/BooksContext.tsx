import { createContext, useContext, useState, useEffect, useMemo, ReactNode, useCallback } from 'react';
import type { BookMetadata } from '../types';
import i18n from '../i18n';
import type { SearchAPI } from '../api';
import { buildCatalogue, fetchFullBook, isLightRow, keyedAs, type AuthorEntry } from '../utils/catalog';
import { buildTagIndex, EMPTY_TAG_INDEX, type TagIndex } from '../utils/tags';

interface BooksContextValue {
  /** All books loaded at startup */
  books: BookMetadata[];
  /** Map of book ID to book metadata for O(1) lookups */
  booksMap: Map<number, BookMetadata>;
  /** All authors as [id, name] pairs */
  authors: [number, string][];
  /** Map of author ID to author name for O(1) lookups */
  authorsMap: Map<number, string>;
  /**
   * The authors with their romanized names, their own years and the text a
   * typed query is matched against. In a 5.0.0 corpus the ids here, in
   * `authors` and on `book.author_id` are person ids (`authorsByPerson`).
   */
  authorEntries: Map<number, AuthorEntry>;
  authorsByPerson: boolean;
  /** All genres as [id, name] pairs */
  genres: [number, string][];
  /** Map of genre ID to genre name for O(1) lookups */
  genresMap: Map<number, string>;
  /**
   * The tags of the corpus, indexed for filtering and counting in the
   * client. Not `present` for a corpus or a server without them.
   */
  tagIndex: TagIndex;
  /** Loading state */
  loading: boolean;
  /** Error message if loading failed */
  error: string | null;
  /** Reload books data (useful after mode change) */
  reload: () => Promise<void>;
  /** The API the catalogue came from, for the on-open fetches. */
  api: SearchAPI;
}

const BooksContext = createContext<BooksContextValue | null>(null);

interface BooksProviderProps {
  children: ReactNode;
  /** The API instance to use for data access */
  api: SearchAPI;
}

export function BooksProvider({ children, api }: BooksProviderProps) {
  const [books, setBooks] = useState<BookMetadata[]>([]);
  const [authors, setAuthors] = useState<[number, string][]>([]);
  const [genres, setGenres] = useState<[number, string][]>([]);
  const [authorEntries, setAuthorEntries] = useState<Map<number, AuthorEntry>>(new Map());
  const [authorsByPerson, setAuthorsByPerson] = useState(false);
  const [tagIndex, setTagIndex] = useState<TagIndex>(EMPTY_TAG_INDEX);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load all books, authors, and genres
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      console.log('[BooksContext] Loading metadata from API...');
      const [booksData, authorsData, genresData, personsData, tagData] = await Promise.all([
        api.getAllBooks(),
        api.getAuthors(),
        api.getGenres(),
        // Persons are an addition: a corpus without them, or a failure to
        // fetch them, leaves the catalogue keyed by author id as before.
        (api.getPersons?.() ?? Promise.resolve({ persons: [], links: [] })).catch((err) => {
          console.warn('[BooksContext] persons unavailable:', err);
          return { persons: [], links: [] };
        }),
        // Tags are an addition too: without them the genre filter stays.
        (api.getTagCatalog?.() ?? Promise.resolve(null)).catch((err) => {
          console.warn('[BooksContext] tags unavailable:', err);
          return null;
        }),
      ]);
      // The light catalogue (online) is in-corpus only and carries no
      // in_corpus field; the desktop's full rows carry it and may say false.
      const inCorpusBooks = booksData.filter(book => book.in_corpus !== false);
      console.log(`[BooksContext] Loaded ${booksData.length} total books (${inCorpusBooks.length} in corpus), ${authorsData.length} authors, ${genresData.length} genres`);
      const catalogue = buildCatalogue(inCorpusBooks, authorsData, personsData.persons, personsData.links);
      setBooks(catalogue.books);
      setAuthors(catalogue.authors);
      setAuthorEntries(catalogue.entries);
      setAuthorsByPerson(catalogue.byPerson);
      setGenres(genresData);
      setTagIndex(buildTagIndex(tagData));
      setError(null);
    } catch (err) {
      console.error('[BooksContext] Failed to load books:', err);
      setError(i18n.t('app:books.loadFailed', { error: String(err) }));
    } finally {
      setLoading(false);
    }
  }, [api]);

  // Load data on mount and when API changes
  useEffect(() => {
    loadData();
  }, [loadData]);

  // Create a Map for O(1) lookups by ID
  const booksMap = useMemo(() => {
    const map = new Map<number, BookMetadata>();
    for (const book of books) {
      map.set(book.id, book);
    }
    return map;
  }, [books]);

  // Create author lookup map
  const authorsMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, name] of authors) {
      map.set(id, name);
    }
    return map;
  }, [authors]);

  // Create genre lookup map
  const genresMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, name] of genres) {
      map.set(id, name);
    }
    return map;
  }, [genres]);

  const value: BooksContextValue = {
    books,
    booksMap,
    authors,
    authorsMap,
    authorEntries,
    authorsByPerson,
    genres,
    genresMap,
    tagIndex,
    loading,
    error,
    reload: loadData,
    api,
  };

  return (
    <BooksContext.Provider value={value}>
      {children}
    </BooksContext.Provider>
  );
}

/** The catalogue where there is one, `null` outside a provider: for a component that can do without it. */
export function useBooksOptional(): BooksContextValue | null {
  return useContext(BooksContext);
}

export function useBooks(): BooksContextValue {
  const context = useContext(BooksContext);
  if (!context) {
    throw new Error('useBooks must be used within a BooksProvider');
  }
  return context;
}

/**
 * The full row of a book from the catalogue: the light row at once, the
 * fetched row when it arrives (once per book per session). A desktop
 * offline row is already full and is returned as is.
 */
export function useFullBook(book: BookMetadata | null | undefined): BookMetadata | null {
  const { api } = useBooks();
  const [full, setFull] = useState<BookMetadata | null>(null);
  const light = !!book && isLightRow(book);
  useEffect(() => {
    if (!book || !light) {
      setFull(null);
      return;
    }
    let cancelled = false;
    fetchFullBook(api, book)
      .then((row) => {
        // The fetched row has the source's author id: keep the catalogue's key.
        if (!cancelled && row) setFull(keyedAs(book, row));
      })
      .catch((err) => console.warn('book detail failed:', err));
    return () => {
      cancelled = true;
    };
  }, [api, book, light]);
  if (!book) return null;
  return full && full.id === book.id ? full : book;
}
