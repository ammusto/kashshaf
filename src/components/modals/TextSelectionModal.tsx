import { fullTextOnHover } from '../../utils/fullTextOnHover';
import { CornerClose } from '../ui/buttons';
import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import type { BookMetadata } from '../../types';
import type { Collection } from '../../types/collections';
import { useBooks } from '../../contexts/BooksContext';
import { bookMatchesQuery, normalizeForCatalogSearch } from '../../utils/catalog';
import { compareYears, formatYear, parseYearInput, yearInRange } from '../../utils/years';
import { countTags, emptyTagFilter, matchesTags, tagFilterSize, type TagFilter } from '../../utils/tags';
import { ClearableSearchInput } from '../shared/ClearableSearchInput';
import { MetadataBrowser } from './MetadataBrowser';
import { TagPanel, TagPanelButton } from '../shared/TagPanel';
import { scaledRowHeight, useFontScale } from '../../utils/fontSizes';

export type TextSelectionMode = 'select' | 'create-collection' | 'edit-collection';

interface TextSelectionModalProps {
  onClose: () => void;
  selectedBookIds: Set<number>;
  onSelectionChange: (selectedIds: Set<number>) => void;
  // New props for collection modes
  mode?: TextSelectionMode;
  editingCollection?: Collection;
  collections?: Collection[];
  onSaveCollection?: () => void;
  onUpdateCollection?: (id: number, bookIds: number[]) => Promise<void>;
}

const ROW_HEIGHT = 48;

type SortKey = 'title' | 'author' | 'death' | 'genre';
type SortDir = 'asc' | 'desc';

// Same comparator semantics as MetadataBrowser: Arabic-aware string compare,
// numeric for death, NULLs always last regardless of direction.
function compareBooks(
  a: BookMetadata,
  b: BookMetadata,
  sortKey: SortKey,
  sortDir: SortDir,
  authorsMap: Map<number, string>,
  genresMap: Map<number, string>
): number {
  let cmp = 0;
  if (sortKey === 'title') {
    cmp = (a.title || '').localeCompare(b.title || '', 'ar');
  } else if (sortKey === 'author') {
    const aName = a.author_id !== undefined ? authorsMap.get(a.author_id) ?? '' : '';
    const bName = b.author_id !== undefined ? authorsMap.get(b.author_id) ?? '' : '';
    cmp = aName.localeCompare(bName, 'ar');
  } else if (sortKey === 'death') {
    // By death date, then the author's name, then the title, as in the text browser.
    const aName = a.author_id !== undefined ? authorsMap.get(a.author_id) ?? '' : '';
    const bName = b.author_id !== undefined ? authorsMap.get(b.author_id) ?? '' : '';
    return (
      compareYears(a.death_ah, b.death_ah, sortDir) ||
      aName.localeCompare(bName, 'ar') ||
      (a.title || '').localeCompare(b.title || '', 'ar')
    );
  } else if (sortKey === 'genre') {
    const aGenre = a.genre_id !== undefined ? genresMap.get(a.genre_id) ?? '' : '';
    const bGenre = b.genre_id !== undefined ? genresMap.get(b.genre_id) ?? '' : '';
    cmp = aGenre.localeCompare(bGenre, 'ar');
  }
  return sortDir === 'asc' ? cmp : -cmp;
}

export function TextSelectionModal({
  onClose,
  selectedBookIds,
  onSelectionChange,
  mode = 'select',
  editingCollection,
  collections = [],
  onSaveCollection,
  onUpdateCollection,
}: TextSelectionModalProps) {
  const { t } = useTranslation('catalog');
  // Get cached books from context - no loading needed!
  const { books: allBooks, genres, authorsMap, authorEntries, genresMap, tagIndex, loading } = useBooks();

  const [activeTab, setActiveTab] = useState<'all' | 'selected'>('all');
  // The Selected Texts tab is hidden while nothing is selected, so clearing
  // the selection from inside it returns to All Texts.
  useEffect(() => {
    if (selectedBookIds.size === 0) setActiveTab('all');
  }, [selectedBookIds.size]);

  // Filters for All Texts (all client-side)
  const [deathAhMin, setDeathAhMin] = useState<string>('');
  const [deathAhMax, setDeathAhMax] = useState<string>('');
  const [selectedGenreIds, setSelectedGenreIds] = useState<Set<number>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  // Tags take the genre dropdown's place where the corpus has them.
  const [tagFilter, setTagFilter] = useState<TagFilter>(emptyTagFilter);
  // Closed every time the window opens.
  const [tagsOpen, setTagsOpen] = useState(false);
  const toggleTagsOpen = useCallback(() => {
    setTagsOpen((open) => !open);
  }, []);

  // Genre dropdown open state
  const [genreDropdownOpen, setGenreDropdownOpen] = useState(false);
  const genreDropdownRef = useRef<HTMLDivElement>(null);

  // Collection filter dropdown state
  const [collectionDropdownOpen, setCollectionDropdownOpen] = useState(false);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<Set<number>>(new Set());
  const collectionDropdownRef = useRef<HTMLDivElement>(null);

  // Track if changes were made in edit mode
  const [initialBookIds] = useState(() =>
    editingCollection ? new Set(editingCollection.book_ids) : new Set<number>()
  );
  const hasChanges = useMemo(() => {
    if (mode !== 'edit-collection' || !editingCollection) return false;
    if (selectedBookIds.size !== initialBookIds.size) return true;
    for (const id of selectedBookIds) {
      if (!initialBookIds.has(id)) return true;
    }
    return false;
  }, [mode, editingCollection, selectedBookIds, initialBookIds]);

  const [updating, setUpdating] = useState(false);

  // The selection as it was when the modal opened. Picking a text applies
  // at once (the count in the sidebar follows), so Confirm has nothing left
  // to do but close; Cancel, the × and Escape put the opening selection
  // back and close.
  const [snapshot] = useState(() => new Set(selectedBookIds));
  const cancel = useCallback(() => {
    onSelectionChange(new Set(snapshot));
    onClose();
  }, [snapshot, onSelectionChange, onClose]);
  useEscape(cancel);

  // Enter confirms, as the Confirm button does. Not from a button, which Enter
  // presses, nor while another dialog is open over this one.
  const rootRef = useRef<HTMLDivElement>(null);
  // A book's page or an author's, opened from a row: over the dialog, which keeps its selection.
  const [page, setPage] = useState<{ book?: BookMetadata; authorId?: number } | null>(null);
  useEffect(() => {
    if (mode !== 'select' || page) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (target && target !== document.body && !rootRef.current?.contains(target)) return;
      if (target?.closest('button, a, textarea, select')) return;
      e.preventDefault();
      onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  // Selected Texts tab search
  const [selectedSearch, setSelectedSearch] = useState('');

  // Sort state — shared between both tabs (All Texts and Selected Texts).
  // Default mirrors the corpus's natural order: death asc, NULLs last.
  const [sortKey, setSortKey] = useState<SortKey>('death');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const handleSortClick = useCallback((key: SortKey) => {
    setSortKey((prev) => {
      if (prev === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setSortDir('asc');
      return key;
    });
  }, []);

  // Refs for virtualization
  const allTextsParentRef = useRef<HTMLDivElement>(null);
  const selectedTextsParentRef = useRef<HTMLDivElement>(null);

  // Close dropdowns when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (genreDropdownRef.current && !genreDropdownRef.current.contains(event.target as Node)) {
        setGenreDropdownOpen(false);
      }
      if (collectionDropdownRef.current && !collectionDropdownRef.current.contains(event.target as Node)) {
        setCollectionDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Toggle genre in multi-select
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

  // Toggle collection in multi-select
  const toggleCollection = useCallback((collectionId: number) => {
    setSelectedCollectionIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(collectionId)) {
        newSet.delete(collectionId);
      } else {
        newSet.add(collectionId);
      }
      return newSet;
    });
  }, []);

  // Clear all filters
  const clearFilters = useCallback(() => {
    setDeathAhMin('');
    setDeathAhMax('');
    setSelectedGenreIds(new Set());
    setTagFilter((f) => ({ ...emptyTagFilter(), allOf: f.allOf }));
    setSelectedCollectionIds(new Set());
    setSearchQuery('');
  }, []);

  // Check if any filters are active
  const hasActiveFilters = deathAhMin || deathAhMax || selectedGenreIds.size > 0 || tagFilterSize(tagFilter) > 0 || selectedCollectionIds.size > 0 || searchQuery;

  // Get book IDs from selected collections (union/OR logic)
  const collectionBookIds = useMemo(() => {
    if (selectedCollectionIds.size === 0) return null;
    const ids = new Set<number>();
    for (const collection of collections) {
      if (selectedCollectionIds.has(collection.id)) {
        collection.book_ids.forEach(id => ids.add(id));
      }
    }
    return ids;
  }, [collections, selectedCollectionIds]);

  // Filter books - ALL client-side, instant! First by everything but tags:
  // the tag counts are taken over what these leave.
  const baseFilteredBooks = useMemo(() => {
    let result = allBooks;

    // Date range filter
    // Years are signed: a negative bound is before the Hijra. A book with no year passes no bound.
    const min = parseYearInput(deathAhMin);
    const max = parseYearInput(deathAhMax);
    if (min !== undefined || max !== undefined) {
      result = result.filter(book => yearInRange(book.death_ah, min, max));
    }

    // Genre filter (a corpus without tags)
    if (!tagIndex.present && selectedGenreIds.size > 0) {
      result = result.filter(book => book.genre_id !== undefined && selectedGenreIds.has(book.genre_id));
    }

    // Collection filter (OR logic between collections, AND with other filters)
    if (collectionBookIds) {
      result = result.filter(book => collectionBookIds.has(book.id));
    }

    // Search query (title/author)
    if (searchQuery.trim()) {
      // An author is found by any of their names, the romanized ones without their diacritics.
      const normalized = normalizeForCatalogSearch(searchQuery.trim());
      result = result.filter(book => bookMatchesQuery(book, normalized, authorEntries));
    }

    return result;
  }, [allBooks, deathAhMin, deathAhMax, selectedGenreIds, collectionBookIds, searchQuery, authorEntries, tagIndex.present]);

  const filteredBooks = useMemo(() => {
    if (!tagIndex.present || tagFilterSize(tagFilter) === 0) return baseFilteredBooks;
    return baseFilteredBooks.filter((book) => matchesTags(tagIndex, book.id, tagFilter));
  }, [baseFilteredBooks, tagIndex, tagFilter]);

  const tagCounts = useMemo(
    () => (tagIndex.present && tagsOpen ? countTags(tagIndex, baseFilteredBooks, tagFilter) : new Map<number, number>()),
    [tagIndex, tagsOpen, baseFilteredBooks, tagFilter]
  );

  // How much text the selection holds, beside how many texts.

  // Toggle book selection
  const toggleBook = useCallback((bookId: number) => {
    const newSelection = new Set(selectedBookIds);
    if (newSelection.has(bookId)) {
      newSelection.delete(bookId);
    } else {
      newSelection.add(bookId);
    }
    onSelectionChange(newSelection);
  }, [selectedBookIds, onSelectionChange]);

  // Select all showing books
  const selectAllShowing = useCallback(() => {
    const newSelection = new Set(selectedBookIds);
    filteredBooks.forEach(book => newSelection.add(book.id));
    onSelectionChange(newSelection);
  }, [filteredBooks, selectedBookIds, onSelectionChange]);

  // Clear all selected
  const clearAllSelected = useCallback(() => {
    onSelectionChange(new Set());
  }, [onSelectionChange]);

  // Handle update collection in edit mode
  const handleUpdateCollection = useCallback(async () => {
    if (!editingCollection || !onUpdateCollection) return;
    try {
      setUpdating(true);
      await onUpdateCollection(editingCollection.id, Array.from(selectedBookIds));
      onClose();
    } catch (err) {
      console.error('Failed to update collection:', err);
    } finally {
      setUpdating(false);
    }
  }, [editingCollection, onUpdateCollection, selectedBookIds, onClose]);

  // Get header title based on mode
  const headerTitle = useMemo(() => {
    switch (mode) {
      case 'create-collection':
        return t('textSelection.header.createCollection');
      case 'edit-collection':
        return editingCollection
          ? t('textSelection.header.editNamed', { name: editingCollection.name })
          : t('textSelection.header.editCollection');
      default:
        return t('textSelection.header.select');
    }
  }, [mode, editingCollection, t]);

  // Filter selected books by search term
  const selectedBooks = useMemo(() => {
    return allBooks.filter(book => selectedBookIds.has(book.id));
  }, [allBooks, selectedBookIds]);

  const filteredSelectedBooks = useMemo(() => {
    if (!selectedSearch.trim()) return selectedBooks;
    const normalized = normalizeForCatalogSearch(selectedSearch.trim());
    return selectedBooks.filter(book => bookMatchesQuery(book, normalized, authorEntries));
  }, [selectedBooks, selectedSearch, authorEntries]);

  // Sort the filtered lists for both tabs.
  const sortedFilteredBooks = useMemo(() => {
    const out = [...filteredBooks];
    out.sort((a, b) => compareBooks(a, b, sortKey, sortDir, authorsMap, genresMap));
    return out;
  }, [filteredBooks, sortKey, sortDir, authorsMap, genresMap]);

  const sortedFilteredSelectedBooks = useMemo(() => {
    const out = [...filteredSelectedBooks];
    out.sort((a, b) => compareBooks(a, b, sortKey, sortDir, authorsMap, genresMap));
    return out;
  }, [filteredSelectedBooks, sortKey, sortDir, authorsMap, genresMap]);

  // A row is as tall as the text browser's text size asks (Settings > Display).
  const rowHeight = scaledRowHeight(ROW_HEIGHT, useFontScale('browser'));

  // Virtualizers
  const allTextsVirtualizer = useVirtualizer({
    count: sortedFilteredBooks.length,
    getScrollElement: () => allTextsParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 10,
  });

  const selectedTextsVirtualizer = useVirtualizer({
    count: sortedFilteredSelectedBooks.length,
    getScrollElement: () => selectedTextsParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 10,
  });

  return (
    <>
    <div
      ref={rootRef}
      data-font-area="browser"
      className="fixed inset-0 bg-app-bg z-50 flex"
      onClick={cancel}
      data-testid="text-selection-backdrop"
    >
      <div
        className="bg-white w-full h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-8 py-5 border-b border-app-border-light flex items-center gap-5">
          <h2 className="text-xl font-semibold text-app-text-primary">{headerTitle}</h2>

          {/* Tabs, in the header row */}
          <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('all')}
            className={`h-9 px-5 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'all'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('textSelection.tabs.all', { formatted: filteredBooks.length.toLocaleString() })}
          </button>
          {/* Only once something is selected: an empty tab has nothing to show. */}
          {selectedBookIds.size > 0 && (
          <button
            onClick={() => setActiveTab('selected')}
            className={`h-9 px-5 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'selected'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('textSelection.tabs.selected', { n: selectedBookIds.size })}
          </button>
          )}
          </div>

          <div className="flex-1" />

          {/* Save Collection button - only visible when texts selected and in select/create mode */}
          {selectedBookIds.size > 0 && (mode === 'select' || mode === 'create-collection') && onSaveCollection && (
            <>
              <button
                onClick={onSaveCollection}
                className="h-9 px-4 rounded-md text-sm font-medium bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                </svg>
                {t('textSelection.saveCollection')}
              </button>
            </>
          )}

          <CornerClose onClick={cancel} />
        </div>

        {/* Tab Content */}
        {activeTab === 'all' ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Filters - All in one row */}
            <div className="px-8 py-3 border-b border-app-border-light flex items-center gap-3">
              {/* Date Range */}
              <div className="flex items-center gap-1.5">
                <label className="text-xs text-app-text-secondary font-medium whitespace-nowrap">
                  {t('common.filters.death')}
                </label>
                <input
                  type="number"
                  placeholder={t('common.filters.from')}
                  value={deathAhMin}
                  onChange={(e) => setDeathAhMin(e.target.value)}
                  className="w-20 h-8 px-2 text-xs rounded border border-app-border-medium
                           focus:outline-none focus:border-app-accent"
                />
                <span className="text-app-text-tertiary text-xs">-</span>
                <input
                  type="number"
                  placeholder={t('common.filters.to')}
                  value={deathAhMax}
                  onChange={(e) => setDeathAhMax(e.target.value)}
                  className="w-20 h-8 px-2 text-xs rounded border border-app-border-medium
                           focus:outline-none focus:border-app-accent"
                />
              </div>

              {tagIndex.present && <TagPanelButton filter={tagFilter} open={tagsOpen} onToggle={toggleTagsOpen} />}

              {/* Genre Multi-Select Dropdown: a corpus without tags */}
              {!tagIndex.present && (
              <div className="flex items-center gap-1.5 relative" ref={genreDropdownRef}>
                <label className="text-xs text-app-text-secondary font-medium whitespace-nowrap">
                  {t('common.filters.genre')}
                </label>
                <button
                  onClick={() => setGenreDropdownOpen(!genreDropdownOpen)}
                  className="h-8 px-2 text-xs rounded border border-app-border-medium
                           bg-white cursor-pointer flex items-center gap-1 min-w-[100px]"
                >
                  <span className="truncate">
                    {selectedGenreIds.size === 0
                      ? t('textSelection.filters.all')
                      : selectedGenreIds.size === 1
                        ? genresMap.get(Array.from(selectedGenreIds)[0]) ?? t('common.unknown')
                        : t('common.filters.selectedCount', { n: selectedGenreIds.size })}
                  </span>
                  <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
                {genreDropdownOpen && (
                  <div className="absolute top-full start-0 mt-1 bg-white border border-app-border-medium rounded shadow-lg z-20 min-w-[180px] max-h-[300px] overflow-auto">
                    {genres.map(([genreId, genreName]) => (
                      <label
                        key={genreId}
                        className="flex items-center gap-2 px-3 py-2 hover:bg-app-surface-variant cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedGenreIds.has(genreId)}
                          onChange={() => toggleGenre(genreId)}
                          className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer"
                        />
                        <span className="text-xs text-app-text-primary capitalize flex-1">{genreName}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              )}

              {/* Collection Multi-Select Dropdown */}
              {collections.length > 0 && (
                <div className="flex items-center gap-1.5 relative" ref={collectionDropdownRef}>
                  <label className="text-xs text-app-text-secondary font-medium whitespace-nowrap">
                    {t('textSelection.filters.collection')}
                  </label>
                  <button
                    onClick={() => setCollectionDropdownOpen(!collectionDropdownOpen)}
                    className="h-8 px-2 text-xs rounded border border-app-border-medium
                             bg-white cursor-pointer flex items-center gap-1 min-w-[100px]"
                  >
                    <span className="truncate">
                      {selectedCollectionIds.size === 0
                        ? t('textSelection.filters.all')
                        : selectedCollectionIds.size === 1
                          ? collections.find(c => c.id === Array.from(selectedCollectionIds)[0])?.name ?? t('common.unknown')
                          : t('common.filters.selectedCount', { n: selectedCollectionIds.size })}
                    </span>
                    <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  {collectionDropdownOpen && (
                    <div className="absolute top-full start-0 mt-1 bg-white border border-app-border-medium rounded shadow-lg z-20 min-w-[200px] max-h-[300px] overflow-auto">
                      {collections.map((collection) => (
                        <label
                          key={collection.id}
                          className="flex items-center gap-2 px-3 py-2 hover:bg-app-surface-variant cursor-pointer"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={selectedCollectionIds.has(collection.id)}
                            onChange={() => toggleCollection(collection.id)}
                            className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer"
                          />
                          <span className="text-xs text-app-text-primary flex-1 truncate">
                            {collection.name} ({collection.book_ids.length})
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Search (Title/Author) */}
              <div className="flex-1 flex items-center gap-1.5">
                <label className="text-xs text-app-text-secondary font-medium whitespace-nowrap">
                  {t('common.filters.search')}
                </label>
                <ClearableSearchInput
                  placeholder={t('common.filters.titleOrAuthor')}
                  value={searchQuery}
                  onChange={setSearchQuery}
                  clearLabel={t('common.filters.clearSearch')}
                />
              </div>

              {/* Clear Filters: with tags it stands under them, beside what is chosen. */}
              {!tagIndex.present && hasActiveFilters && (
                <button
                  onClick={clearFilters}
                  className="h-8 px-3 text-xs font-medium rounded-md bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                >
                  {t('common.filters.clear')}
                </button>
              )}
            </div>

            <TagPanel
              index={tagIndex}
              filter={tagFilter}
              onChange={setTagFilter}
              counts={tagCounts}
              open={tagsOpen}
              onClearFilters={clearFilters}
              otherFiltersActive={!!hasActiveFilters}
            />

            {/* Action buttons. When selecting, these are at the foot of the dialog instead. */}
            {mode !== 'select' && (
              <div className="px-8 py-2 border-b border-app-border-light flex items-center justify-center gap-3 bg-white">
                <button
                  onClick={selectAllShowing}
                  className="h-8 px-3 text-xs font-medium rounded bg-app-brand text-white hover:bg-app-brand-hover shadow-sm transition-colors"
                >
                  {t('textSelection.actions.selectShowing', { n: filteredBooks.length })}
                </button>
                {selectedBookIds.size > 0 && (
                  <button
                    onClick={clearAllSelected}
                    className="h-8 px-3 text-xs font-medium rounded bg-red-50 text-red-600
                             hover:bg-red-100 transition-colors"
                  >
                    {t('textSelection.actions.clearSelected')}
                  </button>
                )}
              </div>
            )}

            {/* Virtualized Book List */}
            <div
              ref={allTextsParentRef}
              className="flex-1 overflow-auto"
            >
              {loading ? (
                <div className="flex items-center justify-center h-40">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-app-accent"></div>
                </div>
              ) : filteredBooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-app-text-tertiary">
                  {t('textSelection.empty.noFilterMatches')}
                </div>
              ) : (
                <>
                <SelectTableHeader sortKey={sortKey} sortDir={sortDir} onSort={handleSortClick} />
                <div
                  style={{
                    height: `${allTextsVirtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {allTextsVirtualizer.getVirtualItems().map((virtualRow) => {
                    const book = sortedFilteredBooks[virtualRow.index];
                    if (!book) return null;
                    const isSelected = selectedBookIds.has(book.id);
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
                        <BookRow
                          book={book}
                          isSelected={isSelected}
                          onToggle={() => toggleBook(book.id)}
                          authorsMap={authorsMap}
                          onOpenPage={setPage}
                        />
                      </div>
                    );
                  })}
                </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Search for Selected */}
            <div className="px-8 py-3 border-b border-app-border-light flex gap-3 items-center">
              <div className="flex-1 flex items-center gap-1.5">
                <label className="text-xs text-app-text-secondary font-medium whitespace-nowrap">
                  {t('common.filters.search')}
                </label>
                <ClearableSearchInput
                  placeholder={t('textSelection.filterSelectedPlaceholder')}
                  value={selectedSearch}
                  onChange={setSelectedSearch}
                  clearLabel={t('common.filters.clearSearch')}
                />
              </div>
              {selectedBookIds.size > 0 && (
                <button
                  onClick={clearAllSelected}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-red-50 text-red-600
                           hover:bg-red-100 transition-colors"
                >
                  {t('textSelection.actions.clearSelected')}
                </button>
              )}
            </div>

            {/* Virtualized Selected Books List */}
            <div
              ref={selectedTextsParentRef}
              className="flex-1 overflow-auto"
            >
              {filteredSelectedBooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-app-text-tertiary">
                  {selectedBookIds.size === 0
                    ? t('textSelection.empty.noneSelected')
                    : t('textSelection.empty.noMatches')}
                </div>
              ) : (
                <>
                <SelectTableHeader sortKey={sortKey} sortDir={sortDir} onSort={handleSortClick} />
                <div
                  style={{
                    height: `${selectedTextsVirtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {selectedTextsVirtualizer.getVirtualItems().map((virtualRow) => {
                    const book = sortedFilteredSelectedBooks[virtualRow.index];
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
                        <BookRow
                          book={book}
                          isSelected={true}
                          onToggle={() => toggleBook(book.id)}
                          authorsMap={authorsMap}
                          onOpenPage={setPage}
                        />
                      </div>
                    );
                  })}
                </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* The bar at the foot: the way out either way, in the middle.
            How many are selected is on the Selected tab at the top. */}
        {mode === 'select' && (
          <div
            className="px-8 py-4 border-t border-app-border-light flex items-center justify-between gap-4 flex-shrink-0"
            data-testid="selection-bar"
          >
            <div className="flex items-center gap-3">
              {activeTab === 'all' && (
                <button onClick={selectAllShowing} className="h-9 min-w-24 px-5 text-sm font-medium bg-app-brand text-white rounded-md hover:bg-app-brand-hover shadow-sm transition-colors">
                  {t('textSelection.actions.selectShowing', { n: filteredBooks.length })}
                </button>
              )}
              {activeTab === 'all' && selectedBookIds.size > 0 && (
                <button onClick={clearAllSelected} className="h-9 min-w-24 px-5 text-sm font-medium bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors">
                  {t('textSelection.actions.clearSelected')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button onClick={cancel} className="h-9 min-w-24 px-5 text-sm font-medium bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors">
                {t('common.cancel')}
              </button>
              <button onClick={onClose} className="h-9 min-w-24 px-5 text-sm font-medium bg-app-brand text-white rounded-md hover:bg-app-brand-hover shadow-sm transition-colors">
                {t('textSelection.footer.confirm')}
              </button>
            </div>
          </div>
        )}

        {/* Footer for collection modes */}
        {(mode === 'create-collection' || mode === 'edit-collection') && (
          <div className="px-8 py-4 border-t border-app-border-light flex items-center gap-3 flex-shrink-0">
            <span className="text-sm font-medium text-app-text-primary tabular-nums" aria-live="polite">
              {t('textSelection.footer.selected', {
                count: selectedBookIds.size,
                formatted: selectedBookIds.size.toLocaleString(),
              })}
            </span>
            <div className="flex-1" />
            <button
              onClick={cancel}
              className="h-9 min-w-24 px-5 text-sm font-medium bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors"
            >
              {t('common.cancel')}
            </button>
            {mode === 'create-collection' && onSaveCollection && (
              <button
                onClick={onSaveCollection}
                disabled={selectedBookIds.size === 0}
                className="px-4 py-2 text-sm font-medium bg-white border border-app-border-strong text-app-text-primary rounded-md hover:bg-app-surface-variant transition-colors disabled:bg-app-surface-variant disabled:border-app-border-light disabled:text-app-text-secondary disabled:cursor-not-allowed"
              >
                {t('textSelection.saveCollection')}
              </button>
            )}
            {mode === 'edit-collection' && (
              <button
                onClick={handleUpdateCollection}
                disabled={!hasChanges || updating}
                className="px-4 py-2 text-sm font-medium bg-white border border-app-border-strong text-app-text-primary rounded-md hover:bg-app-surface-variant transition-colors disabled:bg-app-surface-variant disabled:border-app-border-light disabled:text-app-text-secondary disabled:cursor-not-allowed flex items-center gap-2"
              >
                {updating && (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-app-text-primary"></div>
                )}
                {t('textSelection.footer.updateCollection')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
    {page && (
      <MetadataBrowser
        onClose={() => setPage(null)}
        entry={{ ...page, backLabel: t('textSelection.backToSelect') }}
      />
    )}
    </>
  );
}

// Sticky header row that matches BookRow's layout: a checkbox-sized spacer on
// the left, then four labeled RTL columns at the same percentages as BookRow.
// Header cells are clickable to toggle sort.
function SelectTableHeader({
  sortKey,
  sortDir,
  onSort,
}: {
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  const { t } = useTranslation('catalog');
  return (
    <div
      className="sticky top-0 z-10 bg-app-surface border-b border-app-border-light
                 h-9 px-6 flex items-center gap-3 text-sm font-semibold text-app-text-secondary
                 select-none"
    >
      {/* Spacer aligning with the checkbox column in each row */}
      <div className="w-4 flex-shrink-0" />
      <div className="flex-1 flex items-center" dir="rtl">
        <SelectHeaderCell width={50} sortKey="title" activeSort={sortKey} sortDir={sortDir} onSort={onSort}>
          {t('common.columns.title')}
        </SelectHeaderCell>
        <SelectHeaderCell width={35} sortKey="author" activeSort={sortKey} sortDir={sortDir} onSort={onSort}>
          {t('common.columns.author')}
        </SelectHeaderCell>
        <SelectHeaderCell width={15} sortKey="death" activeSort={sortKey} sortDir={sortDir} onSort={onSort}>
          {t('common.columns.death')}
        </SelectHeaderCell>
      </div>
    </div>
  );
}

function SelectHeaderCell({
  width,
  sortKey,
  activeSort,
  sortDir,
  onSort,
  children,
}: {
  width: number;
  sortKey: SortKey;
  activeSort: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
  children: React.ReactNode;
}) {
  const isActive = activeSort === sortKey;
  const arrow = !isActive ? '' : sortDir === 'asc' ? '▲' : '▼';
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      style={{ width: `${width}%` }}
      className={`px-2 flex items-center justify-center gap-1 truncate
                  cursor-pointer hover:text-app-accent transition-colors
                  ${isActive ? 'text-app-accent' : ''}`}
      dir="auto"
    >
      <span className="truncate">{children}</span>
      {arrow && <span className="text-[10px] flex-shrink-0">{arrow}</span>}
    </button>
  );
}

// Book row component — checkbox on the left, then three RTL columns
// (title | author | death) matching the metadata browser layout.
function BookRow({
  book,
  isSelected,
  onToggle,
  authorsMap,
  onOpenPage,
}: {
  book: BookMetadata;
  isSelected: boolean;
  onToggle: () => void;
  authorsMap: Map<number, string>;
  /** Opens the book's page or its author's, over the dialog. */
  onOpenPage: (page: { book?: BookMetadata; authorId?: number }) => void;
}) {
  const { t } = useTranslation('catalog');
  const authorName = book.author_id !== undefined ? authorsMap.get(book.author_id) : undefined;
  const death = formatYear(book.death_ah, book.death_uncertain, '—');

  return (
    <div
      onClick={onToggle}
      className={`h-full px-6 flex items-center gap-3 cursor-pointer border-b border-app-border-light
               transition-colors ${isSelected ? 'bg-app-surface-variant' : 'hover:bg-app-row-hover'}`}
    >
      {/* Checkbox at the start of the row: left, or right in an RTL interface */}
      <div
        className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
          isSelected
            ? 'bg-app-accent border-app-accent'
            : 'border-app-border-medium'
        }`}
      >
        {isSelected && (
          <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
          </svg>
        )}
      </div>

      {/* 4-column row, RTL: title (right) | author | death | genre (left) */}
      <div className="flex-1 min-w-0 flex items-center" dir="rtl">
        <SelectCell width={50} arabic page={{ label: t('textSelection.openBookPage'), open: () => onOpenPage({ book }) }}>
          {book.title}
        </SelectCell>
        <SelectCell
          width={35}
          arabic
          muted
          page={book.author_id !== undefined ? { label: t('textSelection.openAuthorPage'), open: () => onOpenPage({ authorId: book.author_id }) } : undefined}
        >
          {authorName || t('common.unknown')}
        </SelectCell>
        <SelectCell width={15}>{death}</SelectCell>
      </div>
    </div>
  );
}

function SelectCell({
  width,
  arabic,
  muted,
  capitalize,
  page,
  children,
}: {
  width: number;
  arabic?: boolean;
  muted?: boolean;
  capitalize?: boolean;
  /** A button after the text that opens its page (the book's, the author's). It does not select the row. */
  page?: { label: string; open: () => void };
  children: React.ReactNode;
}) {
  // The sizes and colours of the corpus browser's rows.
  const textColor = muted ? 'text-app-text-secondary' : 'text-app-text-primary';
  if (page) {
    return (
      <div style={{ width: `${width}%` }} className="px-3 flex items-center gap-1.5 min-w-0">
        <span
          onMouseEnter={fullTextOnHover}
          className={`min-w-0 truncate ${textColor} ${arabic ? 'text-2xl font-arabic leading-loose' : 'text-base'}`}
          dir="auto"
        >
          {children}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            page.open();
          }}
          title={page.label}
          aria-label={page.label}
          className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded text-app-text-tertiary border border-transparent
                     hover:bg-white hover:border-app-border-medium hover:shadow-sm hover:text-app-text-primary transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M14 5h5v5M19 5l-8 8M11 7H6a1 1 0 00-1 1v10a1 1 0 001 1h10a1 1 0 001-1v-5" />
          </svg>
        </button>
      </div>
    );
  }
  return (
    <div
      style={{ width: `${width}%` }}
      onMouseEnter={fullTextOnHover}
      className={`px-3 truncate ${textColor} ${
        arabic ? 'text-2xl font-arabic leading-loose' : 'text-base'
      } ${capitalize ? 'capitalize' : ''}`}
      dir="auto"
    >
      {children}
    </div>
  );
}
