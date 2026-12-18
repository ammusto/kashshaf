import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../hooks/useEscape';
import { LANGUAGES, setLanguage, type Language } from '../i18n';
import type { AppUpdateStatus } from '../types';
import { getAppSetting, setAppSetting } from '../utils/storage';
import { UI_SETTING_DEFAULTS, type UiSettings } from '../utils/uiSettings';
import { SettingsModal as WebSettingsModal } from './modals/SettingsModal';

// Setting key for "do not show again" preference
const SETTING_SKIP_APP_UPDATE_PROMPT = 'skip_app_update_prompt';

interface ToolbarProps {
  onBrowseTexts: () => void;
  onSearchHistory: () => void;
  onSavedSearches: () => void;
  onCollections: () => void;
  onHelp: () => void;
  helpActive?: boolean;
  /** Opens the bug report dialog. */
  /** Opens the About dialog. */
  onAbout: () => void;
  /** The behaviour preferences shown in Settings, and their setter. */
  uiSettings?: UiSettings;
  onUiSettingChange?: (name: keyof UiSettings, value: boolean) => void;
  /** Opens the text selection dialog. */
  onSelectTexts: () => void;
  /** How many texts the searches are confined to; 0 is all of them. */
  selectedTextsCount: number;
  /** Saves the selection as a collection; shown once there is a selection. */
  onSaveCollection?: () => void;
  /** Whether the app is in online mode */
  isOnlineMode?: boolean;
  /** Callback when user wants to download corpus (from online mode button) */
  onDownloadCorpus?: () => void;
  /** Callback when local data is deleted - app should switch to online mode or show download modal */
  onDataDeleted?: () => void;
  /** Whether running as web target (no Tauri) */
  isWebTarget?: boolean;
}

export function Toolbar({
  onBrowseTexts,
  onSearchHistory,
  onSavedSearches,
  onCollections,
  onHelp,
  helpActive,
  onAbout,
  uiSettings = UI_SETTING_DEFAULTS,
  onUiSettingChange = () => {},
  onSelectTexts,
  selectedTextsCount,
  onSaveCollection,
  isOnlineMode,
  onDownloadCorpus,
  onDataDeleted,
  isWebTarget = false,
}: ToolbarProps) {
  const { t, i18n } = useTranslation('app');
  // The menu listener is set up once; it calls whichever onAbout is current.
  const onAboutRef = useRef(onAbout);
  onAboutRef.current = onAbout;
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [isManualCheck, setIsManualCheck] = useState(false);
  const [showNoUpdateModal, setShowNoUpdateModal] = useState(false);
  useEscape(showNoUpdateModal ? () => setShowNoUpdateModal(false) : null);
  const [showDeleteDataModal, setShowDeleteDataModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Desktop-only: App updates and menu listeners
  useEffect(() => {
    // Skip all Tauri-specific logic for web target
    if (isWebTarget) return;

    let unlistenUpdates: (() => void) | null = null;
    let unlistenDelete: (() => void) | null = null;
    let unlistenSettings: (() => void) | null = null;
    let unlistenAbout: (() => void) | null = null;

    async function setupDesktopFeatures() {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const { checkAppUpdate } = await import('../api/tauri');

        // Check for updates on startup
        checkForUpdatesDesktop(checkAppUpdate, false);

        // Listen for manual "Check for Updates" from menu
        unlistenUpdates = await listen('check-for-updates', () => {
          handleManualCheckForUpdatesDesktop(checkAppUpdate);
        });

        // Listen for "Delete Local Data" from menu
        unlistenDelete = await listen('delete-local-data', () => {
          setShowDeleteDataModal(true);
        });

        // Listen for "Settings" from menu
        unlistenSettings = await listen('open-settings', () => {
          setShowSettingsModal(true);
        });

        // Listen for "About" from menu
        unlistenAbout = await listen('open-about', () => {
          onAboutRef.current();
        });
      } catch (err) {
        console.error('Failed to setup desktop features:', err);
      }
    }

    setupDesktopFeatures();

    return () => {
      unlistenUpdates?.();
      unlistenDelete?.();
      unlistenSettings?.();
      unlistenAbout?.();
    };
  }, [isWebTarget]);

  async function checkForUpdatesDesktop(
    checkAppUpdate: () => Promise<AppUpdateStatus>,
    manual: boolean
  ) {
    try {
      const status = await checkAppUpdate();
      setUpdateStatus(status);

      if (status.update_required) {
        // Required update - always show blocking modal
        setIsManualCheck(manual);
        setShowUpdateModal(true);
      } else if (status.update_available) {
        if (manual) {
          // Manual check - always show modal (reset "do not show again")
          await setAppSetting(SETTING_SKIP_APP_UPDATE_PROMPT, 'false');
          setIsManualCheck(true);
          setShowUpdateModal(true);
        } else {
          // Automatic startup check - respect "do not show again" preference
          const skipPrompt = await getAppSetting(SETTING_SKIP_APP_UPDATE_PROMPT);
          if (skipPrompt !== 'true') {
            setIsManualCheck(false);
            setShowUpdateModal(true);
          }
        }
      } else if (manual) {
        // Manual check but no update available
        setShowNoUpdateModal(true);
      }
    } catch (err) {
      console.error('Failed to check for updates:', err);
      if (manual) {
        // Show error for manual check
        setShowNoUpdateModal(true);
      }
    }
  }

  async function handleManualCheckForUpdatesDesktop(
    checkAppUpdate: () => Promise<AppUpdateStatus>
  ) {
    // Reset "do not show again" when user manually checks
    await setAppSetting(SETTING_SKIP_APP_UPDATE_PROMPT, 'false');
    await checkForUpdatesDesktop(checkAppUpdate, true);
  }

  async function handleDownloadUpdate() {
    if (updateStatus?.download_url) {
      if (isWebTarget) {
        window.open(updateStatus.download_url, '_blank');
      } else {
        const { open } = await import('@tauri-apps/plugin-shell');
        await open(updateStatus.download_url);
      }
    }
  }

  async function handleSkipUpdate(doNotShowAgain: boolean) {
    if (isManualCheck) {
      // User did manual check, then skipped - reset "do not show again" to false
      // This ensures next app launch will show the modal again
      await setAppSetting(SETTING_SKIP_APP_UPDATE_PROMPT, 'false');
    } else if (doNotShowAgain) {
      // Automatic check and user checked "do not show again"
      await setAppSetting(SETTING_SKIP_APP_UPDATE_PROMPT, 'true');
    }
    setShowUpdateModal(false);
  }

  const handleMenuClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    // Skip for web target - no native menu
    if (isWebTarget) return;

    // Capture button position BEFORE any async operations
    // (React's synthetic event is nullified after the handler returns)
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    const x = rect.left * window.devicePixelRatio;
    const y = rect.bottom * window.devicePixelRatio;

    try {
      const { showAppMenu } = await import('../api/tauri');
      await showAppMenu(x, y, {
        settings: t('toolbar.nativeMenu.settings'),
        check_for_updates: t('toolbar.nativeMenu.checkForUpdates'),
        delete_local_data: t('toolbar.nativeMenu.deleteLocalData'),
        about: t('toolbar.nativeMenu.about'),
        quit: t('toolbar.nativeMenu.quit'),
      });
    } catch (err) {
      console.error('Failed to show menu:', err);
    }
  };

  async function handleDeleteData() {
    if (isWebTarget) return;

    try {
      const { deleteLocalData } = await import('../api/tauri');
      await deleteLocalData();
      setShowDeleteDataModal(false);
      onDataDeleted?.();
    } catch (err) {
      console.error('Failed to delete local data:', err);
    }
  }

  // Dynamically import modals for desktop
  const [AppUpdateModal, setAppUpdateModal] = useState<React.ComponentType<{
    updateStatus: AppUpdateStatus;
    onUpdate: () => void;
    onSkip: (doNotShowAgain: boolean) => void;
  }> | null>(null);

  const [DeleteDataModal, setDeleteDataModal] = useState<React.ComponentType<{
    onConfirm: () => Promise<void>;
    onCancel: () => void;
  }> | null>(null);

  const [SettingsModal, setSettingsModal] = useState<React.ComponentType<{
    onClose: () => void;
    isOnlineMode: boolean;
    ui: UiSettings;
    onUiChange: (name: keyof UiSettings, value: boolean) => void;
  }> | null>(null);

  useEffect(() => {
    if (isWebTarget) return;

    // Lazy load modals for desktop
    import('./modals/AppUpdateModal').then(m => setAppUpdateModal(() => m.AppUpdateModal));
    import('./modals/DeleteDataModal').then(m => setDeleteDataModal(() => m.DeleteDataModal));
    import('./modals/SettingsModal').then(m => setSettingsModal(() => m.SettingsModal));
  }, [isWebTarget]);

  return (
    <div className="flex flex-col flex-shrink-0">
      {/* Main Toolbar */}
      <div className="flex items-center gap-2 px-3 py-2 bg-white border-b border-app-border-light">
        {/* Menu Button - only show on desktop */}
        {!isWebTarget && (
          <button
            onClick={handleMenuClick}
            className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                       bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light
                       flex items-center gap-1.5"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            {t('toolbar.menu')}
          </button>
        )}

        {/* Browse Texts Button */}
        <button
          onClick={onBrowseTexts}
          className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                     bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light
                     flex items-center gap-1.5"
        >
          {t('toolbar.browseTexts')}
        </button>

        {/* Search History Button */}
        <button
          onClick={onSearchHistory}
          className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                     bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light
                     flex items-center gap-1.5"
        >
          {t('toolbar.history')}
        </button>

        {/* Saved Searches Button */}
        <button
          onClick={onSavedSearches}
          className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                     bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light
                     flex items-center gap-1.5"
        >
          {t('toolbar.saved')}
        </button>

        {/* Collections Button */}
        <button
          onClick={onCollections}
          className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                     bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light
                     flex items-center gap-1.5"
        >
          {t('toolbar.collections')}
        </button>

        {/* Help Button */}
        <button
          onClick={onHelp}
          className={`px-3 py-1.5 rounded text-sm font-medium transition-colors
                     flex items-center gap-1.5
                     ${helpActive
              ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline'
              : 'bg-app-surface-variant text-app-text-primary hover:bg-app-row-hover'
            }`}
        >
          {t('toolbar.help')}
        </button>

        {/* The desktop reaches About and Settings from its native menu; the web from here. */}
        {isWebTarget && (
          <button
            onClick={onAbout}
            className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                       bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light"
          >
            {t('toolbar.about')}
          </button>
        )}
        {isWebTarget && (
          <button
            onClick={() => setShowSettingsModal(true)}
            className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                       bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light"
          >
            {t('toolbar.settings')}
          </button>
        )}

        <div className="w-px h-5 bg-app-border-medium mx-1" aria-hidden="true" />

        {/* Text selection: which texts the searches run over. */}
        <button
          onClick={onSelectTexts}
          className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                     bg-app-brand text-white hover:bg-app-brand-hover shadow-sm
                     flex items-center gap-1.5"
        >
          {t('toolbar.selectTexts')}
        </button>
        <span className="text-sm text-app-text-primary" data-testid="text-selection-status">
          {t('toolbar.searching')}{' '}
          <span className="text-app-accent font-medium">
            {selectedTextsCount > 0 ? t('toolbar.textsCount', { total: selectedTextsCount.toLocaleString() }) : t('toolbar.allTexts')}
          </span>
        </span>
        {selectedTextsCount > 0 && onSaveCollection && (
          <button
            onClick={onSaveCollection}
            className="h-8 w-8 bg-white border border-app-border-strong hover:bg-app-surface-variant text-app-text-primary rounded
                     flex items-center justify-center transition-colors"
            title={t('toolbar.saveAsCollection')}
            aria-label={t('toolbar.saveAsCollection')}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
            </svg>
          </button>
        )}

        {/* Spacer to push Online Mode button to the right */}
        <div className="flex-1" />

        {/* Online Mode Button - only visible when in online mode on desktop */}
        {!isWebTarget && isOnlineMode && onDownloadCorpus && (
          <button
            onClick={onDownloadCorpus}
            className="px-3 py-1.5 rounded text-sm font-medium transition-colors
                       bg-amber-100 text-amber-800 hover:bg-amber-200
                       flex items-center gap-1.5"
            title={t('toolbar.onlineModeTitle')}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {t('toolbar.onlineMode')}
          </button>
        )}

        {/* Web badge - show when running as web app */}
        {isWebTarget && (
          <span className="px-2 py-1 text-xs rounded bg-blue-100 text-blue-700 font-medium">
            {t('toolbar.webBadge', { version: import.meta.env.VITE_APP_VERSION })}
          </span>
        )}

        {/* Interface language, at the end of the bar. */}
        <select
          value={i18n.resolvedLanguage ?? 'en'}
          onChange={(e) => setLanguage(e.target.value as Language)}
          aria-label={t('toolbar.language')}
          title={t('toolbar.language')}
          data-testid="toolbar-language"
          className="h-8 px-2 rounded-md border border-app-border-light bg-white text-sm text-app-text-primary
                     hover:bg-app-surface-variant focus:outline-none focus:border-app-accent cursor-pointer"
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.name}</option>
          ))}
        </select>
      </div>

      {/* App Update Modal - desktop only */}
      {!isWebTarget && showUpdateModal && updateStatus && AppUpdateModal && (
        <AppUpdateModal
          updateStatus={updateStatus}
          onUpdate={handleDownloadUpdate}
          onSkip={handleSkipUpdate}
        />
      )}

      {/* No Update Available Modal (for manual check) - desktop only */}
      {!isWebTarget && showNoUpdateModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl w-[400px] flex flex-col">
            <div className="px-6 py-4 border-b border-app-border-light">
              <h2 className="text-lg font-semibold text-app-text-primary flex items-center gap-2">
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {t('toolbar.upToDate.title')}
              </h2>
            </div>
            <div className="px-6 py-6">
              <p className="text-app-text-secondary">
                {updateStatus
                  ? t('toolbar.upToDate.messageWithVersion', { version: updateStatus.current_version })
                  : t('toolbar.upToDate.message')}
              </p>
            </div>
            <div className="px-6 py-4 border-t border-app-border-light flex justify-end">
              <button
                onClick={() => setShowNoUpdateModal(false)}
                className="px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors"
              >
                {t('toolbar.upToDate.ok')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings: the lazily loaded modal on the desktop, the same component on the web */}
      {!isWebTarget && showSettingsModal && SettingsModal && (
        <SettingsModal onClose={() => setShowSettingsModal(false)} isOnlineMode={!!isOnlineMode} ui={uiSettings} onUiChange={onUiSettingChange} />
      )}
      {isWebTarget && showSettingsModal && (
        <WebSettingsModal onClose={() => setShowSettingsModal(false)} isOnlineMode ui={uiSettings} onUiChange={onUiSettingChange} />
      )}

      {!isWebTarget && showDeleteDataModal && DeleteDataModal && (
        <DeleteDataModal
          onConfirm={handleDeleteData}
          onCancel={() => setShowDeleteDataModal(false)}
        />
      )}
    </div>
  );
}
