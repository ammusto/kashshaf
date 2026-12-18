import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import i18n from '../../i18n';
import type { Announcement } from '../../types';
import { localizeAnnouncement } from '../../utils/announcements';
import { openExternal } from '../../utils/openExternal';

interface AnnouncementsModalProps {
  announcements: Announcement[];
  /** Earlier announcements, newest first, listed on request below the current ones. */
  past?: Announcement[];
  onDismiss: (skipFuturePopups: boolean, dismissedIds: string[]) => void;
}

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString(i18n.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getTypeBadge(type: Announcement['type']): { label: string; bgColor: string; textColor: string } {
  switch (type) {
    case 'critical':
      return { label: i18n.t('system:announcements.type.critical'), bgColor: 'bg-red-100', textColor: 'text-red-700' };
    case 'warning':
      return { label: i18n.t('system:announcements.type.warning'), bgColor: 'bg-yellow-100', textColor: 'text-yellow-700' };
    case 'info':
    default:
      return { label: i18n.t('system:announcements.type.info'), bgColor: 'bg-app-surface-variant', textColor: 'text-app-text-secondary' };
  }
}

function renderBody(body: string, format: Announcement['body_format']): React.ReactNode {
  if (format === 'markdown') {
    // Simple markdown rendering for common patterns
    // For now, just handle newlines, bold, and links
    const lines = body.split('\n');
    return lines.map((line, i) => {
      // Handle bold: **text**
      let processed: React.ReactNode = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

      // Handle links: [text](url)
      processed = (processed as string).replace(
        /\[([^\]]+)\]\(([^)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-app-accent hover:underline">$1</a>'
      );

      return (
        <span key={i}>
          <span dangerouslySetInnerHTML={{ __html: processed as string }} />
          {i < lines.length - 1 && <br />}
        </span>
      );
    });
  }

  // Plain text: just handle newlines
  return body.split('\n').map((line, i, arr) => (
    <span key={i}>
      {line}
      {i < arr.length - 1 && <br />}
    </span>
  ));
}

export function AnnouncementsModal({ announcements, past = [], onDismiss }: AnnouncementsModalProps) {
  const { t, i18n: { language } } = useTranslation('system');
  const [skipFuturePopups, setSkipFuturePopups] = useState(false);
  const [showPast, setShowPast] = useState(false);

  // A forced announcement shows on every launch whatever the setting, so
  // "Don't show on startup" would promise something it cannot do.
  const hasForced = useMemo(() => announcements.some(a => a.priority === 'forced'), [announcements]);

  // Check if any announcement is forced and non-dismissible
  const hasNonDismissibleForced = useMemo(() => {
    return announcements.some(a => a.priority === 'forced' && !a.dismissible);
  }, [announcements]);

  // Get all dismissible announcement IDs
  const dismissibleIds = useMemo(() => {
    return announcements
      .filter(a => a.dismissible || a.priority !== 'forced')
      .map(a => a.id);
  }, [announcements]);

  const handleDismiss = () => {
    onDismiss(skipFuturePopups && !hasForced, dismissibleIds);
  };

  useEscape(announcements.length > 0 && !hasNonDismissibleForced ? handleDismiss : null);

  const handleActionClick = (url: string) => {
    void openExternal(url);
  };

  // Links in a body are plain anchors; in the desktop app they must go to
  // the system browser (or mail program), not navigate the app's window.
  const handleBodyClick = (e: React.MouseEvent) => {
    const anchor = (e.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href');
    if (!href) return;
    e.preventDefault();
    void openExternal(href);
  };

  if (announcements.length === 0) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl w-[600px] max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-app-border-light">
          <h2 className="text-lg font-semibold text-app-text-primary">{t('announcements.title')}</h2>
          {!hasNonDismissibleForced && (
            <button
              onClick={handleDismiss}
              className="p-2 rounded-md hover:bg-app-surface-variant transition-colors"
            >
              <svg className="w-5 h-5 text-app-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Content - Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {announcements.map(announcement => {
            const badge = getTypeBadge(announcement.type);
            const text = localizeAnnouncement(announcement, language);
            const textDir = text.lang === 'ar' ? 'rtl' : 'ltr';

            return (
              <div
                key={announcement.id}
                className={`p-4 rounded-lg border ${
                  announcement.type === 'critical'
                    ? 'border-red-200 bg-red-50'
                    : announcement.type === 'warning'
                    ? 'border-yellow-200 bg-yellow-50'
                    : 'border-app-border-light bg-white'
                }`}
              >
                {/* Card Header */}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${badge.bgColor} ${badge.textColor}`}>
                      {badge.label}
                    </span>
                    <span className="text-xs text-app-text-tertiary">
                      {formatDate(announcement.starts_at)}
                    </span>
                  </div>
                  {announcement.priority === 'forced' && (
                    <span className="text-xs text-app-text-tertiary italic">{t('announcements.required')}</span>
                  )}
                </div>

                {/* Title */}
                <h3 lang={text.lang} dir={textDir} className="text-base font-semibold text-app-text-primary mb-2">
                  {text.title}
                </h3>

                {/* Body */}
                <div
                  lang={text.lang}
                  dir={textDir}
                  onClick={handleBodyClick}
                  data-testid="announcement-body"
                  className="text-sm text-app-text-primary mb-3 leading-relaxed"
                >
                  {renderBody(text.body, announcement.body_format)}
                </div>

                {/* Action Button */}
                {announcement.action && (
                  <button
                    onClick={() => handleActionClick(announcement.action!.url)}
                    className="px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary text-sm font-medium hover:bg-app-surface-variant transition-colors"
                  >
                    {text.actionLabel}
                  </button>
                )}
              </div>
            );
          })}

          {/* Earlier announcements, on request */}
          {past.length > 0 && (
            <div>
              <div className="flex justify-center">
                <button
                  onClick={() => setShowPast(v => !v)}
                  aria-expanded={showPast}
                  className="px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary text-sm hover:bg-app-surface-variant transition-colors"
                >
                  {showPast ? t('announcements.hidePast') : t('announcements.showPast')} ({past.length})
                </button>
              </div>
              {showPast && (
                <ul data-testid="past-announcements" className="mt-3 border-t border-app-border-light">
                  {past.map(announcement => {
                    const text = localizeAnnouncement(announcement, language);
                    const textDir = text.lang === 'ar' ? 'rtl' : 'ltr';
                    return (
                      <li key={announcement.id} className="py-3 border-b border-app-border-light">
                        <div className="text-xs text-app-text-tertiary mb-1">{formatDate(announcement.starts_at)}</div>
                        <h3 lang={text.lang} dir={textDir} className="text-sm font-semibold text-app-text-primary mb-1">
                          {text.title}
                        </h3>
                        <div
                          lang={text.lang}
                          dir={textDir}
                          onClick={handleBodyClick}
                          className="text-sm text-app-text-secondary leading-relaxed"
                        >
                          {renderBody(text.body, announcement.body_format)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {!hasNonDismissibleForced && (
          <div className="px-6 py-4 border-t border-app-border-light">
            <div className="flex items-center justify-between">
              <label
                className={`flex items-center gap-2 text-sm text-app-text-tertiary ${
                  hasForced ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={skipFuturePopups && !hasForced}
                  disabled={hasForced}
                  onChange={(e) => setSkipFuturePopups(e.target.checked)}
                  className="w-4 h-4 rounded border-app-border-light disabled:cursor-not-allowed"
                />
                <span>{t('announcements.dontShowOnStartup')}</span>
              </label>

              <button
                onClick={handleDismiss}
                className="px-4 py-2 rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors"
              >
                {t('announcements.dismiss')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
