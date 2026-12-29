import { useTranslation } from 'react-i18next';

/**
 * The looks every dialog shares for its ways out.
 *
 * `CANCEL_BUTTON`: Cancel, Close and Clear, wherever they are a button of
 * the dialog (not the × in its corner): the red of the Select Texts dialog.
 * `CANCEL_BUTTON_SMALL` is the same in a row of small controls.
 * `CornerClose`: the × in a dialog's corner, as the text browser has it.
 */
export const CANCEL_BUTTON =
  'h-9 min-w-24 px-5 text-sm font-medium bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors';

export const CANCEL_BUTTON_SMALL = 'h-8 px-3 text-xs font-medium bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors';

export function CornerClose({
  onClick,
  label,
  disabled = false,
  small = false,
  className = '',
}: {
  onClick: () => void;
  label?: string;
  disabled?: boolean;
  /** In a narrow bar (a pane's header): the same look, smaller. */
  small?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('system');
  const name = label ?? t('common.close');
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      title={name}
      className={`${small ? 'w-7 h-7 text-base' : 'w-10 h-10 text-xl'} flex-shrink-0 bg-app-surface-variant rounded-md hover:bg-red-50 hover:text-red-600
                 flex items-center justify-center text-app-text-secondary transition-colors disabled:opacity-50 ${className}`}
    >
      ×
    </button>
  );
}
