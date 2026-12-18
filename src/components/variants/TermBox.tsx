import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchAPI } from '../../api';
import type { PassageSource, VariantTerm, WordField, WordForm } from '../../types/passage';
import { WORD_FIELDS } from '../../types/passage';
import { isMissing, knownCheck } from '../../hooks/useWordCheck';
import { MAX_SYNONYMS, bareRoot, describeTerm, emptyForm, hasRoot, isEdited, plainText, summarizeTerm, termColour } from '../../utils/passage';
import { WordFormInputs } from './WordFormInputs';

interface TermBoxProps {
  api: SearchAPI;
  term: VariantTerm;
  source: PassageSource;
  /** "Term 1", "Phrase 1". */
  label: string;
  /** Its place among the terms, which is its colour. */
  index: number;
  open: boolean;
  onToggle: () => void;
  onChange: (term: VariantTerm) => void;
  onRemove: () => void;
}

/** A synonym's rows, with the lemma and root looked up from whichever was typed. */
function SynonymBox({ api, form, label, onChange, onRemove }: { api: SearchAPI; form: WordForm; label: string; onChange: (f: WordForm) => void; onRemove: () => void }) {
  const { t } = useTranslation('variants');
  const lastTyped = useRef<WordField | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const from = lastTyped.current && form[lastTyped.current].value.trim() ? lastTyped.current : WORD_FIELDS.find((f) => form[f].value.trim());

  const fillIn = async () => {
    if (!from) return;
    const typed = form[from].value;
    try {
      const found = await api.fillWordForm(from, typed);
      const now = formRef.current;
      // The row was typed in again while this was looked up.
      if (now[from].value !== typed) return;
      const next = { ...now };
      for (const f of WORD_FIELDS) {
        if (f !== from) next[f] = { ...now[f], value: f === 'root' ? bareRoot(found.root ?? '') : found[f] ?? '' };
      }
      onChange(next);
    } catch (err) {
      console.warn('fill in failed:', err);
    }
  };

  return (
    <div className="ms-4 ps-3 border-s-2 border-app-border-medium space-y-1.5" data-testid="synonym">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-app-text-secondary">{label}</span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void fillIn()}
          disabled={!from}
          title={t('synonym.fillInTitle')}
          className="h-6 px-2 text-[11px] rounded border border-app-border-medium bg-white text-app-text-primary hover:bg-app-row-hover disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('synonym.fillIn')}
        </button>
        <RemoveButton label={t('synonym.remove', { label })} onClick={onRemove} />
      </div>
      <WordFormInputs api={api} form={form} onChange={onChange} label={label} onTyped={(f) => (lastTyped.current = f)} />
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className="w-6 h-6 flex items-center justify-center rounded flex-shrink-0 text-app-text-tertiary hover:bg-red-50 hover:text-red-500"
    >
      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

/** One term: a summary line, and behind it its rows and its synonyms. */
export function TermBox({ api, term, source, label, index, open, onToggle, onChange, onRemove }: TermBoxProps) {
  const { t } = useTranslation('variants');
  const edited = isEdited(term, source);
  // A ticked value the corpus does not have is said on the closed box too.
  const [, setChecked] = useState(0);
  const missing = [term.base, ...term.synonyms].some((f) =>
    WORD_FIELDS.some((k) => f[k].on && f[k].value.trim() !== '' && isMissing(knownCheck(api, k, f[k].value)))
  );
  const change = (next: VariantTerm) => {
    setChecked((n) => n + 1);
    onChange(next);
  };

  return (
    <div className="border border-app-border-light rounded-lg bg-white" data-testid="term-box">
      <div className="flex items-center gap-2 ps-2 pe-1 min-h-9">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 text-start py-1.5">
          <span className="flex-shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold" style={termColour(index)}>
            {label}
          </span>
          <span className="flex-1 min-w-0 truncate text-sm text-app-text-primary" title={plainText(describeTerm(term, t))}>
            {summarizeTerm(term, t)}
          </span>
          {missing && <span className="flex-shrink-0 text-[11px] text-app-error">{t('check.missing')}</span>}
          {edited && (
            <span className="flex-shrink-0 text-[11px] italic text-app-text-tertiary" title={t('term.editedTitle')}>
              {t('term.edited')}
            </span>
          )}
          <svg className={`w-3.5 h-3.5 flex-shrink-0 text-app-text-tertiary transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <label className="flex items-center gap-1 text-[11px] text-app-text-secondary cursor-pointer flex-shrink-0" title={t('term.requiredTitle')}>
          <input
            type="checkbox"
            checked={term.required}
            onChange={(e) => onChange({ ...term, required: e.target.checked })}
            aria-label={t('term.requiredLabel', { label })}
            className="w-3 h-3 rounded accent-app-accent"
          />
          {t('term.required')}
        </label>
        <RemoveButton label={t('term.remove', { label })} onClick={onRemove} />
      </div>
      {open && (
        <div className="px-3 pb-3 pt-1 space-y-3 border-t border-app-border-light">
          <WordFormInputs api={api} form={term.base} onChange={(base) => change({ ...term, base })} rootDisabled={!hasRoot(term, source)} label={label} />
          {term.synonyms.map((s, i) => (
            <SynonymBox
              key={i}
              api={api}
              form={s}
              label={t('synonym.label', { n: i + 1 })}
              onChange={(form) => change({ ...term, synonyms: term.synonyms.map((x, j) => (j === i ? form : x)) })}
              onRemove={() => onChange({ ...term, synonyms: term.synonyms.filter((_, j) => j !== i) })}
            />
          ))}
          {term.synonyms.length < MAX_SYNONYMS && (
            <button
              type="button"
              onClick={() => onChange({ ...term, synonyms: [...term.synonyms, emptyForm()] })}
              className="text-xs text-app-text-secondary hover:text-app-text-primary underline underline-offset-2"
            >
              {t('synonym.add')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
