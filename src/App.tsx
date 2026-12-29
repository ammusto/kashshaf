import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchHistoryEntry, SavedSearchEntry, CorpusStatus, Announcement, PageEntry, BookMetadata, SearchResult } from './types';
import type { CombinedSearchQuery, ProximitySearchQuery } from './types/search';
import { normalizeProximityQuery } from './utils/proximityQuery';
import { buildDetails, describeUserAgent } from './utils/bugReport';
import { useUiSettings } from './utils/uiSettings';
import type { Collection } from './types/collections';
import { useSearchTabsContext } from './contexts/SearchTabsContext';
import { useOperatingMode, saveOnlineModePreference } from './contexts/OperatingModeContext';
import { completeNameForm } from './utils/namePatterns';
import { BooksProvider } from './contexts/BooksContext';
import { SelectionPruner } from './components/SelectionPruner';
import { useSearch } from './hooks/useSearch';
import { useVariantsSearch } from './hooks/useVariantsSearch';
import { PassagePanes } from './components/variants/PassagePanes';
import type { PassageSource, VariantsForm } from './types/passage';
import { newForm, restoreForm, signature } from './utils/passage';
import { useReaderNavigation } from './hooks/useReaderNavigation';
import { RateLimitIndicator } from './components/shared/RateLimitIndicator';
import { useSidebarForSearch } from './hooks/useSidebarForSearch';
import { useSearchForm } from './contexts/SearchFormContext';
import { Sidebar } from './components/Sidebar';
import { HelpPanel } from './components/panels';
import type { HelpPlace, HelpTab } from './components/panels/HelpPanel';
import { TabPanes, variantsContextOf } from './components/TabPanes';
import { SecondPane } from './components/SecondPane';
import type { ContinuousReaderHandle } from './components/reader/ContinuousReader';
import { useLinkedScroll } from './hooks/useLinkedScroll';
import { NO_SECOND, backSecond, openSecond, storedShare, type SecondState } from './utils/secondText';
import { highlightRequestOf } from './utils/highlightRequest';
import { SPLITTER_MAX_RATIO } from './components/ui';
import type { SearchContext, SearchTab } from './types/search';
import type { PageAnchor } from './hooks/usePageStack';
import { UpdateBanner, Toast } from './components/ui';
import { openTocPane } from './hooks/useTocPane';
import {
  TextSelectionModal,
  BugReportModal,
  AboutModal,
  SearchInTextModal,
  MetadataBrowser,
  SavedSearchesModal,
  SearchHistoryModal,
  AnnouncementsModal,
  CollectionsModal,
  SaveCollectionModal,
  type TextSelectionMode,
} from './components/modals';
import { Toolbar } from './components/Toolbar';
import { SearchTabs, type TabData } from './components/SearchTabs';
import { isWebTarget } from './utils/platform';
import { getEligibleAnnouncements, getPastAnnouncements } from './utils/announcements';
import { getAppSetting, setAppSetting, markMultipleAnnouncementsDismissed, setSkipAnnouncementPopups } from './utils/storage';
import { ReplaceSecondModal } from './components/modals/ReplaceSecondModal';
import { setTocBeside } from './hooks/useTocPane';

/** Set once the person ticks "Don't show again" on the replace-second-text question. */
const REPLACE_SECOND_KEY = 'ui.second.replace_no_ask';
import {
  getCollections,
  createCollection,
  updateCollectionBooks,
} from './utils/collections';

// Lazy load DownloadModal only for desktop
const DownloadModal = lazy(() => import('./components/modals/DownloadModal').then(m => ({ default: m.DownloadModal })));

function App() {
  const { t } = useTranslation('app');
  // Operating mode context
  const { mode, corpusDownloaded, loading: modeLoading, api, setMode, refreshCorpusStatus } = useOperatingMode();

  // Corpus status state (for download modal)
  const [corpusStatus, setCorpusStatus] = useState<CorpusStatus | null>(null);
  const [checkingCorpus, setCheckingCorpus] = useState(true);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);

  // Announcements state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [pastAnnouncements, setPastAnnouncements] = useState<Announcement[]>([]);
  const [showAnnouncementsModal, setShowAnnouncementsModal] = useState(false);
  const [announcementsChecked, setAnnouncementsChecked] = useState(false);

  // Open by default; with that setting on, a search folds it so the results and the reader
  // take the width. The toggle or Ctrl/Cmd+B opens it again.
  const sidebar = useSidebarForSearch();
  const sidebarOpen = sidebar.open;

  // Tab-based state from context
  const {
    tabs,
    activeTabId,
    activeTab,
    setActiveTabId,
    closeTab,
    createTab,
    updateTab,
  } = useSearchTabsContext();

  // The reader tells us where it has scrolled to; reading it from a ref keeps
  // that callback stable, so the reader is not re-wired on every tab update.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  // The search form's state — terms/names, the name forms, the patterns —
  // lives in the store (SearchFormContext), so it survives the sidebar
  // folding away for a search.
  const { appSearchMode: chosenSearchMode, setAppSearchMode, nameFormData, setNameFormData, generatedPatterns, setGeneratedPatterns, variantsForm, setVariantsForm } = useSearchForm();

  const [selectedBookIds, setSelectedBookIds] = useState<Set<number>>(new Set());

  const [splitterRatio, setSplitterRatio] = useState(() => {
    const saved = localStorage.getItem('splitterRatio');
    return saved ? parseFloat(saved) : 0.6;
  });

  const [textSelectionModalOpen, setTextSelectionModalOpen] = useState(false);
  const [textBrowserOpen, setTextBrowserOpen] = useState(false);
  const [searchHistoryModalOpen, setSearchHistoryModalOpen] = useState(false);
  const [recentVariantsOpen, setRecentVariantsOpen] = useState(false);
  const [savedSearchesModalOpen, setSavedSearchesModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  /**
   * Where Help was left: its page and how far down it. Help opens there
   * again, so a search run from it (which closes it) loses the reader's
   * place in nothing. A link into Help (the variants form's) moves it.
   */
  const helpPlace = useRef<HelpPlace>({ tab: 'overview', scrollTop: 0 });
  /** Remounts Help when something points it at a page while it is open. */
  const [helpOpenCount, setHelpOpenCount] = useState(0);
  const openHelpAt = useCallback((tab: HelpTab) => {
    helpPlace.current = { tab, scrollTop: 0 };
    setHelpOpenCount((n) => n + 1);
    setHelpOpen(true);
    sidebar.collapseForSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebar.collapseForSearch]);
  const [bugOpen, setBugOpen] = useState(false);
  const { settings: uiSettings, set: setUiSetting } = useUiSettings();
  /** Variants is experimental: without that setting there is no way to it. */
  const showVariants = uiSettings.showExperimental;
  const appSearchMode = chosenSearchMode === 'variants' && !showVariants ? 'terms' : chosenSearchMode;
  /** A search folds the sidebar, if that is the preference. */
  const foldForSearch = useCallback(() => {
    // A search is shown in the results and the reader, which Help stands in place of.
    setHelpOpen(false);
    if (uiSettings.autoCollapseSidebar) sidebar.collapseForSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiSettings.autoCollapseSidebar]);
  const [aboutOpen, setAboutOpen] = useState(false);
  /** The desktop's OS and version, fetched when the bug dialog first opens. */
  const [osInfo, setOsInfo] = useState<string | null>(null);
  const appVersion: string = import.meta.env.VITE_APP_VERSION ?? 'dev';
  const openBugReport = useCallback(() => {
    if (!isWebTarget() && osInfo === null) {
      import('./api/tauri')
        .then((m) => m.getOsInfo())
        .then(setOsInfo)
        .catch(() => setOsInfo(describeUserAgent(navigator.userAgent)));
    }
    setBugOpen(true);
  }, [osInfo]);
  const [stats, setStats] = useState<{ indexed_pages: number; total_books: number } | null>(null);

  // Collections state
  const [collectionsModalOpen, setCollectionsModalOpen] = useState(false);
  const [saveCollectionModalOpen, setSaveCollectionModalOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [textSelectionMode, setTextSelectionMode] = useState<TextSelectionMode>('select');
  const [editingCollection, setEditingCollection] = useState<Collection | undefined>(undefined);

  // Reader navigation hook
  const { handleNavigateToLabel, loadResultIntoTab } = useReaderNavigation({ api });

  // Use search hook with selected book IDs and loadResultIntoTab
  const {
    handleSearch,
    handleProximitySearch,
    handleNameSearch: handleNameSearchFromHook,
    handleLoadMore,
    handleExportResults,
    handleResultClick,
  } = useSearch({ selectedBookIds, loadResultIntoTab, api });
  const variants = useVariantsSearch(api, selectedBookIds);

  // Variants: only available for single-input lemma/root searches. Returns
  // undefined when the active search doesn't qualify, which hides the button.
  const variantsContext = useMemo(() => variantsContextOf(activeTab?.searchContext), [activeTab?.searchContext]);

  const handleLoadVariants = useCallback(async () => {
    if (!variantsContext) {
      throw new Error(t('variants.unavailable'));
    }
    const filters = selectedBookIds.size > 0 ? { book_ids: Array.from(selectedBookIds) } : {};
    return api.getVariants(variantsContext.query, variantsContext.mode, filters);
  }, [api, variantsContext, selectedBookIds]);

  const handleVariantClick = useCallback(
    (tuple: string[]) => {
      // Re-run as a single-input surface phrase search. Joining with spaces
      // turns the tuple into a phrase the way the existing search builder
      // expects (multi-word query in one input → PhraseQuery).
      const combined: CombinedSearchQuery = {
        andInputs: [
          {
            id: Date.now(),
            query: tuple.join(' '),
            mode: 'surface',
            cliticToggle: false,
          },
        ],
        orInputs: [],
      };
      setAppSearchMode('terms');
      setHelpOpen(false);
      handleSearch(combined);
    },
    [handleSearch]
  );

  // Wrap name search to update generated patterns
  const handleNameSearch = useCallback(async () => {
    const { displayPatterns } = await handleNameSearchFromHook(nameFormData);
    setGeneratedPatterns(displayPatterns);
  }, [handleNameSearchFromHook, nameFormData]);

  // Check corpus status on mount (only when mode is pending or offline)
  useEffect(() => {
    async function checkStatus() {
      // Skip for web target or online mode
      if (isWebTarget() || mode === 'online') {
        setCheckingCorpus(false);
        return;
      }

      try {
        setCheckingCorpus(true);
        // Dynamic import for desktop only
        const { checkCorpusStatus } = await import('./api/tauri');
        const status = await checkCorpusStatus();
        setCorpusStatus(status);

        // Show download modal if mode is pending (user needs to choose)
        if (mode === 'pending') {
          setShowDownloadModal(true);
        } else if (mode === 'offline') {
          // In offline mode, show modal only if data not ready or update required
          if (!status.ready || status.update_required) {
            setShowDownloadModal(true);
          } else if (status.update_available) {
            // Show banner for optional updates
            setShowUpdateBanner(true);
          }
        }
      } catch (err) {
        console.error('Failed to check corpus status:', err);
        // If check fails and mode is pending, show download modal
        if (mode === 'pending') {
          setShowDownloadModal(true);
          setCorpusStatus({
            ready: false,
            local_version: null,
            remote_version: null,
            update_available: false,
            update_required: false,
            missing_files: [],
            total_download_size: 0,
            remote_notes: null,
            error: t('startup.statusCheckFailed', { error: String(err) }),
          });
        }
      } finally {
        setCheckingCorpus(false);
      }
    }

    if (!modeLoading) {
      checkStatus();
    }
  }, [mode, modeLoading]);

  // Load stats when corpus is ready and we're in offline mode
  useEffect(() => {
    if (mode === 'offline' && !checkingCorpus && corpusStatus?.ready && !showDownloadModal && !isWebTarget()) {
      loadStats();
    }
  }, [mode, checkingCorpus, corpusStatus?.ready, showDownloadModal]);

  useEffect(() => {
    localStorage.setItem('splitterRatio', splitterRatio.toString());
  }, [splitterRatio]);

  async function loadStats() {
    // Skip for web target
    if (isWebTarget()) return;

    try {
      const { getStats } = await import('./api/tauri');
      const appStats = await getStats();
      setStats(appStats);
    } catch (err) {
      console.error('Failed to load stats:', err);
    }
  }

  // Prepare tab data for SearchTabs component
  const tabData: TabData[] = tabs.map(tab => ({
    id: tab.id,
    label: tab.label,
    fullQuery: tab.fullQuery,
  }));

  // Check and show announcements after download phase completes
  const checkAndShowAnnouncements = useCallback(async () => {
    if (announcementsChecked) return;

    try {
      // Get app version - use a default for web or if not available
      let appVersion = '1.0.0';
      if (!isWebTarget()) {
        try {
          const { getVersion } = await import('@tauri-apps/api/app');
          appVersion = await getVersion();
        } catch {
          // Fallback if version API not available
        }
      }

      const eligible = await getEligibleAnnouncements(appVersion);
      setAnnouncementsChecked(true);

      if (eligible.length > 0) {
        setAnnouncements(eligible);
        setPastAnnouncements(await getPastAnnouncements(eligible.map(a => a.id)));
        setShowAnnouncementsModal(true);
      }
    } catch (err) {
      console.error('Failed to check announcements:', err);
      setAnnouncementsChecked(true);
    }
  }, [announcementsChecked]);

  // Handle announcements modal dismiss
  const handleAnnouncementsDismiss = useCallback(async (skipFuturePopups: boolean, dismissedIds: string[]) => {
    try {
      // Save skip preference
      if (skipFuturePopups) {
        await setSkipAnnouncementPopups(true);
      }

      // Mark announcements as dismissed
      if (dismissedIds.length > 0) {
        await markMultipleAnnouncementsDismissed(dismissedIds);
      }
    } catch (err) {
      console.error('Failed to save announcement preferences:', err);
    }

    setShowAnnouncementsModal(false);
    setAnnouncements([]);
  }, []);

  // Check for announcements when download modal is not needed
  // This covers: web target, corpus already ready, or online mode already selected
  useEffect(() => {
    // Skip if still loading or checking
    if (modeLoading || checkingCorpus) return;
    // Skip if download modal is showing (announcements checked after modal closes)
    if (showDownloadModal) return;
    // Skip if already checked
    if (announcementsChecked) return;

    // For web target: always check announcements (no download modal)
    if (isWebTarget()) {
      checkAndShowAnnouncements();
      return;
    }

    // For desktop: check if we're in a ready state without download modal
    if (mode === 'online' || (mode === 'offline' && corpusStatus?.ready)) {
      checkAndShowAnnouncements();
    }
  }, [modeLoading, checkingCorpus, showDownloadModal, announcementsChecked, mode, corpusStatus?.ready, checkAndShowAnnouncements]);

  // Handle download complete - reload app state and recheck status (desktop only)
  const handleDownloadComplete = useCallback(async () => {
    // Skip for web target
    if (isWebTarget()) return;

    try {
      const { reloadAppState, checkCorpusStatus } = await import('./api/tauri');
      const success = await reloadAppState();
      if (success) {
        // Recheck status after reload
        const status = await checkCorpusStatus();
        setCorpusStatus(status);
        setShowDownloadModal(false);
        setShowUpdateBanner(false);
        // Update mode to offline
        setMode('offline');
        // Refresh corpus status in context
        await refreshCorpusStatus();
        // Reload stats with new data
        loadStats();
        // Check for announcements after download completes
        checkAndShowAnnouncements();
      }
    } catch (err) {
      console.error('Failed to reload app state:', err);
    }
  }, [setMode, refreshCorpusStatus, checkAndShowAnnouncements]);

  // Handle online use selection from download modal
  const handleOnlineUse = useCallback(async (skipPromptNextTime: boolean) => {
    // Save preference if user chose to skip prompt next time
    if (skipPromptNextTime) {
      await saveOnlineModePreference(true);
    }
    // Switch to online mode
    setMode('online');
    setShowDownloadModal(false);
    // Check for announcements after choosing online mode
    checkAndShowAnnouncements();
  }, [setMode, checkAndShowAnnouncements]);

  // Handle download corpus from toolbar (when in online mode) - desktop only
  const handleDownloadCorpus = useCallback(async () => {
    // Skip for web target
    if (isWebTarget()) return;

    // Fetch corpus status before showing modal
    try {
      const { checkCorpusStatus } = await import('./api/tauri');
      const status = await checkCorpusStatus();
      setCorpusStatus(status);
    } catch (err) {
      // If status check fails, create a minimal status object
      setCorpusStatus({
        ready: false,
        local_version: null,
        remote_version: null,
        update_available: false,
        update_required: false,
        missing_files: [],
        total_download_size: 0,
        remote_notes: null,
        error: t('startup.statusCheckFailed', { error: String(err) }),
      });
    }
    setShowDownloadModal(true);
  }, []);

  // Handle update click from banner
  const handleUpdateClick = useCallback(() => {
    setShowDownloadModal(true);
    setShowUpdateBanner(false);
  }, []);

  // Handle loading a search from history or saved searches
  const handleLoadSearch = useCallback(async (search: SearchHistoryEntry | SavedSearchEntry) => {
    try {
      // Parse query data
      const queryData = JSON.parse(search.query_data);

      // Restore book filter if present
      if (search.book_ids) {
        const bookIds = JSON.parse(search.book_ids) as number[];
        setSelectedBookIds(new Set(bookIds));
      } else {
        setSelectedBookIds(new Set());
      }

      // Execute the appropriate search based on type. Help gives way to its results.
      if (search.search_type !== 'variants') setHelpOpen(false);
      if (search.search_type === 'boolean' && queryData.type === 'boolean') {
        const combined: CombinedSearchQuery = {
          andInputs: queryData.andInputs || [],
          orInputs: queryData.orInputs || [],
        };
        setAppSearchMode('terms');
        handleSearch(combined);
      } else if (search.search_type === 'proximity' && queryData.type === 'proximity') {
        // Stored as a chain since 0.7.0, as a pair before: both read.
        const query: ProximitySearchQuery | null = normalizeProximityQuery(queryData);
        if (query) {
          setAppSearchMode('terms');
          handleProximitySearch(query);
        }
      } else if (search.search_type === 'name' && queryData.type === 'name') {
        if (queryData.forms && Array.isArray(queryData.forms)) {
          // A form saved before a field was added gets it empty.
          setNameFormData(queryData.forms.map(completeNameForm));
          setAppSearchMode('names');
          // Wait a tick for state to update, then search
          setTimeout(() => {
            handleNameSearch();
          }, 0);
        }
      } else if (search.search_type === 'variants') {
        // The form comes back as it was; only Search runs it.
        const form = restoreForm(queryData);
        if (form) {
          setVariantsForm(form);
          setAppSearchMode('variants');
          sidebar.show();
        }
      }
    } catch (err) {
      console.error('Failed to load search:', err);
    }
  }, [handleSearch, handleProximitySearch, handleNameSearch]);

  const loadCollections = useCallback(async () => {
    try {
      const loaded = await getCollections();
      setCollections(loaded);
    } catch (err) {
      console.error('Failed to load collections:', err);
    }
  }, []);

  // Load collections on mount
  useEffect(() => {
    loadCollections();
  }, [loadCollections]);

  // Handle opening save collection modal
  const handleOpenSaveCollectionModal = useCallback(() => {
    setSaveCollectionModalOpen(true);
  }, []);

  // Handle saving a new collection
  const handleSaveCollection = useCallback(async (name: string, description: string | null) => {
    await createCollection(name, Array.from(selectedBookIds), description ?? undefined);
    await loadCollections();
  }, [selectedBookIds, loadCollections]);

  // Handle opening collections modal
  const handleOpenCollectionsModal = useCallback(() => {
    setCollectionsModalOpen(true);
  }, []);

  // Handle editing a collection (opens TextSelectionModal in edit mode)
  const handleEditCollection = useCallback((collection: Collection) => {
    setEditingCollection(collection);
    setSelectedBookIds(new Set(collection.book_ids));
    setTextSelectionMode('edit-collection');
    setTextSelectionModalOpen(true);
  }, []);

  // Handle creating a new collection from CollectionsModal
  const handleCreateCollectionFromModal = useCallback(() => {
    setTextSelectionMode('create-collection');
    setSelectedBookIds(new Set());
    setTextSelectionModalOpen(true);
  }, []);

  // Handle updating collection books
  const handleUpdateCollectionBooks = useCallback(async (id: number, bookIds: number[]) => {
    await updateCollectionBooks(id, bookIds);
    await loadCollections();
  }, [loadCollections]);

  // Handle closing TextSelectionModal - reset mode
  const handleCloseTextSelectionModal = useCallback(() => {
    setTextSelectionModalOpen(false);
    setTextSelectionMode('select');
    setEditingCollection(undefined);
  }, []);

  // --- Open Text and Search in Text
  /** Counts up on each Open Text; the reader opens its contents pane on the change. */
  const [tocOpenRequest, setTocOpenRequest] = useState(0);
  /** The book a Search in Text is asking about, while its modal is up. */
  const [searchInTextBook, setSearchInTextBook] = useState<{ id: number; title: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * Read a text from the corpus browser: it opens in a tab of its own, named
   * for the text, at the book's first page in reading order, with the
   * contents pane open and the results pane at its minimum height. The
   * search tabs and the text selection are left as they are. A text that
   * already has such a tab is brought to the front, where it was left.
   */
  const handleOpenText = useCallback(async (book: BookMetadata) => {
    let first: PageEntry | undefined;
    try {
      first = (await api.listBookPages(book.id))[0];
    } catch (err) {
      console.error('Failed to list the pages of the text:', err);
    }
    if (!first) {
      setNotice(t('notices.noPagesToOpen'));
      return;
    }
    const already = tabsRef.current.find((tab) => tab.textBookId === book.id);
    if (already) {
      setActiveTabId(already.id);
    } else {
      const tabId = createTab({ label: book.title, fullQuery: book.title, tabType: 'terms', searchContext: { type: 'combined' } });
      updateTab(tabId, {
        loading: false,
        textBookId: book.id,
        currentBookId: book.id,
        currentPartIndex: first.part_index,
        currentPageId: first.page_id,
        currentPage: { bookId: book.id, meta: `${first.part_label}:${first.page_number}` },
      });
    }
    if (uiSettings.autoShowToc) {
      openTocPane();
      setTocOpenRequest((n) => n + 1);
    }
    setTextBrowserOpen(false);
    setHelpOpen(false);
  }, [api, createTab, updateTab, setActiveTabId, uiSettings.autoShowToc]);

  // ---------------------------------------------------------- the second text

  /** One text read beside the main reader. It belongs to no tab. */
  const [second, setSecond] = useState<SecondState>(NO_SECOND);
  /** The page the second pane is on, for Back and Open as main. */
  const secondPage = useRef<PageAnchor | null>(null);
  const [secondShare, setSecondShare] = useState(storedShare);
  const [scrollLinked, setScrollLinked] = useState(false);
  /** The reader's share of the height in tabs opened to read a text. */
  const [readingRatio, setReadingRatio] = useState(SPLITTER_MAX_RATIO);
  const mainLinkRef = useRef<ContinuousReaderHandle | null>(null);
  const secondLinkRef = useRef<ContinuousReaderHandle | null>(null);
  const secondShown = second.current !== null && !helpOpen;
  const { onMainScroll, onSecondScroll } = useLinkedScroll(
    scrollLinked && secondShown,
    mainLinkRef,
    secondLinkRef,
    `${activeTabId}:${second.current?.bookId}`
  );

  const handleSecondActivePage = useCallback((entry: PageEntry) => {
    secondPage.current = { part_index: entry.part_index, page_id: entry.page_id };
  }, []);

  // A second text is open and a different one is asked for: asked about
  // first, unless the person has said not to be.
  const [replaceSecond, setReplaceSecond] = useState<(() => void) | null>(null);
  const skipReplaceAsk = useRef(false);
  useEffect(() => {
    getAppSetting(REPLACE_SECOND_KEY)
      .then((v) => {
        skipReplaceAsk.current = v === 'true';
      })
      .catch(() => {});
  }, []);
  const secondNow = useRef(second);
  secondNow.current = second;
  const openingSecond = useCallback((bookId: number, open: () => void) => {
    const current = secondNow.current.current;
    if (current !== null && current.bookId !== bookId && !skipReplaceAsk.current) setReplaceSecond(() => open);
    else open();
  }, []);
  useEffect(() => {
    setTocBeside(secondShown);
  }, [secondShown]);

  /** A result's page beside the main reader, with its search's highlights; the main reader stays where it is. */
  const handleOpenSecondFromResult = useCallback((result: SearchResult, context: SearchContext) => openingSecond(result.id, () => {
    const at = secondPage.current;
    secondPage.current = null;
    setSecond((state) =>
      openSecond(
        state,
        {
          bookId: result.id,
          anchor: { part_index: result.part_index, page_id: result.page_id },
          clickedMatches: { part_index: result.part_index, page_id: result.page_id, indices: result.matched_token_indices ?? [] },
          highlight: highlightRequestOf(context),
        },
        at
      )
    );
  }), [openingSecond]);

  /** A text from Browse Texts beside the main reader, at its first page. */
  const handleOpenSecondFromBook = useCallback((book: BookMetadata) => openingSecond(book.id, async () => {
    let first: PageEntry | undefined;
    try {
      first = (await api.listBookPages(book.id))[0];
    } catch (err) {
      console.error('Failed to list the pages of the text:', err);
    }
    if (!first) {
      setNotice(t('notices.noPagesToOpen'));
      return;
    }
    const anchor = { part_index: first.part_index, page_id: first.page_id };
    const at = secondPage.current;
    secondPage.current = null;
    setSecond((state) => openSecond(state, { bookId: book.id, anchor, clickedMatches: null, highlight: null }, at));
    setTextBrowserOpen(false);
    setHelpOpen(false);
  }), [api, t, openingSecond]);

  const handleSecondBack = useCallback(() => {
    const at = secondPage.current;
    secondPage.current = null;
    setSecond((state) => backSecond(state, at));
  }, []);

  const handleSecondClose = useCallback(() => {
    secondPage.current = null;
    setSecond(NO_SECOND);
    setScrollLinked(false);
  }, []);

  /** The second text moves to a tab of its own, at the page it is on. */
  const handleSecondOpenAsMain = useCallback((title: string) => {
    const text = second.current;
    if (!text) return;
    const at = secondPage.current ?? text.anchor;
    const position = { currentBookId: text.bookId, currentPartIndex: at.part_index, currentPageId: at.page_id, clickedMatches: null };
    const already = tabsRef.current.find((tab) => tab.textBookId === text.bookId);
    if (already) {
      updateTab(already.id, position);
      setActiveTabId(already.id);
    } else {
      const tabId = createTab({ label: title, fullQuery: title, tabType: 'terms', searchContext: { type: 'combined' } });
      updateTab(tabId, { loading: false, textBookId: text.bookId, ...position });
    }
    handleSecondClose();
  }, [second, createTab, updateTab, setActiveTabId, handleSecondClose]);

  // ---------------------------------------------------------------- variants

  /** Find variants on a selection: the form is laid out, with nothing chosen and nothing run. */
  const handleFindVariants = useCallback((source: PassageSource) => {
    setVariantsForm(newForm(source));
    setAppSearchMode('variants');
    sidebar.show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setVariantsForm, setAppSearchMode]);
  /** The same from the second window. The text is where it should be when Search is pressed. */
  const highlightedInSecond = useRef<string | null>(null);
  const handleFindVariantsInSecond = useCallback((source: PassageSource) => {
    const form = newForm(source);
    highlightedInSecond.current = form.id;
    setVariantsForm(form);
    setAppSearchMode('variants');
    sidebar.show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setVariantsForm, setAppSearchMode]);

  /**
   * Search was pressed. The passage belongs in the second window, with the
   * results in the main one: a text highlighted in the main window moves
   * there, at the passage; one that is there already does not move.
   */
  const handleVariantsSearch = useCallback((form: VariantsForm) => {
    foldForSearch();
    setHelpOpen(false);
    const { bookId, words } = form.source;
    if (highlightedInSecond.current !== form.id || second.current?.bookId !== bookId) {
      const at = secondPage.current;
      secondPage.current = null;
      const text = { bookId, anchor: { part_index: words[0].part_index, page_id: words[0].page_id }, clickedMatches: null, highlight: null };
      setSecond((state) => (state.current?.bookId === bookId ? { ...state, current: text } : openSecond(state, text, at)));
      highlightedInSecond.current = form.id;
    }
    void variants.run(form);
  }, [foldForSearch, second, variants]);

  /** Passages to mark in the readers: the form's, and that of the search in front. */
  const formSource = appSearchMode === 'variants' ? variantsForm?.source : undefined;
  const tabSource = activeTab?.passage?.form.source;
  const sources = useMemo(
    () => [...new Set([formSource, tabSource])].filter((s): s is PassageSource => s !== undefined),
    [formSource, tabSource]
  );
  const formSignature = useMemo(() => (variantsForm ? signature(variantsForm, selectedBookIds) : null), [variantsForm, selectedBookIds]);
  /** The form has been edited since the tab's search: its results are out of date. */
  const isStale = (tab: SearchTab) =>
    tab.passage !== undefined && tab.passage.form.id === variantsForm?.id && signature(tab.passage.form, tab.passage.bookIds) !== formSignature;

  // The height of the tab bar, which the second pane's own bar stands beside.
  const tabsWrapRef = useRef<HTMLDivElement>(null);
  const [tabsHeight, setTabsHeight] = useState(0);
  useLayoutEffect(() => {
    const h = tabsWrapRef.current?.offsetHeight ?? 0;
    if (h !== tabsHeight) setTabsHeight(h);
  });
  // The main reader's share of the height in the tab in front.
  const activeRatio = activeTab?.textBookId != null ? readingRatio : splitterRatio;
  const readerInset = secondShown ? `${secondShare * 100}%` : undefined;

  /** Search in Text: with no selection, this text becomes it; otherwise ask. */
  const handleSearchInText = useCallback((bookId: number, title: string) => {
    if (selectedBookIds.size === 0) {
      setSelectedBookIds(new Set([bookId]));
      return;
    }
    setSearchInTextBook({ id: bookId, title });
  }, [selectedBookIds]);

  const handleAddToSelection = useCallback(() => {
    if (!searchInTextBook) return;
    const { id } = searchInTextBook;
    setSearchInTextBook(null);
    if (selectedBookIds.has(id)) {
      setNotice(t('notices.alreadyInSelection', { total: selectedBookIds.size.toLocaleString() }));
      return;
    }
    const next = new Set(selectedBookIds);
    next.add(id);
    setSelectedBookIds(next);
    setNotice(t('notices.addedToSelection', { total: next.size.toLocaleString() }));
  }, [searchInTextBook, selectedBookIds]);

  /** Search this, on a collection: with no selection its texts become it; otherwise ask, as Search in Text does. */
  // Texts offered as the selection (a collection, everything built on one
  // work): taken at once when nothing is selected, asked about otherwise.
  const [selectionOffer, setSelectionOffer] = useState<{ name: string; ids: number[]; title: string; prompt: string } | null>(null);
  const offerSelection = useCallback((offer: { name: string; ids: number[]; title: string; prompt: string }) => {
    const same = offer.ids.length === selectedBookIds.size && offer.ids.every((id) => selectedBookIds.has(id));
    if (selectedBookIds.size === 0 || same) setSelectedBookIds(new Set(offer.ids));
    else setSelectionOffer(offer);
  }, [selectedBookIds]);
  const handleSearchCollection = useCallback((collection: Collection) => {
    offerSelection({
      name: collection.name,
      ids: collection.book_ids,
      title: t('collections.searchThis', { ns: 'catalog' }),
      prompt: t('collections.searchPrompt', { ns: 'catalog' }),
    });
  }, [offerSelection, t]);
  // From a book's detail view: everything built on one work. The browser closes, as Search this does.
  const handleSelectBuiltOn = useCallback((ids: number[], title: string) => {
    setTextBrowserOpen(false);
    offerSelection({
      name: title,
      ids,
      title: t('tags.builtOnTitle', { ns: 'catalog', title }),
      prompt: t('tags.builtOnPrompt', { ns: 'catalog' }),
    });
  }, [offerSelection, t]);

  const handleClearToText = useCallback(() => {
    if (!searchInTextBook) return;
    setSelectedBookIds(new Set([searchInTextBook.id]));
    setSearchInTextBook(null);
    setNotice(t('notices.selectionCleared'));
  }, [searchInTextBook]);

  // Show loading screen while checking mode or corpus status
  if (modeLoading || (mode !== 'online' && checkingCorpus)) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-app-bg">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-app-accent mx-auto mb-4"></div>
          <p className="text-app-text-secondary">
            {modeLoading ? t('startup.loading') : t('startup.checkingCorpus')}
          </p>
        </div>
      </div>
    );
  }

  // Show download modal if needed (desktop only)
  if (showDownloadModal && corpusStatus && !isWebTarget()) {
    return (
      <Suspense fallback={<div className="h-screen w-screen flex items-center justify-center bg-app-bg">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-app-accent"></div>
      </div>}>
        <DownloadModal
          status={corpusStatus}
          onDownloadComplete={handleDownloadComplete}
          onOnlineUse={handleOnlineUse}
          showOnlineOption={mode === 'pending' && !corpusDownloaded}
          onDismiss={
            corpusStatus.update_available && !corpusStatus.update_required
              ? () => {
                  setShowDownloadModal(false);
                  setShowUpdateBanner(true);
                }
              : mode === 'online'
                ? () => setShowDownloadModal(false)
                : undefined
          }
        />
      </Suspense>
    );
  }

  // Main app content wrapped in BooksProvider
  return (
    <BooksProvider api={api}>
      <div className="h-screen w-screen flex flex-col bg-app-bg overflow-hidden">
        {/* Update Banner - desktop only */}
        {!isWebTarget() && showUpdateBanner && corpusStatus?.update_available && (
          <UpdateBanner
            remoteVersion={corpusStatus.remote_version}
            onUpdate={handleUpdateClick}
            onDismiss={() => setShowUpdateBanner(false)}
          />
        )}

        {/* Top Menu Bar */}
        <Toolbar
          onBrowseTexts={() => setTextBrowserOpen(true)}
          onSearchHistory={() => setSearchHistoryModalOpen(true)}
          onSavedSearches={() => setSavedSearchesModalOpen(true)}
          onCollections={handleOpenCollectionsModal}
          onHelp={() => {
            // Help takes the room: opening it folds the search sidebar.
            if (!helpOpen) sidebar.collapseForSearch();
            setHelpOpen(!helpOpen);
          }}
          helpActive={helpOpen}
          onAbout={() => setAboutOpen(true)}
          uiSettings={uiSettings}
          onUiSettingChange={setUiSetting}
          isOnlineMode={mode === 'online'}
          onDownloadCorpus={isWebTarget() ? undefined : handleDownloadCorpus}
          isWebTarget={isWebTarget()}
        />

        <div className="flex-1 flex overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          onToggle={sidebar.toggle}
          onSelectTexts={() => {
            setTextSelectionMode('select');
            setTextSelectionModalOpen(true);
          }}
          selectedTextsCount={selectedBookIds.size}
          onClearSelection={() => setSelectedBookIds(new Set())}
          onSearch={(q) => {
            foldForSearch();
            return handleSearch(q);
          }}
          onProximitySearch={(q) => {
            foldForSearch();
            return handleProximitySearch(q);
          }}
          onNameSearch={() => {
            foldForSearch();
            void handleNameSearch();
          }}
          loading={activeTab?.loading ?? false}
          indexedPages={stats?.indexed_pages ?? 0}
          appSearchMode={appSearchMode}
          showVariants={showVariants}
          onAppSearchModeChange={setAppSearchMode}
          nameFormData={nameFormData}
          onNameFormDataChange={setNameFormData}
          generatedPatterns={generatedPatterns}
          api={api}
          onVariantsSearch={handleVariantsSearch}
          onVariantsRecent={() => setRecentVariantsOpen(true)}
          onVariantsHelp={() => openHelpAt('variant-search')}
        />

        {/* The reader and results run to the window's side and bottom edges; Help keeps its margin. */}
        <div className={`relative flex-1 flex flex-col overflow-hidden ${helpOpen ? 'p-4' : 'pt-4'}`}>
          {helpOpen ? (
            /* Help Panel - replaces normal content when active */
            <div className="flex-1 overflow-hidden rounded-xl shadow-app-md">
              <HelpPanel
                key={helpOpenCount}
                initialTab={helpPlace.current.tab}
                initialScrollTop={helpPlace.current.scrollTop}
                onPlaceChange={(place) => { helpPlace.current = place; }}
                showExperimental={uiSettings.showExperimental}
                onClose={() => setHelpOpen(false)}
                onBugReport={openBugReport}
              />
            </div>
          ) : (
            /* Normal Search Interface */
            <>
              {/* Tab Bar: over the main reader only, beside the second text's own bar */}
              <div ref={tabsWrapRef} style={{ marginInlineEnd: readerInset }}>
                <SearchTabs
                  tabs={tabData}
                  activeTabId={activeTabId}
                  onTabClick={setActiveTabId}
                  onTabClose={closeTab}
                />
              </div>

              {/* The second text: from the menu bar down to the results, which run beneath both readers. */}
              {secondShown && second.current && (
                <SecondPane
                  api={api}
                  text={second.current}
                  hasPrevious={second.previous !== null}
                  linked={scrollLinked}
                  onToggleLink={() => setScrollLinked((v) => !v)}
                  onBack={handleSecondBack}
                  onOpenAsMain={handleSecondOpenAsMain}
                  onClose={handleSecondClose}
                  onActivePage={handleSecondActivePage}
                  share={secondShare}
                  onShare={setSecondShare}
                  // Below the top padding and the tabs, the reader takes
                  // `activeRatio` of what the 6px splitter leaves.
                  bottom={`calc((100% - ${16 + tabsHeight + 6}px) * ${1 - activeRatio} + 6px)`}
                  barHeight={Math.max(16 + tabsHeight, 36)}
                  remote={mode === 'online' || isWebTarget()}
                  linkRef={secondLinkRef}
                  onUserScroll={onSecondScroll}
                  sources={sources}
                  onFindVariants={showVariants ? handleFindVariantsInSecond : undefined}
                />
              )}

              {/* Each tab keeps its own reader and results list mounted, one in
                  front: switching tabs fetches nothing and moves no scroll. */}
              <div className="relative flex-1 min-h-0">
                {(tabs.length > 0 ? tabs : [null]).map((tab) => tab?.passage ? (
                  <PassagePanes
                    key={tab.id}
                    tab={tab}
                    active={tab.id === activeTabId}
                    api={api}
                    splitterRatio={splitterRatio}
                    onSplitterDrag={setSplitterRatio}
                    readerInset={readerInset}
                    mainLinkRef={mainLinkRef}
                    onMainUserScroll={onMainScroll}
                    autoShowToc={uiSettings.autoShowToc}
                    remote={mode === 'online' || isWebTarget()}
                    stale={isStale(tab)}
                    sources={sources}
                    updateTab={updateTab}
                    onOpen={variants.open}
                    onLoadMore={variants.loadMore}
                    onTogglePlaces={variants.togglePlaces}
                    onFindVariants={showVariants ? handleFindVariants : undefined}
                    onSearchInText={handleSearchInText}
                  />
                ) : (
                  <TabPanes
                    key={tab?.id ?? 'no-tab'}
                    tab={tab}
                    active={tab === null || tab.id === activeTabId}
                    api={api}
                    splitterRatio={splitterRatio}
                    onSplitterDrag={setSplitterRatio}
                    readingRatio={readingRatio}
                    onReadingDrag={setReadingRatio}
                    readerInset={readerInset}
                    mainLinkRef={mainLinkRef}
                    onMainUserScroll={onMainScroll}
                    onOpenSecond={handleOpenSecondFromResult}
                    autoShowToc={uiSettings.autoShowToc}
                    tocOpenRequest={tocOpenRequest}
                    remote={mode === 'online' || isWebTarget()}
                    updateTab={updateTab}
                    onSearchInText={handleSearchInText}
                    onNavigateToLabel={handleNavigateToLabel}
                    onResultClick={handleResultClick}
                    onLoadMore={handleLoadMore}
                    onExport={handleExportResults}
                    onLoadVariants={handleLoadVariants}
                    onVariantClick={handleVariantClick}
                    sources={sources}
                    onFindVariants={showVariants ? handleFindVariants : undefined}
                  />
                ))}
              </div>
            </>
          )}
        </div>
        </div>

        {textSelectionModalOpen && (
          <TextSelectionModal
            onClose={handleCloseTextSelectionModal}
            selectedBookIds={selectedBookIds}
            onSelectionChange={setSelectedBookIds}
            mode={textSelectionMode}
            editingCollection={editingCollection}
            collections={collections}
            onSaveCollection={handleOpenSaveCollectionModal}
            onUpdateCollection={handleUpdateCollectionBooks}
          />
        )}

        {textBrowserOpen && (
          <MetadataBrowser
            onClose={() => setTextBrowserOpen(false)}
            onOpenText={handleOpenText}
            // Beside a main text only: with none open there is nothing to read it next to.
            onOpenSideBySide={activeTab?.currentBookId != null ? handleOpenSecondFromBook : undefined}
            onSelectBooks={handleSelectBuiltOn}
          />
        )}

        {bugOpen && (
          <BugReportModal
            onClose={() => setBugOpen(false)}
            details={buildDetails(
              {
                version: appVersion,
                target: isWebTarget() ? 'web' : 'desktop',
                mode: isWebTarget() ? undefined : mode === 'online' ? 'online' : 'offline',
                corpusVersion: isWebTarget() ? undefined : corpusStatus?.local_version ?? null,
                platform: isWebTarget() ? describeUserAgent(navigator.userAgent) : osInfo ?? 'resolving the OS…',
              },
              { context: activeTab?.searchContext ?? null, selectedTexts: selectedBookIds.size }
            )}
          />
        )}

        {searchInTextBook && (
          <SearchInTextModal
            bookTitle={searchInTextBook.title}
            onAdd={handleAddToSelection}
            onClear={handleClearToText}
            onClose={() => setSearchInTextBook(null)}
          />
        )}

        {replaceSecond && (
          <ReplaceSecondModal
            onCancel={() => setReplaceSecond(null)}
            onReplace={(dontShowAgain) => {
              if (dontShowAgain) {
                skipReplaceAsk.current = true;
                void setAppSetting(REPLACE_SECOND_KEY, 'true').catch(() => {});
              }
              const open = replaceSecond;
              setReplaceSecond(null);
              open();
            }}
          />
        )}
        {selectionOffer && (
          <SearchInTextModal
            bookTitle={selectionOffer.name}
            title={selectionOffer.title}
            prompt={selectionOffer.prompt}
            onAdd={() => {
              setSelectedBookIds(new Set([...selectedBookIds, ...selectionOffer.ids]));
              setSelectionOffer(null);
            }}
            onClear={() => {
              setSelectedBookIds(new Set(selectionOffer.ids));
              setSelectionOffer(null);
            }}
            onClose={() => setSelectionOffer(null)}
          />
        )}

        <SelectionPruner selectedBookIds={selectedBookIds} onChange={setSelectedBookIds} />

        {notice && <Toast message={notice} type="info" onClose={() => setNotice(null)} />}

        {aboutOpen && (
          <AboutModal
            onClose={() => setAboutOpen(false)}
            version={appVersion}
            target={isWebTarget() ? 'web' : 'desktop'}
            corpusVersion={isWebTarget() ? null : corpusStatus?.local_version ?? null}
          />
        )}

        <SearchHistoryModal
          showVariants={showVariants}
          isOpen={searchHistoryModalOpen}
          onClose={() => setSearchHistoryModalOpen(false)}
          onLoadSearch={handleLoadSearch}
        />

        <SearchHistoryModal
          variantsOnly
          isOpen={recentVariantsOpen}
          onClose={() => setRecentVariantsOpen(false)}
          onLoadSearch={handleLoadSearch}
        />

        <SavedSearchesModal
          showVariants={showVariants}
          isOpen={savedSearchesModalOpen}
          onClose={() => setSavedSearchesModalOpen(false)}
          onLoadSearch={handleLoadSearch}
        />

        {showAnnouncementsModal && announcements.length > 0 && (
          <AnnouncementsModal
            announcements={announcements}
            past={pastAnnouncements}
            onDismiss={handleAnnouncementsDismiss}
          />
        )}

        {/* Collections Modal */}
        <CollectionsModal
          isOpen={collectionsModalOpen}
          onClose={() => setCollectionsModalOpen(false)}
          onEditCollection={handleEditCollection}
          onSearchCollection={handleSearchCollection}
          onCreateCollection={handleCreateCollectionFromModal}
        />

        {/* Save Collection Modal */}
        <SaveCollectionModal
          isOpen={saveCollectionModalOpen}
          onClose={() => setSaveCollectionModalOpen(false)}
          onSave={handleSaveCollection}
          existingNames={collections.map(c => c.name)}
        />
        <RateLimitIndicator />
      </div>
    </BooksProvider>
  );
}

export default App;
