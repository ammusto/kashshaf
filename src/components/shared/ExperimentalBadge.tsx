import { useTranslation } from 'react-i18next';

/** Marks a feature that is shown only with "Show experimental features" on. */
export function ExperimentalBadge() {
  const { t } = useTranslation('system');
  return (
    <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-medium" title={t('settings.experimental.notice')}>
      {t('settings.experimental.badge')}
    </span>
  );
}
