import { fullTextOnHover } from '../../utils/fullTextOnHover';
import { CornerClose } from '../ui/buttons';
import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import type { BookMetadata } from '../../types';
import { useBooks, useFullBook } from '../../contexts/BooksContext';
import { exportBooks, exportAuthors, type ExportFormat } from '../../utils/exportData';
import { bookMatchesQuery, namesOf, normalizeForCatalogSearch, withExportFields } from '../../utils/catalog';
import { compareYears, formatDeath, formatYear, formatDeathArabic, parseYearInput, yearInRange } from '../../utils/years';
import { paginationBasisLabel, paginationNotice } from '../../utils/pagination';
import { scaledRowHeight, useFontScale } from '../../utils/fontSizes';
import { CitationBlock } from '../shared/CitationBlock';
import { ClearableSearchInput } from '../shared/ClearableSearchInput';
import { InfoTooltip } from '../ui';
import {
  comparePrimarySubject, countTags, emptyTagFilter, matchesTags, specificTags, tagFilterKey, tagFilterSize, tagLabel,
  TAG_DIMENSIONS, type TagFilter, type TagIndex,
} from '../../utils/tags';
import { TagPanel, TagPanelButton } from '../shared/TagPanel';
import { BookRelationsCard, BookTagLines, PersonTags } from '../shared/BookTags';

interface MetadataBrowserProps {
  onClose: () => void;
  /** The detail view's Open Text: read this text in the search view. */
  onOpenText?: (book: BookMetadata) => void;
  /** Given while a text is open in the main reader: reads this one beside it. */
  onOpenSideBySide?: (book: BookMetadata) => void;
  /** Makes some texts the selection the searches run over (everything built on one work). */
  onSelectBooks?: (ids: number[], title: string) => void;
  /**
   * Opened on one book's page or one author's, from somewhere else (Select
   * Texts): Back from there returns to where it was opened, under this
   * label. The browser's own session (its tab, filters, scroll) is neither
   * read nor changed.
   */
  entry?: { book?: BookMetadata; authorId?: number; backLabel: string };
}

type BrowserTab = 'texts' | 'authors';
type ViewState = 'list' | 'detail' | 'authorBooks';
type DetailSource = 'list' | 'authorBooks'; // Where we came from when viewing a book detail

/** Where a book's region tags are among its tags by dimension. */
const REGION_AT = TAG_DIMENSIONS.indexOf('region');

interface AuthorInfo {
  author: string;
  author_id?: number;
  death_ah?: number;
  /** The year is an estimate or a floruit. */
  death_uncertain?: boolean;
  /** The full Arabic name, where `author` is the short one. */
  nameFull?: string;
  /** Romanized names (corpus 5.0.0). */
  nameLatShort?: string;
  nameLatFull?: string;
  bookCount: number;
  totalPages: number;
  genres: Set<string>;
  /** With tags: the regions of the author's books, as tag ids. */
  regions: Set<number>;
}

const ROW_HEIGHT = 48;

type TextSortKey = 'title' | 'author' | 'death' | 'genre';

/**
 * What the browser looked like when it was last closed. It is unmounted on
 * close, so this lives outside it: reopening it while the app is running
 * shows the same tab, view, filters, sort and scroll position. Not saved
 * across restarts.
 */
const newSession = () => ({
  activeTab: 'texts' as BrowserTab,
  view: 'list' as ViewState,
  selectedBook: null as BookMetadata | null,
  selectedAuthor: null as AuthorInfo | null,
  detailSource: 'list' as DetailSource,
  deathAhMin: '',
  deathAhMax: '',
  selectedGenreIds: new Set<number>(),
  tagFilter: emptyTagFilter(),
  searchQuery: '',
  colWidths: { title: 40, author: 30, death: 12, genre: 18 },
  sortKey: 'death' as TextSortKey,
  sortDir: 'asc' as 'asc' | 'desc',
  authorColWidths: { name: 40, death: 12, books: 13, genres: 35 },
  authorSortKey: 'death' as AuthorSortKey,
  authorSortDir: 'asc' as 'asc' | 'desc',
  scroll: 0,
});
const session = newSession();

export function MetadataBrowser({ onClose, onOpenText, onOpenSideBySide, onSelectBooks, entry }: MetadataBrowserProps) {
  // What the browser starts from: its session, or, opened on one page from elsewhere, nothing.
  const [start] = useState(() =>
    entry ? { ...newSession(), view: (entry.book ? 'detail' : 'authorBooks') as ViewState, selectedBook: entry.book ?? null } : session
  );
  const { t } = useTranslation('catalog');
  const { books: allBooks, genres, authorsMap, authorEntries, genresMap, tagIndex, loading, api } = useBooks();
  const { i18n } = useTranslation();

  // Tab state
  const [activeTab, setActiveTab] = useState<BrowserTab>(start.activeTab);

  // View state: 'list', 'detail' (for books), or 'authorBooks' (for author's books modal)
  const [view, setView] = useState<ViewState>(start.view);
  const [selectedBook, setSelectedBook] = useState<BookMetadata | null>(start.selectedBook);
  const [selectedAuthor, setSelectedAuthor] = useState<AuthorInfo | null>(start.selectedAuthor);
  const [detailSource, setDetailSource] = useState<DetailSource>(start.detailSource); // Track where we came from

  // Filters (shared between tabs)
  const [deathAhMin, setDeathAhMin] = useState<string>(start.deathAhMin);
  const [deathAhMax, setDeathAhMax] = useState<string>(start.deathAhMax);
  const [selectedGenreIds, setSelectedGenreIds] = useState<Set<number>>(start.selectedGenreIds);
  const [searchQuery, setSearchQuery] = useState(start.searchQuery);
  // Tags take the genre dropdown's place where the corpus has them.
  const [tagFilter, setTagFilter] = useState<TagFilter>(start.tagFilter);
  // Closed every time the window opens.
  const [tagsOpen, setTagsOpen] = useState(false);
  const toggleTagsOpen = useCallback(() => {
    setTagsOpen((open) => !open);
  }, []);

  // Genre dropdown
  const [genreDropdownOpen, setGenreDropdownOpen] = useState(false);
  const genreDropdownRef = useRef<HTMLDivElement>(null);

  // Export dropdown
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const exportDropdownRef = useRef<HTMLDivElement>(null);

  // Scroll position preservation
  const scrollPositionRef = useRef<number>(start.scroll);
  const listParentRef = useRef<HTMLDivElement>(null);

  // Texts table column widths (percentages summing to 100). User can drag the
  // dividers between header cells to redistribute width between adjacent cols.
  const [colWidths, setColWidths] = useState(start.colWidths);
  const tableRef = useRef<HTMLDivElement>(null);

  // Sort state for the texts table. Default matches the existing on-load
  // ordering (death asc, NULLs last) so behavior is unchanged until a header
  // is clicked.
  type SortKey = TextSortKey;
  const [sortKey, setSortKey] = useState<SortKey>(start.sortKey);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(start.sortDir);

  const handleSortClick = useCallback((key: SortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        // Same column clicked again — toggle direction
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prevKey;
      }
      // New column — reset to ascending
      setSortDir('asc');
      return key;
    });
  }, []);

  // Authors table column widths (percentages) and resize / sort state.
  const [authorColWidths, setAuthorColWidths] = useState(start.authorColWidths);
  const authorTableRef = useRef<HTMLDivElement>(null);

  const [authorSortKey, setAuthorSortKey] = useState<AuthorSortKey>(start.authorSortKey);
  const [authorSortDir, setAuthorSortDir] = useState<'asc' | 'desc'>(start.authorSortDir);

  const startAuthorResize = useCallback(
    (
      e: React.MouseEvent,
      leftKey: keyof typeof authorColWidths,
      rightKey: keyof typeof authorColWidths
    ) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const containerWidth = authorTableRef.current?.offsetWidth ?? 1000;
      const startLeft = authorColWidths[leftKey];
      const startRight = authorColWidths[rightKey];
      const totalBudget = startLeft + startRight;
      const MIN_PCT = 5;

      const onMove = (ev: MouseEvent) => {
        const deltaPx = ev.clientX - startX;
        const deltaPct = (deltaPx / containerWidth) * 100;
        const newLeft = Math.max(MIN_PCT, Math.min(totalBudget - MIN_PCT, startLeft - deltaPct));
        const newRight = totalBudget - newLeft;
        setAuthorColWidths((prev) => ({ ...prev, [leftKey]: newLeft, [rightKey]: newRight }));
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [authorColWidths]
  );

  const handleAuthorSortClick = useCallback((key: AuthorSortKey) => {
    setAuthorSortKey((prev) => {
      if (prev === key) {
        setAuthorSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setAuthorSortDir('asc');
      return key;
    });
  }, []);

  const startResize = useCallback(
    (e: React.MouseEvent, leftKey: keyof typeof colWidths, rightKey: keyof typeof colWidths) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const containerWidth = tableRef.current?.offsetWidth ?? 1000;

      // Capture starting widths so the resize is computed against an anchor,
      // not iteratively (which would drift on rapid moves).
      const startLeft = colWidths[leftKey];
      const startRight = colWidths[rightKey];
      const totalBudget = startLeft + startRight;
      const MIN_PCT = 5;

      const onMove = (ev: MouseEvent) => {
        const deltaPx = ev.clientX - startX;
        const deltaPct = (deltaPx / containerWidth) * 100;
        // RTL convention: dragging the divider rightward grows the visually-right
        // column, which in DOM order is the leftKey. Negate the screen-space
        // delta so the LeftKey grows when dragging right.
        const newLeft = Math.max(MIN_PCT, Math.min(totalBudget - MIN_PCT, startLeft - deltaPct));
        const newRight = totalBudget - newLeft;
        setColWidths((prev) => ({ ...prev, [leftKey]: newLeft, [rightKey]: newRight }));
      };

      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [colWidths]
  );

  // Close dropdowns when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (genreDropdownRef.current && !genreDropdownRef.current.contains(event.target as Node)) {
        setGenreDropdownOpen(false);
      }
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(event.target as Node)) {
        setExportDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Restore scroll position when returning to list
  useEffect(() => {
    if (view === 'list' && listParentRef.current && scrollPositionRef.current > 0) {
      listParentRef.current.scrollTop = scrollPositionRef.current;
    }
  }, [view]);

  // Reset scroll position when switching tabs. Only on a change: the first
  // run is the browser reopening, which keeps the position it was left at.
  const lastTab = useRef(activeTab);
  useEffect(() => {
    if (lastTab.current === activeTab) return;
    lastTab.current = activeTab;
    scrollPositionRef.current = 0;
    if (!entry) session.scroll = 0;
    if (listParentRef.current) {
      listParentRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  // Reset scroll to top whenever filters or sort change. Without this, the
  // virtualizer's window can land beyond the new (smaller) array length and
  // briefly render stale rows from the previous render. Again only on a
  // change, not on reopening.
  const filterDeps = [searchQuery, deathAhMin, deathAhMax, selectedGenreIds, tagFilter, sortKey, sortDir, authorSortKey, authorSortDir];
  const lastFilters = useRef(filterDeps);
  useEffect(() => {
    if (lastFilters.current.every((v, i) => v === filterDeps[i])) return;
    lastFilters.current = filterDeps;
    scrollPositionRef.current = 0;
    if (!entry) session.scroll = 0;
    if (listParentRef.current) {
      listParentRef.current.scrollTop = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, filterDeps);

  // Keep the session copy current, so closing the browser loses nothing.
  useEffect(() => {
    if (entry) return;
    Object.assign(session, {
      activeTab, view, selectedBook, selectedAuthor, detailSource,
      deathAhMin, deathAhMax, selectedGenreIds, tagFilter, searchQuery,
      colWidths, sortKey, sortDir, authorColWidths, authorSortKey, authorSortDir,
    });
  });
  const handleListScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    scrollPositionRef.current = e.currentTarget.scrollTop;
    if (!entry) session.scroll = e.currentTarget.scrollTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleGenre = useCallback((genreId: number) => {
    setSelectedGenreIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(genreId)) {
        newSet.delete(genreId);
      } else {
        newSet.add(genreId);
      }
      return newSet;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setDeathAhMin('');
    setDeathAhMax('');
    setSelectedGenreIds(new Set());
    setTagFilter((f) => ({ ...emptyTagFilter(), allOf: f.allOf }));
    setSearchQuery('');
  }, []);

  const hasActiveFilters = deathAhMin || deathAhMax || selectedGenreIds.size > 0 || tagFilterSize(tagFilter) > 0 || searchQuery;

  // Filter books - ALL client-side. First by everything but tags: the tag
  // counts are taken over what these leave.
  const baseFilteredBooks = useMemo(() => {
    let result = allBooks;

    // Years are signed: a negative bound is before the Hijra. A book with no year passes no bound.
    const min = parseYearInput(deathAhMin);
    const max = parseYearInput(deathAhMax);
    if (min !== undefined || max !== undefined) {
      result = result.filter(book => yearInRange(book.death_ah, min, max));
    }
    if (!tagIndex.present && selectedGenreIds.size > 0) {
      result = result.filter(book => book.genre_id !== undefined && selectedGenreIds.has(book.genre_id));
    }
    if (searchQuery.trim()) {
      // An author is found by any of their names, the romanized ones without their diacritics.
      const normalized = normalizeForCatalogSearch(searchQuery.trim());
      result = result.filter(book => bookMatchesQuery(book, normalized, authorEntries));
    }

    return result;
  }, [allBooks, deathAhMin, deathAhMax, selectedGenreIds, searchQuery, authorEntries, tagIndex.present]);

  const filteredBooks = useMemo(() => {
    if (!tagIndex.present || tagFilterSize(tagFilter) === 0) return baseFilteredBooks;
    return baseFilteredBooks.filter((book) => matchesTags(tagIndex, book.id, tagFilter));
  }, [baseFilteredBooks, tagIndex, tagFilter]);

  const tagCounts = useMemo(
    () => (tagIndex.present && tagsOpen ? countTags(tagIndex, baseFilteredBooks, tagFilter) : new Map<number, number>()),
    [tagIndex, tagsOpen, baseFilteredBooks, tagFilter]
  );

  // Get unique authors from filtered books
  const filteredAuthors = useMemo(() => {
    const authorIdMap = new Map<number, AuthorInfo>();

    for (const book of filteredBooks) {
      const authorId = book.author_id ?? -1; // -1 for unknown
      const authorName = authorId >= 0 ? authorsMap.get(authorId) ?? t('common.unknown') : t('common.unknown');

      if (!authorIdMap.has(authorId)) {
        // The author's own year where the corpus has persons; their book's otherwise.
        const entry = authorId >= 0 ? authorEntries.get(authorId) : undefined;
        authorIdMap.set(authorId, {
          author: authorName,
          author_id: authorId >= 0 ? authorId : undefined,
          death_ah: entry?.death_ah ?? book.death_ah,
          death_uncertain: entry?.death_ah !== undefined ? entry.death_uncertain : book.death_uncertain,
          nameFull: entry?.nameFull,
          nameLatShort: entry?.nameLatShort,
          nameLatFull: entry?.nameLatFull,
          bookCount: 0,
          totalPages: 0,
          genres: new Set(),
          regions: new Set(),
        });
      }

      const info = authorIdMap.get(authorId)!;
      info.bookCount++;
      info.totalPages += book.page_count || 0;
      if (tagIndex.present) {
        // With tags, an author's column lists the primary subjects of their books.
        const subject = tagLabel(tagIndex.tags.get(tagIndex.primary.get(book.id) ?? NaN), i18n.resolvedLanguage);
        if (subject) info.genres.add(subject);
        for (const region of tagIndex.bookTags.get(book.id)?.[REGION_AT] ?? []) info.regions.add(region);
      } else if (book.genre_id !== undefined) {
        const genreName = genresMap.get(book.genre_id);
        if (genreName) {
          info.genres.add(genreName);
        }
      }
      // Use the death_ah from the first book if not set
      if (info.death_ah === undefined && book.death_ah !== undefined) {
        info.death_ah = book.death_ah;
      }
    }

    // Convert to array and sort by death date ascending (unknown dates at end)
    return Array.from(authorIdMap.values()).sort((a, b) => compareYears(a.death_ah, b.death_ah));
  }, [filteredBooks, authorsMap, authorEntries, genresMap, tagIndex, i18n.resolvedLanguage, t]);

  // Get books for a specific author
  const getAuthorBooks = useCallback((authorId: number | undefined) => {
    return filteredBooks.filter(book => {
      if (authorId === undefined) {
        return book.author_id === undefined;
      }
      return book.author_id === authorId;
    });
  }, [filteredBooks]);

  const handleBookClick = useCallback((book: BookMetadata, source: DetailSource = 'list') => {
    // Save scroll position before navigating
    if (listParentRef.current) {
      scrollPositionRef.current = listParentRef.current.scrollTop;
    }
    setSelectedBook(book);
    setDetailSource(source);
    setView('detail');
  }, []);

  const handleAuthorClick = useCallback((author: AuthorInfo) => {
    if (listParentRef.current) {
      scrollPositionRef.current = listParentRef.current.scrollTop;
    }
    setSelectedAuthor(author);
    setView('authorBooks');
  }, []);

  const handleBack = useCallback(() => {
    if (view === 'detail' && detailSource === 'authorBooks') {
      // Came from author's books view, go back there
      setView('authorBooks');
    } else if (entry) {
      // Opened on this page from elsewhere: back is back there.
      onClose();
    } else {
      // Default: go back to list
      setView('list');
    }
    // Keep selected items so we can potentially highlight them
  }, [view, detailSource, entry, onClose]);

  // Export metadata with format selection
  const handleExportMetadata = useCallback(async (format: ExportFormat) => {
    setExportDropdownOpen(false);
    try {
      if (activeTab === 'texts') {
        // The catalogue rows are light: the citation and source columns
        // come in one request for every book being exported.
        await exportBooks(await withExportFields(api, filteredBooks), format, authorsMap, genresMap, tagIndex);
      } else {
        await exportAuthors(filteredAuthors, format);
      }
    } catch (err) {
      console.error('Export failed:', err);
    }
  }, [activeTab, filteredBooks, filteredAuthors, authorsMap, genresMap, tagIndex, api]);

  // Sort filtered books by the active sort column. Done as a memo so the
  // virtualizer stays stable when the underlying data hasn't changed.
  const sortedFilteredBooks = useMemo(() => {
    const out = [...filteredBooks];
    out.sort((a, b) => compareBooks(a, b, sortKey, sortDir, authorsMap, genresMap, tagIndex));
    return out;
  }, [filteredBooks, sortKey, sortDir, authorsMap, genresMap, tagIndex]);

  // A row is as tall as the text browser's text size asks (Settings > Display).
  const rowHeight = scaledRowHeight(ROW_HEIGHT, useFontScale('browser'));

  // Text virtualizer
  const textVirtualizer = useVirtualizer({
    count: sortedFilteredBooks.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 15,
    enabled: activeTab === 'texts',
  });

  // Sort filtered authors by the active author-sort column.
  const sortedFilteredAuthors = useMemo(() => {
    const out = [...filteredAuthors];
    out.sort((a, b) => compareAuthors(a, b, authorSortKey, authorSortDir, tagIndex));
    return out;
  }, [filteredAuthors, authorSortKey, authorSortDir]);

  // Author virtualizer
  const authorVirtualizer = useVirtualizer({
    count: sortedFilteredAuthors.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 15,
    enabled: activeTab === 'authors',
  });

  // Escape goes back from a book or an author, and closes from the list.
  useEscape(view === 'detail' || view === 'authorBooks' ? handleBack : onClose);

  // Book detail view
  if (view === 'detail' && selectedBook) {
    return (
      <BookDetailView
        book={selectedBook}
        backLabel={entry && detailSource !== 'authorBooks' ? entry.backLabel : undefined}
        onBack={handleBack}
        onClose={onClose}
        onOpenText={onOpenText}
        onOpenSideBySide={onOpenSideBySide}
        authorsMap={authorsMap}
        genresMap={genresMap}
        onOpenBook={(base) => handleBookClick(base, detailSource)}
        onSelectBooks={onSelectBooks}
      />
    );
  }

  // Author's books modal view. Opened on an author from elsewhere, the author is found among the catalogue's.
  const shownAuthor = selectedAuthor ?? (entry?.authorId !== undefined ? filteredAuthors.find((a) => a.author_id === entry.authorId) ?? null : null);
  if (view === 'authorBooks' && shownAuthor) {
    return (
      <AuthorBooksView
        author={shownAuthor}
        books={getAuthorBooks(shownAuthor.author_id)}
        backLabel={entry ? entry.backLabel : undefined}
        onBack={handleBack}
        onClose={onClose}
        onBookClick={(book) => handleBookClick(book, 'authorBooks')}
        authorsMap={authorsMap}
        genresMap={genresMap}
        colWidths={colWidths}
        startResize={startResize}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={handleSortClick}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-app-bg z-50 flex flex-col" data-font-area="browser">
      {/* Header */}
      <div className="px-8 py-3 border-b border-app-border-light bg-white flex items-center gap-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-app-text-primary">{t('browser.title')}</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('texts')}
            className={`h-10 px-5 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'texts'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('browser.tabs.texts')}
          </button>
          <button
            onClick={() => setActiveTab('authors')}
            className={`h-10 px-5 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'authors'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('browser.tabs.authors')}
          </button>
        </div>
        <span className="text-app-text-secondary">
          {activeTab === 'texts'
            ? t('browser.textCount', { count: filteredBooks.length, formatted: filteredBooks.length.toLocaleString() })
            : t('browser.authorCount', { count: filteredAuthors.length, formatted: filteredAuthors.length.toLocaleString() })
          }
        </span>
        <div className="flex-1" />

        {/* Export Metadata Dropdown */}
        <div className="relative" ref={exportDropdownRef}>
          <button
            onClick={() => setExportDropdownOpen(!exportDropdownOpen)}
            className="h-10 px-4 text-sm font-medium rounded-md bg-white border border-app-border-strong text-app-text-primary
                     hover:bg-app-surface-variant transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            {t('browser.export.button')}
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {exportDropdownOpen && (
            <div className="absolute end-0 top-full mt-1 bg-white border border-app-border-medium rounded-lg shadow-lg z-20 min-w-[160px] overflow-hidden">
              <button
                onClick={() => handleExportMetadata('tsv')}
                className="w-full px-4 py-2.5 text-start text-sm text-app-text-primary hover:bg-app-surface-variant flex items-center gap-2"
              >
                <svg className="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                {t('browser.export.tsv')}
              </button>
              <button
                onClick={() => handleExportMetadata('xlsx')}
                className="w-full px-4 py-2.5 text-start text-sm text-app-text-primary hover:bg-app-surface-variant flex items-center gap-2"
              >
                <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
                </svg>
                {t('browser.export.excel')}
              </button>
            </div>
          )}
        </div>

        <CornerClose onClick={onClose} />
      </div>

      {/* Filters */}
      <div className="px-8 py-2 border-b border-app-border-light bg-white flex items-center gap-4">
        {/* The filters' own button, first in the bar. */}
        {tagIndex.present && <TagPanelButton large filter={tagFilter} open={tagsOpen} onToggle={toggleTagsOpen} />}

        {/* Date Range */}
        <div className="flex items-center gap-2">
          <label className="text-sm text-app-text-secondary font-medium">{t('common.filters.death')}</label>
          <input
            type="number"
            placeholder={t('common.filters.from')}
            value={deathAhMin}
            onChange={(e) => setDeathAhMin(e.target.value)}
            className="w-24 h-10 px-3 text-sm rounded-lg border border-app-border-medium
                     focus:outline-none focus:border-app-accent focus:ring-1 focus:ring-app-accent"
          />
          <span className="text-app-text-tertiary">-</span>
          <input
            type="number"
            placeholder={t('common.filters.to')}
            value={deathAhMax}
            onChange={(e) => setDeathAhMax(e.target.value)}
            className="w-24 h-10 px-3 text-sm rounded-lg border border-app-border-medium
                     focus:outline-none focus:border-app-accent focus:ring-1 focus:ring-app-accent"
          />
        </div>

        {/* Genre Multi-Select: a corpus without tags */}
        {!tagIndex.present && (
        <div className="flex items-center gap-2 relative" ref={genreDropdownRef}>
          <label className="text-sm text-app-text-secondary font-medium">{t('common.filters.genre')}</label>
          <button
            onClick={() => setGenreDropdownOpen(!genreDropdownOpen)}
            className="h-9 px-3 text-sm rounded-md border border-app-border-medium
                     bg-white cursor-pointer flex items-center gap-2 min-w-[140px]"
          >
            <span className="truncate">
              {selectedGenreIds.size === 0
                ? t('browser.filters.allGenres')
                : selectedGenreIds.size === 1
                  ? genresMap.get(Array.from(selectedGenreIds)[0]) ?? t('common.unknown')
                  : t('common.filters.selectedCount', { n: selectedGenreIds.size })}
            </span>
            <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {genreDropdownOpen && (
            <div className="absolute top-full start-0 mt-1 bg-white border border-app-border-medium rounded-lg shadow-lg z-20 min-w-[220px] max-h-[350px] overflow-auto">
              {genres.map(([genreId, genreName]) => (
                <label
                  key={genreId}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-app-surface-variant cursor-pointer"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selectedGenreIds.has(genreId)}
                    onChange={() => toggleGenre(genreId)}
                    className="w-4 h-4 rounded accent-app-accent cursor-pointer"
                  />
                  <span className="text-sm text-app-text-primary capitalize flex-1">{genreName}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        )}

        {/* Search */}
        <div className="flex-1 flex items-center gap-2">
          <label className="text-sm text-app-text-secondary font-medium">{t('common.filters.search')}</label>
          <ClearableSearchInput
            placeholder={activeTab === 'texts' ? t('common.filters.titleOrAuthor') : t('browser.filters.authorName')}
            value={searchQuery}
            onChange={setSearchQuery}
            clearLabel={t('common.filters.clearSearch')}
            inputClassName="h-10 text-xl rounded-lg focus:ring-1 focus:ring-app-accent"
          />
        </div>

        {/* Clear Filters: with tags it stands under them, beside what is chosen. */}
        {!tagIndex.present && hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="h-10 px-4 text-sm font-medium rounded-md bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
          >
            {t('common.filters.clear')}
          </button>
        )}
      </div>

      <div className="bg-white">
        <TagPanel
          index={tagIndex}
          filter={tagFilter}
          onChange={setTagFilter}
          counts={tagCounts}
          open={tagsOpen}
          onClearFilters={clearFilters}
          otherFiltersActive={!!hasActiveFilters}
        />
      </div>

      {/* List View — keying on activeTab forces a clean remount when switching
          tabs so the previous tab's virtualized rows can't linger. */}
      <div ref={listParentRef} key={`tab-${activeTab}`} onScroll={handleListScroll} className="flex-1 overflow-auto bg-white">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-app-accent"></div>
          </div>
        ) : activeTab === 'texts' ? (
          // Text Browser List
          sortedFilteredBooks.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-app-text-tertiary text-lg">
              {t('browser.empty.texts')}
            </div>
          ) : (
            <div ref={tableRef} className="relative">
              <TextsTableHeader
                colWidths={colWidths}
                startResize={startResize}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleSortClick}
              />
              <div
                // Content-aware key: when the filtered/sorted list identity
                // changes, fully remount the inner container so the previous
                // render's absolutely-positioned rows can't linger.
                key={`texts-${sortedFilteredBooks.length}-${sortKey}-${sortDir}-${searchQuery}-${[...selectedGenreIds].sort().join(',')}-${tagFilterKey(tagFilter)}-${deathAhMin}-${deathAhMax}`}
                style={{
                  height: `${textVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {textVirtualizer.getVirtualItems().map((virtualRow) => {
                  const book = sortedFilteredBooks[virtualRow.index];
                  if (!book) return null;
                  return (
                    <div
                      key={book.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      <BookListRow
                        book={book}
                        onClick={() => handleBookClick(book)}
                        authorsMap={authorsMap}
                        genresMap={genresMap}
                        colWidths={colWidths}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )
        ) : (
          // Author Browser List
          sortedFilteredAuthors.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-app-text-tertiary text-lg">
              {t('browser.empty.authors')}
            </div>
          ) : (
            <div ref={authorTableRef} className="relative">
              <AuthorTableHeader
                colWidths={authorColWidths}
                startResize={startAuthorResize}
                sortKey={authorSortKey}
                sortDir={authorSortDir}
                onSort={handleAuthorSortClick}
              />
              <div
                key={`authors-${sortedFilteredAuthors.length}-${authorSortKey}-${authorSortDir}-${searchQuery}-${[...selectedGenreIds].sort().join(',')}-${tagFilterKey(tagFilter)}-${deathAhMin}-${deathAhMax}`}
                style={{
                  height: `${authorVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {authorVirtualizer.getVirtualItems().map((virtualRow) => {
                  const author = sortedFilteredAuthors[virtualRow.index];
                  if (!author) return null;
                  return (
                    <div
                      key={author.author_id ?? `unknown-${author.author}`}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      <AuthorListRow
                        author={author}
                        onClick={() => handleAuthorClick(author)}
                        colWidths={authorColWidths}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}

interface TextsColWidths {
  title: number;
  author: number;
  death: number;
  genre: number;
}

type TextsSortKey = 'title' | 'author' | 'death' | 'genre';
type TextsSortDir = 'asc' | 'desc';

// Sticky table header with 4 columns and drag-resize handles between adjacent
// header cells. The same colWidths are passed to every BookListRow so cells
// stay aligned with the header.
function TextsTableHeader({
  colWidths,
  startResize,
  sortKey,
  sortDir,
  onSort,
}: {
  colWidths: TextsColWidths;
  startResize: (
    e: React.MouseEvent,
    leftKey: keyof TextsColWidths,
    rightKey: keyof TextsColWidths
  ) => void;
  sortKey: TextsSortKey;
  sortDir: TextsSortDir;
  onSort: (key: TextsSortKey) => void;
}) {
  // RTL: cumulative widths from the right edge map to "left:" offsets from the
  // container's left edge as (100 - cumulative)%.
  const { t } = useTranslation('catalog');
  const { tagIndex } = useBooks();
  const handleAuthorPos = 100 - colWidths.title;
  const handleDeathPos = 100 - colWidths.title - colWidths.author;
  const handleGenrePos = 100 - colWidths.title - colWidths.author - colWidths.death;

  return (
    <div className="sticky top-0 z-10 bg-app-surface border-b border-app-border-light">
      <div
        dir="rtl"
        className="flex h-10 px-8 text-sm font-semibold text-app-text-secondary select-none"
      >
        <HeaderCell
          width={colWidths.title}
          label={t('common.columns.title')}
          sortKey="title"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.author}
          label={t('common.columns.author')}
          sortKey="author"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.death}
          label={t('common.columns.death')}
          sortKey="death"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.genre}
          label={tagIndex.present ? t('common.columns.subject') : t('common.columns.genre')}
          sortKey="genre"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
      </div>
      {/* Drag handles overlay; absolute positioning relative to header bar */}
      <ResizeHandle leftPercent={handleAuthorPos} onMouseDown={(e) => startResize(e, 'title', 'author')} />
      <ResizeHandle leftPercent={handleDeathPos} onMouseDown={(e) => startResize(e, 'author', 'death')} />
      <ResizeHandle leftPercent={handleGenrePos} onMouseDown={(e) => startResize(e, 'death', 'genre')} />
    </div>
  );
}

function HeaderCell<K extends string>({
  width,
  label,
  sortKey,
  activeSort,
  sortDir,
  onSort,
}: {
  width: number;
  label: string;
  sortKey: K;
  activeSort: K;
  sortDir: TextsSortDir;
  onSort: (key: K) => void;
}) {
  const isActive = activeSort === sortKey;
  const arrow = !isActive ? '' : sortDir === 'asc' ? '▲' : '▼';
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      style={{ width: `${width}%` }}
      className={`px-3 flex items-center justify-center gap-1 truncate
                  cursor-pointer hover:text-app-accent transition-colors
                  ${isActive ? 'text-app-accent' : ''}`}
      dir="auto"
    >
      <span className="truncate">{label}</span>
      {arrow && <span className="text-[10px] flex-shrink-0">{arrow}</span>}
    </button>
  );
}

// Shared sort comparator so the texts list and the author drilldown agree.
function compareBooks(
  a: BookMetadata,
  b: BookMetadata,
  sortKey: TextsSortKey,
  sortDir: TextsSortDir,
  authorsMap: Map<number, string>,
  genresMap: Map<number, string>,
  tagIndex?: TagIndex
): number {
  let cmp = 0;
  if (sortKey === 'title') {
    cmp = (a.title || '').localeCompare(b.title || '', 'ar');
  } else if (sortKey === 'author') {
    const aName = a.author_id !== undefined ? authorsMap.get(a.author_id) ?? '' : '';
    const bName = b.author_id !== undefined ? authorsMap.get(b.author_id) ?? '' : '';
    cmp = aName.localeCompare(bName, 'ar');
  } else if (sortKey === 'death') {
    // By death date, then the author's name, then the title: one author's
    // works stand together, in alphabetical order, whichever way the dates run.
    const aName = a.author_id !== undefined ? authorsMap.get(a.author_id) ?? '' : '';
    const bName = b.author_id !== undefined ? authorsMap.get(b.author_id) ?? '' : '';
    return (
      compareYears(a.death_ah, b.death_ah, sortDir) ||
      aName.localeCompare(bName, 'ar') ||
      (a.title || '').localeCompare(b.title || '', 'ar')
    );
  } else if (sortKey === 'genre' && tagIndex?.present) {
    // The fourth column is the primary subject where the corpus has tags: in the vocabulary's order.
    return comparePrimarySubject(tagIndex, a.id, b.id, sortDir);
  } else if (sortKey === 'genre') {
    const aGenre = a.genre_id !== undefined ? genresMap.get(a.genre_id) ?? '' : '';
    const bGenre = b.genre_id !== undefined ? genresMap.get(b.genre_id) ?? '' : '';
    cmp = aGenre.localeCompare(bGenre, 'ar');
  }
  return sortDir === 'asc' ? cmp : -cmp;
}

type AuthorSortKey = 'name' | 'death' | 'books' | 'genres';

interface AuthorColWidths {
  name: number;
  death: number;
  books: number;
  genres: number;
}

// Sort comparator for the authors table. Same NULL-handling for death as
// compareBooks: unknown deaths always sink to the bottom regardless of
// direction.
/** An author's regions in the vocabulary's order. */
function regionsInOrder(author: AuthorInfo, tagIndex: TagIndex): number[] {
  return [...author.regions].sort((x, y) => (tagIndex.order.get(x) ?? 0) - (tagIndex.order.get(y) ?? 0));
}

function compareAuthors(
  a: AuthorInfo,
  b: AuthorInfo,
  sortKey: AuthorSortKey,
  sortDir: TextsSortDir,
  tagIndex: TagIndex
): number {
  let cmp = 0;
  if (sortKey === 'name') {
    cmp = a.author.localeCompare(b.author, 'ar');
  } else if (sortKey === 'death') {
    // By death date, then by name.
    return compareYears(a.death_ah, b.death_ah, sortDir) || a.author.localeCompare(b.author, 'ar');
  } else if (sortKey === 'books') {
    cmp = a.bookCount - b.bookCount;
  } else if (sortKey === 'genres' && tagIndex.present) {
    // The fourth column is the region: by the vocabulary's order, authors without one last either way.
    const at = (author: AuthorInfo) => {
      const first = regionsInOrder(author, tagIndex)[0];
      return first === undefined ? undefined : tagIndex.order.get(first) ?? 0;
    };
    const [x, y] = [at(a), at(b)];
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    cmp = x - y;
  } else if (sortKey === 'genres') {
    // Sort by the genre listing string (alphabetical of joined genres)
    const aGenres = Array.from(a.genres).sort().join(', ');
    const bGenres = Array.from(b.genres).sort().join(', ');
    cmp = aGenres.localeCompare(bGenres, 'ar');
  }
  return sortDir === 'asc' ? cmp : -cmp;
}

/**
 * Where a column ends, across a bar or a row with `px-8` padding: the
 * columns' widths are shares of what is inside the padding, so the line
 * between two of them is that share of the inside, not of the whole. A line
 * placed by the whole width stood up to half a letter into a column.
 */
function columnEdge(percent: number): string {
  return `calc(2rem + (100% - 4rem) * ${percent / 100})`;
}

function ResizeHandle({
  leftPercent,
  onMouseDown,
}: {
  leftPercent: number;
  onMouseDown: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onMouseDown={onMouseDown}
      style={{ left: columnEdge(leftPercent) }}
      className="absolute top-0 bottom-0 -translate-x-1/2 w-2 cursor-col-resize
                 group flex items-center justify-center"
    >
      {/* Visible track on hover */}
      <div className="w-px h-full bg-app-border-medium group-hover:bg-app-accent transition-colors" />
    </div>
  );
}

// Book row in list view (4 columns aligned with the table header)
function BookListRow({
  book,
  onClick,
  authorsMap,
  genresMap,
  colWidths,
}: {
  book: BookMetadata;
  onClick: () => void;
  authorsMap: Map<number, string>;
  genresMap: Map<number, string>;
  colWidths: TextsColWidths;
}) {
  const { t, i18n } = useTranslation('catalog');
  const { tagIndex } = useBooks();
  const authorName = book.author_id !== undefined ? authorsMap.get(book.author_id) : undefined;
  const genreName = book.genre_id !== undefined ? genresMap.get(book.genre_id) : undefined;
  const death = formatYear(book.death_ah, book.death_uncertain);
  // With tags: the primary subject, the book's other tags on hover.
  const primary = tagIndex.present ? tagIndex.tags.get(tagIndex.primary.get(book.id) ?? NaN) : undefined;
  const others = tagIndex.present
    ? TAG_DIMENSIONS.flatMap((dim) => specificTags(tagIndex, book.id, dim))
        .filter((tag) => tag.id !== primary?.id)
        .map((tag) => tagLabel(tag, i18n.resolvedLanguage))
    : [];

  return (
    <div
      onClick={onClick}
      className="relative h-full px-8 flex items-center cursor-pointer border-b border-app-border-light
                 hover:bg-app-row-hover transition-colors"
      dir="rtl"
    >
      {/* The lines between columns, under the header's own: placed as its drag handles are. */}
      {[
        100 - colWidths.title,
        100 - colWidths.title - colWidths.author,
        100 - colWidths.title - colWidths.author - colWidths.death,
      ].map((left, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{ left: columnEdge(left) }}
          className="absolute top-0 bottom-0 w-px -translate-x-1/2 bg-app-border-light pointer-events-none"
        />
      ))}
      <BookCell width={colWidths.title} arabic>
        {book.title}
      </BookCell>
      <BookCell width={colWidths.author} arabic muted>
        {authorName || t('common.unknown')}
      </BookCell>
      <BookCell width={colWidths.death}>{death || '—'}</BookCell>
      {tagIndex.present ? (
        <BookCell width={colWidths.genre} title={[tagLabel(primary, i18n.resolvedLanguage), others.length > 0 ? t('tags.otherTags', { tags: others.join(', ') }) : ''].filter(Boolean).join('\n') || undefined}>
          {tagLabel(primary, i18n.resolvedLanguage) || '—'}
        </BookCell>
      ) : (
        <BookCell width={colWidths.genre} capitalize>
          {genreName || '—'}
        </BookCell>
      )}
    </div>
  );
}

function BookCell({
  width,
  arabic,
  muted,
  capitalize,
  title,
  children,
}: {
  width: number;
  arabic?: boolean;
  muted?: boolean;
  capitalize?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{ width: `${width}%` }}
      title={title}
      onMouseEnter={title === undefined ? fullTextOnHover : undefined}
      className={`px-3 truncate ${arabic ? 'text-2xl font-arabic leading-loose' : 'text-base'} ${
        muted ? 'text-app-text-secondary' : 'text-app-text-primary'
      } ${capitalize ? 'capitalize' : ''}`}
      dir="auto"
    >
      {children}
    </div>
  );
}

// Sticky table header for the authors browser. Mirrors TextsTableHeader but
// with the four authors-table columns and a generic-typed HeaderCell.
function AuthorTableHeader({
  colWidths,
  startResize,
  sortKey,
  sortDir,
  onSort,
}: {
  colWidths: AuthorColWidths;
  startResize: (
    e: React.MouseEvent,
    leftKey: keyof AuthorColWidths,
    rightKey: keyof AuthorColWidths
  ) => void;
  sortKey: AuthorSortKey;
  sortDir: TextsSortDir;
  onSort: (key: AuthorSortKey) => void;
}) {
  // RTL: positions are computed as 100 - cumulative-from-right.
  const { t } = useTranslation('catalog');
  const { tagIndex } = useBooks();
  // With tags the fourth column is the author's region; without, their genres.
  const nameWidth = colWidths.name;
  const handleDeathPos = 100 - nameWidth;
  const handleBooksPos = 100 - nameWidth - colWidths.death;
  const handleGenresPos = 100 - nameWidth - colWidths.death - colWidths.books;

  return (
    <div className="sticky top-0 z-10 bg-app-surface border-b border-app-border-light">
      <div
        dir="rtl"
        className="flex h-10 px-8 text-sm font-semibold text-app-text-secondary select-none"
      >
        <HeaderCell
          width={nameWidth}
          label={t('browser.authorColumns.name')}
          sortKey="name"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.death}
          label={t('common.columns.death')}
          sortKey="death"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.books}
          label={t('browser.authorColumns.books')}
          sortKey="books"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
        <HeaderCell
          width={colWidths.genres}
          label={tagIndex.present ? t('tags.dimensions.region') : t('browser.authorColumns.genres')}
          sortKey="genres"
          activeSort={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
      </div>
      <ResizeHandle leftPercent={handleDeathPos} onMouseDown={(e) => startResize(e, 'name', 'death')} />
      <ResizeHandle leftPercent={handleBooksPos} onMouseDown={(e) => startResize(e, 'death', 'books')} />
      <ResizeHandle leftPercent={handleGenresPos} onMouseDown={(e) => startResize(e, 'books', 'genres')} />
    </div>
  );
}

// Author row in list view (4 columns aligned with the author table header)
function AuthorListRow({
  author,
  onClick,
  colWidths,
}: {
  author: AuthorInfo;
  onClick: () => void;
  colWidths: AuthorColWidths;
}) {
  const { i18n } = useTranslation('catalog');
  const { tagIndex } = useBooks();
  const death = formatYear(author.death_ah, author.death_uncertain, '—');
  const genresText = Array.from(author.genres).join(', ') || '—';
  const regionsText =
    regionsInOrder(author, tagIndex)
      .map((id) => tagLabel(tagIndex.tags.get(id), i18n.resolvedLanguage))
      .filter(Boolean)
      .join(i18n.resolvedLanguage?.startsWith('ar') ? '، ' : ', ') || '—';

  return (
    <div
      onClick={onClick}
      className="h-full px-8 flex items-center cursor-pointer border-b border-app-border-light
                 hover:bg-app-row-hover transition-colors"
      dir="rtl"
    >
      <AuthorCell width={colWidths.name} arabic>
        {author.author}
      </AuthorCell>
      <AuthorCell width={colWidths.death}>{death}</AuthorCell>
      <AuthorCell width={colWidths.books}>{author.bookCount}</AuthorCell>
      {tagIndex.present ? (
        <AuthorCell width={colWidths.genres}>{regionsText}</AuthorCell>
      ) : (
        <AuthorCell width={colWidths.genres} capitalize>
          {genresText}
        </AuthorCell>
      )}
    </div>
  );
}

function AuthorCell({
  width,
  arabic,
  capitalize,
  children,
}: {
  width: number;
  arabic?: boolean;
  capitalize?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{ width: `${width}%` }}
      onMouseEnter={fullTextOnHover}
      className={`px-3 truncate text-app-text-primary ${
        arabic ? 'text-2xl font-arabic leading-loose' : 'text-base'
      } ${capitalize ? 'capitalize' : ''}`}
      dir="auto"
    >
      {children}
    </div>
  );
}

// Author's books view (modal-like)
function AuthorBooksView({
  author,
  books,
  onBack,
  backLabel,
  onClose,
  onBookClick,
  authorsMap,
  genresMap,
  colWidths,
  startResize,
  sortKey,
  sortDir,
  onSort,
}: {
  author: AuthorInfo;
  books: BookMetadata[];
  onBack: () => void;
  /** Where Back goes, when not to the list of authors. */
  backLabel?: string;
  onClose: () => void;
  onBookClick: (book: BookMetadata) => void;
  authorsMap: Map<number, string>;
  genresMap: Map<number, string>;
  colWidths: TextsColWidths;
  startResize: (
    e: React.MouseEvent,
    leftKey: keyof TextsColWidths,
    rightKey: keyof TextsColWidths
  ) => void;
  sortKey: TextsSortKey;
  sortDir: TextsSortDir;
  onSort: (key: TextsSortKey) => void;
}) {
  const { t } = useTranslation('catalog');
  const { tagIndex } = useBooks();
  const death = formatDeath(author.death_ah, author.death_uncertain);
  const deathArabic = formatDeathArabic(author.death_ah, author.death_uncertain);
  const listParentRef = useRef<HTMLDivElement>(null);

  // Apply the same sort that's used by the main texts list, so the per-author
  // drilldown stays consistent when the user toggles a header.
  const sortedBooks = useMemo(() => {
    const out = [...books];
    out.sort((a, b) => compareBooks(a, b, sortKey, sortDir, authorsMap, genresMap, tagIndex));
    return out;
  }, [books, sortKey, sortDir, authorsMap, genresMap, tagIndex]);

  const rowHeight = scaledRowHeight(ROW_HEIGHT, useFontScale('browser'));
  const virtualizer = useVirtualizer({
    count: sortedBooks.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 15,
  });

  return (
    <div className="fixed inset-0 bg-app-bg z-50 flex flex-col" data-font-area="browser">
      {/* Header */}
      <div className="px-8 py-3 border-b border-app-border-light bg-white flex items-center gap-4 shadow-sm">
        <button
          onClick={onBack}
          className="flex items-center gap-2 px-4 py-2 text-app-text-secondary hover:text-app-accent
                   hover:bg-app-accent-light rounded-md transition-colors"
        >
          <svg className="w-5 h-5 rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          <span className="font-medium">{backLabel ?? t('browser.authorBooks.back')}</span>
        </button>
        <div className="flex-1" />
        <CornerClose onClick={onClose} />
      </div>

      {/* Author Info */}
      <div className="px-8 py-6 bg-white border-b border-app-border-light" data-testid="author-info">
        <h1 className="text-3xl font-bold text-app-text-primary font-arabic" dir="rtl">
          {author.author}
        </h1>
        {/* The full Arabic name under the shuhra, then the Latin name on a line of its own so it is never cut; each with the death date. */}
        {author.nameFull && (
          <div className="mt-1 text-xl text-app-text-secondary font-arabic" dir="rtl">
            {author.nameFull}
            {deathArabic && <span className="ms-2">({deathArabic})</span>}
          </div>
        )}
        <div className="mt-1 text-lg text-app-text-secondary">
          {author.nameLatFull || author.nameLatShort}
          {death && <span className="ms-2">({death})</span>}
          {(author.nameLatFull || author.nameLatShort || death) && <span className="mx-2">—</span>}
          <span className="text-app-accent font-medium">
            {t('browser.authorBooks.bookCount', { count: author.bookCount })}
          </span>
        </div>
        {!tagIndex.present && author.genres.size > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {Array.from(author.genres).map(genre => (
              <span
                key={genre}
                onMouseEnter={fullTextOnHover}
                className="max-w-[17rem] truncate text-sm text-app-text-tertiary bg-app-surface-variant px-3 py-1 rounded-lg capitalize"
              >
                {genre}
              </span>
            ))}
          </div>
        )}
        <PersonTags personId={author.author_id} />
      </div>

      {/* Books List */}
      <div ref={listParentRef} className="flex-1 overflow-auto bg-white">
        <div className="relative">
          <TextsTableHeader
            colWidths={colWidths}
            startResize={startResize}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={onSort}
          />
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const book = sortedBooks[virtualRow.index];
              if (!book) return null;
              return (
                <div
                  key={book.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <BookListRow
                    book={book}
                    onClick={() => onBookClick(book)}
                    authorsMap={authorsMap}
                    genresMap={genresMap}
                    colWidths={colWidths}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// Parse JSON array string into array of strings
function parseJsonArray(jsonStr?: string): string[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Book detail view
export function BookDetailView({
  book: bookProp,
  onBack,
  backLabel,
  onClose,
  onOpenText,
  onOpenSideBySide,
  authorsMap,
  genresMap,
  onOpenBook,
  onSelectBooks,
}: {
  book: BookMetadata;
  /** Opens the detail view of a work this one is built on. */
  onOpenBook?: (book: BookMetadata) => void;
  /** Makes some texts the selection: everything built on one work. */
  onSelectBooks?: (ids: number[], title: string) => void;
  /** When omitted, the back button is hidden. */
  onBack?: () => void;
  /** Custom label for the back button. Defaults to "Back to List". */
  backLabel?: string;
  /** When omitted, the close (×) button is hidden. */
  onClose?: () => void;
  /** When given, an Open Text button reads this text in the search view. */
  onOpenText?: (book: BookMetadata) => void;
  /** When given, an Open Side by Side button reads this text beside the one in the main reader. */
  onOpenSideBySide?: (book: BookMetadata) => void;
  authorsMap: Map<number, string>;
  genresMap: Map<number, string>;
}) {
  // The light row is shown at once; the full row (tags, metadata,
  // citation) fills in when it arrives.
  const { t, i18n } = useTranslation('catalog');
  const book = useFullBook(bookProp) ?? bookProp;
  const { authorEntries, tagIndex } = useBooks();
  const tags = parseJsonArray(book.tags);
  const authorName = book.author_id !== undefined ? authorsMap.get(book.author_id) : undefined;
  const genreName = book.genre_id !== undefined ? genresMap.get(book.genre_id) : undefined;
  const author = book.author_id !== undefined ? authorEntries.get(book.author_id) : undefined;
  // Corpus 5.0.0: a second author. The work this one is built on has its own card below.
  const coAuthors = namesOf(book.persons?.slice(1), authorEntries);
  const death = formatDeath(book.death_ah, book.death_uncertain);
  const deathArabic = formatDeathArabic(book.death_ah, book.death_uncertain);

  return (
    <div className="fixed inset-0 bg-app-bg z-50 flex flex-col" data-font-area="browser">
      {/* Header */}
      <div className="px-8 py-3 border-b border-app-border-light bg-white flex items-center gap-4 shadow-sm">
        {onBack && (
          <button
            onClick={onBack}
            className="flex items-center gap-2 px-4 py-2 text-app-text-secondary hover:text-app-accent
                     hover:bg-app-accent-light rounded-md transition-colors"
          >
            <svg className="w-5 h-5 rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span className="font-medium">{backLabel ?? t('detail.backToList')}</span>
          </button>
        )}
        {onOpenText && (
          <button
            type="button"
            onClick={() => onOpenText(book)}
            className="px-4 py-2 bg-white border border-app-border-strong text-app-text-primary rounded-md font-medium text-sm
                     hover:bg-app-surface-variant transition-colors shadow-sm"
          >
            {t('detail.openText')}
          </button>
        )}
        {onOpenSideBySide && (
          <button
            type="button"
            onClick={() => onOpenSideBySide(book)}
            className="px-4 py-2 bg-white border border-app-border-strong text-app-text-primary rounded-md font-medium text-sm
                     hover:bg-app-surface-variant transition-colors shadow-sm"
          >
            {t('detail.openSideBySide')}
          </button>
        )}
        <div className="flex-1" />
        {onClose && (
          <CornerClose onClick={onClose} />
        )}
      </div>

      {/* Content */}
      <div key={book.id} className="flex-1 overflow-auto">
        <div className="max-w-[1100px] mx-auto px-8 py-5 space-y-4">
          {/* Title, then as on an author's page: the Arabic name and the Latin one, a line each, both with the death date. */}
          <div data-testid="book-heading">
            <h1 className="text-3xl font-bold text-app-text-primary font-arabic" dir="rtl">
              {book.title}
            </h1>
            <div className="mt-1 text-xl text-app-text-secondary font-arabic" dir="rtl">
              {[authorName || t('detail.unknownAuthor'), ...coAuthors].join('، ')}
              {deathArabic && <span className="ms-2">({deathArabic})</span>}
            </div>
            {(author?.nameLatShort || author?.nameLatFull || death) && (
              <div className="mt-1 text-lg text-app-text-secondary">
                {author?.nameLatShort || author?.nameLatFull}
                {death && <span className="ms-2">({death})</span>}
              </div>
            )}
          </div>

          {/* The source's own tags: only for a corpus without Kashshaf's. */}
          {!tagIndex.present && <TagsRow tags={tags} />}

          {/* Basic Metadata Grid */}
          <div className="bg-white rounded-xl p-6 shadow-app-md">
            <h2 className="text-lg font-semibold text-app-text-primary mb-4">{t('detail.kashshafData')}</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
              {/* Row 1 */}
              <MetadataField
                label={t('detail.fields.kashshafId')}
                value={book.id.toString()}
                tooltip={t('detail.fields.kashshafIdTooltip')}
              />
              {tagIndex.present ? (
                <MetadataField
                  label={t('common.columns.subject')}
                  value={tagLabel(tagIndex.tags.get(tagIndex.primary.get(book.id) ?? NaN), i18n.resolvedLanguage) || '—'}
                />
              ) : (
                <MetadataField label={t('detail.fields.genre')} value={genreName || '—'} capitalize />
              )}
              <MetadataField label={t('detail.fields.tokenCount')} value={book.token_count?.toLocaleString() || '—'} />
              {/* Row 2 */}
              <MetadataField
              label={t('detail.fields.authorId')}
              value={book.author_id?.toString() || '—'}
              tooltip={t('detail.fields.authorIdTooltip')} />
              <MetadataField
                label={t('detail.fields.death')}
                value={formatYear(book.death_ah, book.death_uncertain, '—')}
                tooltip={book.death_uncertain ? t('detail.fields.deathTooltip') : undefined}
              />
              <MetadataField label={t('detail.fields.pageCount')} value={book.page_count?.toLocaleString() || '—'} />
              {/* Row 3 (Source ID spans the remaining 2 columns) */}
              <MetadataField
                label={t('detail.fields.sourceCorpus')}
                value={book.corpus || '—'}
                tooltip={t('detail.fields.sourceCorpusTooltip')}
              />
              <MetadataField
                label={t('detail.fields.sourceId')}
                value={book.original_id || '—'}
                className="md:col-span-2"
                tooltip={t('detail.fields.sourceIdTooltip')}
              />
              {paginationBasisLabel(book.pagination_basis) && (
                <MetadataField
                  label={t('detail.fields.pageNumbers')}
                  value={paginationBasisLabel(book.pagination_basis)!}
                  className="md:col-span-3"
                  tooltip={t('detail.fields.pageNumbersTooltip')}
                />
              )}
            </div>
            <BookTagLines book={book} />
          </div>

          <BookRelationsCard book={book} onOpenBook={onOpenBook} onSelectBooks={onSelectBooks} />

          {/* Structured metadata from metadata_json */}
          <MetadataJsonView jsonStr={book.metadata_json} paginated={book.paginated} />

          {/* Citation */}
          <div className="bg-white rounded-xl p-6 shadow-app-md">
            <h2 className="text-lg font-semibold text-app-text-primary mb-4">{t('detail.citation')}</h2>
            <CitationBlock book={book} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// metadata_json rendering
// ---------------------------------------------------------------------------

interface MetadataValue {
  value_raw: string;
  source_key?: string;
}

interface MetadataPerson {
  name_raw: string;
  role_raw?: string;
  source_key?: string;
}

interface ParsedMetadata {
  titles?: {
    main?: MetadataValue[];
    [key: string]: MetadataValue[] | undefined;
  };
  responsible_persons?: {
    authors?: MetadataPerson[];
    editors?: MetadataPerson[];
    translators?: MetadataPerson[];
    commentators?: MetadataPerson[];
    arrangers?: MetadataPerson[];
    reviewers?: MetadataPerson[];
    transmitters?: MetadataPerson[];
    preface_by?: MetadataPerson[];
    transcribers?: MetadataPerson[];
    digital_encoders?: MetadataPerson[];
    digital_preparers?: MetadataPerson[];
    contributors?: MetadataPerson[];
    [key: string]: MetadataPerson[] | undefined;
  };
  publication?: {
    publishers?: MetadataValue[];
    places?: MetadataValue[];
    dates?: MetadataValue[];
    edition?: MetadataValue[];
    series?: MetadataValue[];
    volumes?: MetadataValue[];
    page_range?: MetadataValue[];
    page_count_meta?: MetadataValue[];
    container_titles?: MetadataValue[];
    [key: string]: MetadataValue[] | undefined;
  };
}

function parseMetadataJson(jsonStr?: string | null): ParsedMetadata | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parsed as ParsedMetadata;
  } catch {
    return null;
  }
}

// Subsections of responsible_persons that belong under "Edition Information".
// Authors live under "Book Metadata" instead, so they're excluded here.
// Each pairs the metadata_json field with its label's translation key.
const EDITION_PERSON_FIELDS = [
  ['editors', 'detail.metadata.persons.editors'],
  ['translators', 'detail.metadata.persons.translators'],
  ['commentators', 'detail.metadata.persons.commentators'],
  ['arrangers', 'detail.metadata.persons.arrangers'],
  ['reviewers', 'detail.metadata.persons.reviewers'],
  ['transmitters', 'detail.metadata.persons.transmitters'],
  ['preface_by', 'detail.metadata.persons.prefaceBy'],
  ['transcribers', 'detail.metadata.persons.transcribers'],
  ['digital_encoders', 'detail.metadata.persons.digitalEncoders'],
  ['digital_preparers', 'detail.metadata.persons.digitalPreparers'],
  ['contributors', 'detail.metadata.persons.contributors'],
] as const;

const PUBLICATION_FIELDS = [
  ['publishers', 'detail.metadata.publication.publishers'],
  ['places', 'detail.metadata.publication.places'],
  ['dates', 'detail.metadata.publication.dates'],
  ['edition', 'detail.metadata.publication.edition'],
  ['series', 'detail.metadata.publication.series'],
  ['volumes', 'detail.metadata.publication.volumes'],
  ['page_range', 'detail.metadata.publication.pageRange'],
  ['page_count_meta', 'detail.metadata.publication.pageCount'],
  ['container_titles', 'detail.metadata.publication.containerTitles'],
] as const;

function MetadataJsonView({
  jsonStr,
  paginated,
}: {
  jsonStr?: string | null;
  paginated?: boolean;
}) {
  const meta = useMemo(() => parseMetadataJson(jsonStr), [jsonStr]);
  // Render the block whenever there's metadata OR a pagination warning to surface.
  // The block itself decides whether to bail when there's truly nothing to show.
  return <BookAndEditionMetadataBlock meta={meta} paginated={paginated} />;
}

interface MetadataRowSpec {
  label: string;
  values: string[];
}

function BookAndEditionMetadataBlock({
  meta,
  paginated,
}: {
  meta: ParsedMetadata | null;
  paginated?: boolean;
}) {
  const { t } = useTranslation('catalog');
  const rows: MetadataRowSpec[] = [];

  if (meta) {
    // Title (only `titles.main`)
    pushRow(rows, t('detail.metadata.title'), cleanValues(meta.titles?.main));

    // Author (only `responsible_persons.authors`, name_raw only)
    pushRow(rows, t('detail.metadata.author'), cleanNames(meta.responsible_persons?.authors));

    // Publication fields. Each is dropped if every value_raw is blank
    // (handles the "if Date is blank do not show it" case generically).
    // Volumes is also pruned: if the only value is "1" (a single-volume work),
    // there's nothing useful to display, so suppress the row entirely.
    if (meta.publication) {
      for (const [key, labelKey] of PUBLICATION_FIELDS) {
        let values = cleanValues(meta.publication[key]);
        if (key === 'volumes') {
          values = values.filter((v) => {
            const trimmed = v.trim();
            return trimmed !== '1' && trimmed !== '١';
          });
        }
        pushRow(rows, t(labelKey), values);
      }
    }

    // Non-author responsible persons (name_raw only, no role)
    if (meta.responsible_persons) {
      for (const [key, labelKey] of EDITION_PERSON_FIELDS) {
        pushRow(rows, t(labelKey), cleanNames(meta.responsible_persons[key]));
      }
    }
  }

  // Only flag pagination as mismatched when paginated is explicitly false.
  // Undefined/missing means "we don't know," which we don't claim about.
  const paginationWarning = paginationNotice(paginated);
  const showPaginationWarning = paginationWarning !== null;

  if (rows.length === 0 && !showPaginationWarning) return null;

  return (
    <div className="bg-white rounded-xl p-6 shadow-app-md">
      <h2 className="text-lg font-semibold text-app-text-primary mb-4">
        {t('detail.metadata.heading')}
      </h2>
      {rows.length > 0 && (
        <div className="space-y-3">
          {rows.map((row) => (
            <MetadataRow key={row.label} label={row.label} values={row.values} />
          ))}
        </div>
      )}
      {showPaginationWarning && (
        <div
          className={`text-sm font-medium text-red-600 ${
            rows.length > 0 ? 'mt-4 pt-4 border-t border-app-border-light' : ''
          }`}
        >
          {paginationWarning}
        </div>
      )}
    </div>
  );
}

function pushRow(rows: MetadataRowSpec[], label: string, values: string[]) {
  if (values.length > 0) {
    rows.push({ label, values });
  }
}

function cleanValues(items: MetadataValue[] | undefined): string[] {
  if (!items) return [];
  return items.map((it) => it.value_raw).filter((v) => typeof v === 'string' && v.trim().length > 0);
}

function cleanNames(items: MetadataPerson[] | undefined): string[] {
  if (!items) return [];
  return items.map((p) => p.name_raw).filter((v) => typeof v === 'string' && v.trim().length > 0);
}

function MetadataRow({ label, values }: { label: string; values: string[] }) {
  return (
    <div className="flex flex-col md:flex-row md:gap-4">
      <div className="text-sm text-app-text-tertiary font-medium md:w-48 md:flex-shrink-0">
        {label}
      </div>
      <div className="flex-1 space-y-1">
        {values.map((v, i) => (
          <div key={i} className="text-app-text-primary text-right" dir="rtl">
            {v}
          </div>
        ))}
      </div>
    </div>
  );
}

function MetadataField({
  label,
  value,
  capitalize = false,
  className = '',
  tooltip,
}: {
  label: string;
  value: string;
  capitalize?: boolean;
  className?: string;
  tooltip?: string;
}) {
  return (
    <div className={className}>
      <div className="text-sm text-app-text-tertiary font-medium mb-1 flex items-center gap-1.5">
        <span>{label}</span>
        {tooltip && <InfoTooltip content={tooltip} />}
      </div>
      <div className={`text-lg text-app-text-primary ${capitalize ? 'capitalize' : ''}`}>
        {value}
      </div>
    </div>
  );
}

const TAGS_PREVIEW = 3;

// Tag list with collapse/expand. The first TAGS_PREVIEW tags are always visible;
// when there are more, an ellipsis chip plus an "Expand" button reveal the rest.
function TagsRow({ tags }: { tags: string[] }) {
  const { t } = useTranslation('catalog');
  const [expanded, setExpanded] = useState(false);
  if (tags.length === 0) return null;

  const hasMore = tags.length > TAGS_PREVIEW;
  const visible = expanded || !hasMore ? tags : tags.slice(0, TAGS_PREVIEW);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {visible.map((tag, idx) => (
        <span
          key={idx}
          className="px-3 py-1 text-sm bg-app-accent-light text-app-accent rounded-full"
        >
          {tag}
        </span>
      ))}
      {hasMore && !expanded && (
        <span className="px-3 py-1 text-sm bg-app-accent-light text-app-accent rounded-full">
          …
        </span>
      )}
      {hasMore && (
        <button
          onClick={() => setExpanded((e) => !e)}
          className="px-3 py-1 text-sm font-medium text-app-accent border border-app-accent
                     rounded-full hover:bg-app-surface-variant transition-colors"
        >
          {expanded ? t('detail.tags.collapse') : t('detail.tags.expand')}
        </button>
      )}
    </div>
  );
}

