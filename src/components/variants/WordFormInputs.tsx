import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchAPI } from '../../api';
import type { FormRow, WordField, WordForm } from '../../types/passage';
import { WORD_FIELDS } from '../../types/passage';
import { bareRoot } from '../../utils/passage';
import { isMissing, useClickOutside, useWordCheck } from '../../hooks/useWordCheck';

interface RowProps {
  api: SearchAPI;
  field: WordField;
  row: FormRow;
  onChange: (row: FormRow) => void;
  /** The word has no root: the row cannot be used. */
  disabled?: boolean;
  /** Names the box for screen readers, with the row. */
  label: string;
  onTyped?: (field: WordField) => void;
}

/** One row of a form: its tick, its value, whether the corpus has it, and what it may become. */
function FormInput({ api, field, row, onChange, disabled = false, label, onTyped }: RowProps) {
  const { t } = useTranslation('variants');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const ref = useClickOutside(open, () => setOpen(false));
  const check = useWordCheck(api, field, disabled ? '' : row.value);
  const completions = open && check ? check.completions : [];
  const missing = isMissing(check);

  // Writing in a row is meaning it to be searched; emptying it changes no tick.
  const shown = (value: string) => (field === 'root' ? bareRoot(value) : value);
  const type = (typed: string) => {
    const value = shown(typed);
    onChange({ value, on: row.on || (value.trim() !== '' && row.value.trim() === '') });
    onTyped?.(field);
    setOpen(true);
    setAt(-1);
  };
  const choose = (value: string) => {
    onChange({ value: shown(value), on: true });
    onTyped?.(field);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (completions.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setAt((i) => (i + step + completions.length + (i < 0 && step < 0 ? 1 : 0)) % completions.length);
    } else if (e.key === 'Enter' && at >= 0) {
      e.preventDefault();
      choose(completions[at].value);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
    }
  };

  const status = disabled ? t('check.noRoot') : missing && row.value.trim() !== '' ? t('check.missing') : '';

  return (
    <div className="flex items-center gap-2">
      <label className={`flex items-center gap-1.5 w-[84px] flex-shrink-0 text-xs ${disabled ? 'text-app-text-tertiary' : 'text-app-text-primary cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={row.on && !disabled}
          disabled={disabled}
          onChange={(e) => onChange({ ...row, on: e.target.checked })}
          aria-label={t('term.use', { field: t(`fields.${field}`), label })}
          className="w-3.5 h-3.5 rounded accent-app-accent"
        />
        {t(`fields.${field}`)}
      </label>
      <div className="relative flex-1 min-w-0" ref={ref}>
        <input
          type="text"
          dir="rtl"
          value={row.value}
          disabled={disabled}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label={`${label}: ${t(`fields.${field}`)}`}
          aria-invalid={missing || undefined}
          className={`w-full h-8 px-2 rounded border bg-white text-right font-arabic text-base focus:outline-none focus:border-app-accent
                      disabled:bg-app-surface-variant disabled:cursor-not-allowed
                      ${missing ? 'border-app-error' : 'border-app-border-medium'}`}
        />
        {completions.length > 0 && (
          <ul
            role="listbox"
            className="absolute z-20 top-full inset-x-0 mt-0.5 bg-white border border-app-border-medium rounded shadow-lg max-h-64 overflow-y-auto"
          >
            {completions.map((c, i) => (
              <li key={c.value} role="option" aria-selected={i === at}>
                <button
                  type="button"
                  tabIndex={-1}
                  // Before the input loses the focus.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(c.value);
                  }}
                  className={`w-full px-2 py-1 text-right hover:bg-app-row-hover ${i === at ? 'bg-app-surface-variant' : ''}`}
                >
                  <span dir="rtl" className="block font-arabic text-base text-app-text-primary truncate">{shown(c.value)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {status && (
        <span className={`flex-shrink-0 max-w-[100px] text-[11px] leading-tight ${missing ? 'text-app-error' : 'text-app-text-tertiary'}`} role="status">
          {status}
        </span>
      )}
    </div>
  );
}

interface WordFormInputsProps {
  api: SearchAPI;
  form: WordForm;
  onChange: (form: WordForm) => void;
  rootDisabled?: boolean;
  label: string;
  onTyped?: (field: WordField) => void;
}

/** The three rows of one form. */
export function WordFormInputs({ api, form, onChange, rootDisabled = false, label, onTyped }: WordFormInputsProps) {
  return (
    <div className="space-y-1.5">
      {WORD_FIELDS.map((field) => (
        <FormInput
          key={field}
          api={api}
          field={field}
          row={form[field]}
          onChange={(row) => onChange({ ...form, [field]: row })}
          disabled={field === 'root' && rootDisabled}
          label={label}
          onTyped={onTyped}
        />
      ))}
    </div>
  );
}
