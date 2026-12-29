import { useEffect, useState } from 'react';
import { CANCEL_BUTTON } from '../ui/buttons';
import { CornerClose } from '../ui/buttons';
import { Trans, useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import { ExperimentalModal } from './ExperimentalModal';
import { LANGUAGES, setLanguage, type Language } from '../../i18n';
import { useOperatingMode } from '../../contexts/OperatingModeContext';
import type { DataDirInfo } from '../../types';
import { isDesktopTarget } from '../../utils/platform';
import type { UiSettings } from '../../utils/uiSettings';
import { FONT_SIZE_DEFAULTS, getFontSizes, sameFontSizes, saveFontSizes, type FontSizes } from '../../utils/fontSizes';
import { DisplaySettings } from './DisplaySettings';

/** Default, on the Display page: asked about before the settings go back to the application's own. */
function DefaultsPrompt({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const { t } = useTranslation('system');
  useEscape(onCancel);
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-labelledby="display-defaults-title"
        className="bg-white rounded-xl shadow-2xl w-[420px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="display-defaults-title" className="text-base font-semibold text-app-text-primary">
          {t('settings.display.defaults.confirm')}
        </h3>
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onCancel} className={CANCEL_BUTTON}>
            {t('common.cancel')}
          </button>
          <button
            autoFocus
            onClick={onConfirm}
            className="h-9 px-5 rounded-md text-sm font-medium bg-app-brand text-white hover:bg-app-brand-hover shadow-sm transition-colors"
          >
            {t('settings.display.defaults.reset')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Closing with text sizes chosen but not applied: apply them, drop them, or stay. */
function UnappliedPrompt({ onYes, onNo, onCancel }: { onYes: () => void; onNo: () => void; onCancel: () => void }) {
  const { t } = useTranslation('system');
  useEscape(onCancel);
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-labelledby="unapplied-settings-title"
        className="bg-white rounded-xl shadow-2xl w-[400px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="unapplied-settings-title" className="text-base font-semibold text-app-text-primary">
          {t('settings.display.unapplied.title')}
        </h3>
        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onCancel}
            className={CANCEL_BUTTON}
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={onNo}
            className="px-4 py-2 rounded-md text-sm font-medium bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors"
          >
            {t('settings.display.unapplied.no')}
          </button>
          <button
            autoFocus
            onClick={onYes}
            className="px-4 py-2 rounded-md text-sm font-medium bg-app-brand text-white hover:bg-app-brand-hover shadow-sm transition-colors"
          >
            {t('settings.display.unapplied.yes')}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

interface SettingsModalProps {
  onClose: () => void;
  /** Online mode: the exact-counts toggle is hidden (it only applies to local data). */
  isOnlineMode: boolean;
  /** The behaviour preferences, and their setter (persisted by the caller). */
  ui: UiSettings;
  onUiChange: (name: keyof UiSettings, value: boolean) => void;
}

/**
 * App settings, on two pages.
 *
 * General: the behaviour preferences, the language, where the data is, and
 * "Exact counts" — verified searches (proximity, wide wildcards, phrase
 * verification) walk to the end instead of stopping at the engine's
 * verified-hit cap; offline mode only, applied to the running engine at once
 * and persisted in user_settings.exact_counts. All of these take effect as
 * they are changed.
 *
 * Display: the text sizes. These are chosen first and put in force by Apply;
 * closing with a choice not applied asks what to do with it.
 */
export function SettingsModal({ onClose, isOnlineMode, ui, onUiChange }: SettingsModalProps) {
  const { t, i18n } = useTranslation('system');
  const [page, setPage] = useState<'general' | 'display'>('general');
  /** The text sizes in force, and the ones being chosen. */
  const [applied, setApplied] = useState<FontSizes>(() => getFontSizes());
  const [draft, setDraft] = useState<FontSizes>(applied);
  const unapplied = !sameFontSizes(draft, applied);
  const [askUnapplied, setAskUnapplied] = useState(false);
  const [askDefaults, setAskDefaults] = useState(false);
  const apply = () => {
    setApplied(draft);
    void saveFontSizes(draft);
  };
  /** Every way out: the ×, Done, the backdrop, Escape. */
  const requestClose = () => {
    if (unapplied) setAskUnapplied(true);
    else onClose();
  };
  useEscape(requestClose);
  /** Asking before the experimental features are shown; hiding them asks nothing. */
  const [askExperimental, setAskExperimental] = useState(false);
  const { capabilities, refreshCapabilities } = useOperatingMode();
  const [exactCounts, setExactCounts] = useState<boolean>(capabilities?.exact_counts ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirInfo, setDirInfo] = useState<DataDirInfo | null>(null);
  const [dirError, setDirError] = useState<string | null>(null);

  // "Where is my corpus": the same resolution the download uses (desktop only).
  useEffect(() => {
    if (!isDesktopTarget()) return;
    let cancelled = false;
    import('../../api/tauri')
      .then(({ getDataDirectoryInfo }) => getDataDirectoryInfo())
      .then((info) => { if (!cancelled) setDirInfo(info); })
      .catch((err) => { if (!cancelled) setDirError(String(err)); });
    return () => { cancelled = true; };
  }, []);

  async function handleOpenFolder() {
    try {
      const { openDataDirectory } = await import('../../api/tauri');
      await openDataDirectory();
    } catch (err) {
      setDirError(String(err));
    }
  }

  useEffect(() => {
    setExactCounts(capabilities?.exact_counts ?? false);
  }, [capabilities?.exact_counts]);

  async function handleToggle(enabled: boolean) {
    setSaving(true);
    setError(null);
    try {
      const { setExactCounts: apply } = await import('../../api/tauri');
      const caps = await apply(enabled);
      setExactCounts(caps.exact_counts);
      await refreshCapabilities();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }

  const cap = capabilities?.max_verified_hits ?? 20000;

  return (
    <>
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={requestClose} data-testid="settings-backdrop">
      <div className="bg-white rounded-xl shadow-2xl w-[600px] min-w-[600px] max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-app-border-light flex items-center justify-between flex-shrink-0">
          <h2 className="text-lg font-semibold text-app-text-primary">{t('settings.title')}</h2>
          <CornerClose onClick={requestClose} />
        </div>

        <div className="px-6 pt-3 flex gap-2 flex-shrink-0" role="tablist">
          {(['general', 'display'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={page === id}
              onClick={() => setPage(id)}
              className={`h-9 px-4 rounded-md text-sm font-medium transition-colors ${
                page === id
                  ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline'
                  : 'text-app-text-secondary hover:bg-app-row-hover'
              }`}
            >
              {t(`settings.tabs.${id}`)}
            </button>
          ))}
        </div>

        {page === 'display' && (
          <div className="px-6 py-5 overflow-y-auto min-h-0">
            <DisplaySettings draft={draft} onChange={setDraft} />
          </div>
        )}

        {page === 'general' && (
        <div className="px-6 py-6 space-y-4 overflow-y-auto min-h-0">
          <div className="space-y-3" data-testid="ui-settings">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={ui.autoCollapseSidebar}
                onChange={(e) => onUiChange('autoCollapseSidebar', e.target.checked)}
                data-testid="setting-auto-collapse"
              />
              <span>
                <span className="block text-sm font-medium text-app-text-primary">{t('settings.autoCollapseSidebar.label')}</span>
                <span className="block text-xs text-app-text-secondary mt-1">{t('settings.autoCollapseSidebar.description')}</span>
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={ui.autoShowToc}
                onChange={(e) => onUiChange('autoShowToc', e.target.checked)}
                data-testid="setting-auto-toc"
              />
              <span>
                <span className="block text-sm font-medium text-app-text-primary">{t('settings.autoShowToc.label')}</span>
                <span className="block text-xs text-app-text-secondary mt-1">{t('settings.autoShowToc.description')}</span>
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={ui.showExperimental}
                onChange={(e) => (e.target.checked ? setAskExperimental(true) : onUiChange('showExperimental', false))}
                data-testid="setting-experimental"
              />
              <span>
                <span className="block text-sm font-medium text-app-text-primary">{t('settings.experimental.label')}</span>
                <span className="block text-xs text-app-text-secondary mt-1">{t('settings.experimental.description')}</span>
              </span>
            </label>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-app-border-light p-3">
            <span className="text-sm font-medium text-app-text-primary">{t('settings.language.label')}</span>
            <select
              value={i18n.resolvedLanguage ?? 'en'}
              onChange={(e) => setLanguage(e.target.value as Language)}
              data-testid="setting-language"
              className="h-9 px-2 rounded border border-app-border-medium bg-white text-sm text-app-text-primary
                         focus:outline-none focus:border-app-accent"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.name}</option>
              ))}
            </select>
          </label>

          {isDesktopTarget() && (
          <div className="rounded-lg border border-app-border-light p-3 text-sm space-y-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-app-text-tertiary text-xs uppercase tracking-wide">{t('settings.dataLocation.label')}</div>
                <div className="font-mono text-xs text-app-text-primary break-all" title={dirInfo?.path ?? ''}>
                  {dirInfo ? dirInfo.path : dirError ? '—' : t('dataDir.resolving')}
                </div>
                {dirInfo && (
                  <div className="text-xs text-app-text-tertiary mt-0.5">
                    {dirInfo.source === 'portable'
                      ? t('dataDir.source.portable')
                      : dirInfo.source === 'user'
                        ? t('dataDir.source.user')
                        : t('dataDir.source.dev')}
                    {' · '}
                    {t('dataDir.freeOfTotal', { free: formatBytes(dirInfo.free_bytes), total: formatBytes(dirInfo.total_bytes) })}
                    {!dirInfo.writable && <span className="text-red-700">{t('settings.dataLocation.notWritable')}</span>}
                  </div>
                )}
                {dirError && <div className="text-xs text-red-700 mt-0.5">{dirError}</div>}
              </div>
              {dirInfo && (
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="flex-shrink-0 px-2 py-1 text-xs rounded border border-app-border-medium text-app-text-secondary hover:text-app-accent hover:border-app-accent transition-colors"
                >
                  {t('dataDir.openFolder')}
                </button>
              )}
            </div>
            <div className="text-xs text-app-text-tertiary">
              {t('settings.dataLocation.holds')}
            </div>
          </div>
          )}

          {isOnlineMode ? (
            <p className="text-sm text-app-text-secondary">
              {t('settings.onlineOnly')}
            </p>
          ) : (
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={exactCounts}
                disabled={saving || !capabilities}
                onChange={(e) => handleToggle(e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium text-app-text-primary">
                  {t('settings.exactCounts.label')}
                </span>
                <span className="block text-xs text-app-text-secondary mt-1">
                  {t('settings.exactCounts.description', { count: cap, cap: cap.toLocaleString() })}
                </span>
              </span>
            </label>
          )}

          {error && (
            <div className="bg-red-50 rounded-lg p-3 text-sm text-red-700">
              <Trans t={t} i18nKey="common.errorWith" values={{ error }} components={{ strong: <strong /> }} />
            </div>
          )}
        </div>
        )}

        <div className="px-6 py-4 border-t border-app-border-light flex justify-end gap-3 flex-shrink-0">
          {page === 'display' && (
            <button
              onClick={() => setAskDefaults(true)}
              data-testid="display-defaults"
              className="me-auto px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors"
            >
              {t('settings.display.defaults.button')}
            </button>
          )}
          {page === 'display' && (
            <button
              onClick={apply}
              disabled={!unapplied}
              className="px-4 py-2 rounded-md bg-app-brand text-white hover:bg-app-brand-hover shadow-sm transition-colors
                         disabled:bg-app-surface-variant disabled:text-app-text-secondary disabled:shadow-none disabled:cursor-not-allowed"
            >
              {t('settings.display.apply')}
            </button>
          )}
          <button
            onClick={requestClose}
            className="px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors"
          >
            {t('settings.done')}
          </button>
        </div>
      </div>
    </div>
    {askUnapplied && (
      <UnappliedPrompt
        onYes={() => {
          apply();
          onClose();
        }}
        onNo={onClose}
        onCancel={() => setAskUnapplied(false)}
      />
    )}
    {askDefaults && (
      <DefaultsPrompt
        onConfirm={() => {
          // Back to the application's own display settings, in force at once.
          setDraft(FONT_SIZE_DEFAULTS);
          setApplied(FONT_SIZE_DEFAULTS);
          void saveFontSizes(FONT_SIZE_DEFAULTS);
          setAskDefaults(false);
        }}
        onCancel={() => setAskDefaults(false)}
      />
    )}
    {askExperimental && (
      <ExperimentalModal
        onCancel={() => setAskExperimental(false)}
        onConfirm={() => {
          setAskExperimental(false);
          onUiChange('showExperimental', true);
        }}
      />
    )}
    </>
  );
}
