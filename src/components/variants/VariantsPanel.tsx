import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchAPI } from '../../api';
import type { VariantsForm } from '../../types/passage';
import {
  MAX_DISTANCE,
  MAX_PASSAGE_WORDS,
  MAX_PHRASE_WORDS,
  MAX_TERMS,
  MIN_DISTANCE,
  MIN_TERMS,
  addTerm,
  describeForReading,
  neededTerms,
  plainText,
  termLabels,
  whyNotReady,
  withTerms,
} from '../../utils/passage';
import { ExperimentalBadge } from '../shared/ExperimentalBadge';
import { PassageWords } from './PassageWords';
import { TermBox } from './TermBox';

const HEADING = 'text-xs font-semibold text-app-text-secondary uppercase tracking-wide';
const LINK = 'text-app-text-secondary hover:text-app-text-primary underline underline-offset-2';
const SELECT = 'h-7 px-1 rounded border border-app-border-medium bg-white';

const choice = (chosen: boolean) =>
  chosen
    ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
    : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light';

/** The number of words. What is being typed is let be; only a number in range is taken up, and the box says it again on leaving. */
function DistanceInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { t } = useTranslation('variants');
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={MIN_DISTANCE}
      max={MAX_DISTANCE}
      value={typed ?? value}
      aria-label={t('settings.wordsLabel')}
      onChange={(e) => {
        setTyped(e.target.value);
        const n = Number(e.target.value);
        if (Number.isInteger(n) && n >= MIN_DISTANCE && n <= MAX_DISTANCE) onChange(n);
      }}
      onBlur={() => setTyped(null)}
      className="w-14 h-6 px-1 text-center rounded border border-app-border-medium bg-white focus:outline-none focus:border-app-accent"
    />
  );
}

interface VariantsPanelProps {
  api: SearchAPI;
  form: VariantsForm | null;
  onFormChange: (form: VariantsForm | null) => void;
  /** The one way a search starts. */
  onSearch: (form: VariantsForm) => void;
  /** Open the list of past Variants searches. */
  onRecent: () => void;
  onHelp: () => void;
  loading: boolean;
  showToast: (message: string) => void;
}

export function VariantsPanel(props: VariantsPanelProps) {
  return (
    <>
      <div className="flex-shrink-0">
        <ExperimentalBadge />
      </div>
      {props.form ? <VariantsBuilder {...props} form={props.form} /> : <VariantsEmpty {...props} />}
    </>
  );
}

/** No passage yet: what this is, and the way to what was searched before. */
function VariantsEmpty({ onRecent, onHelp }: VariantsPanelProps) {
  const { t } = useTranslation('variants');
  return (
    <div className="flex-1 overflow-y-auto min-h-0 space-y-4 text-sm text-app-text-secondary leading-relaxed" data-testid="variants-empty">
      <p>
        {t('empty.how')}{' '}
        <button type="button" onClick={onHelp} className={LINK}>
          {t('empty.help')}
        </button>
      </p>
      <button
        type="button"
        onClick={onRecent}
        className="w-full h-10 rounded-md border border-app-border-strong bg-white hover:bg-app-surface-variant text-sm font-medium text-app-text-primary transition-colors"
      >
        {t('empty.recent')}
      </button>
    </div>
  );
}

function VariantsBuilder({
  api,
  form,
  onFormChange,
  onSearch,
  onRecent,
  loading,
  showToast,
}: VariantsPanelProps & { form: VariantsForm }) {
  const { t } = useTranslation('variants');
  const [openTerms, setOpenTerms] = useState<ReadonlySet<number>>(new Set());
  const [copied, setCopied] = useState(false);
  const boxes = useRef<Map<number, HTMLDivElement>>(new Map());
  const labels = termLabels(form, t);
  const blocked = whyNotReady(form);
  const total = form.terms.length;
  const needed = neededTerms(form);
  const line = total > 0 ? describeForReading(form, t) : '';

  const toggle = (id: number, open?: boolean) =>
    setOpenTerms((was) => {
      const next = new Set(was);
      if (open ?? !was.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const choose = (from: number, to: number) => {
    const result = addTerm(form, from, to);
    if ('form' in result) onFormChange(result.form);
    else showToast(t(`passage.${result.refused}`, { n: result.refused === 'tooMany' ? MAX_TERMS : MAX_PHRASE_WORDS }));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainText(line));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('copy failed:', err);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-3" data-testid="variants-form">
      <div className="flex-1 overflow-y-auto min-h-0 space-y-3 pe-1">
        <div className="flex items-center justify-between">
          <span className={HEADING}>{t('passage.heading')}</span>
          <span className="flex items-center gap-3 text-xs text-app-text-tertiary">
            <button type="button" onClick={onRecent} title={t('empty.recent')} className="hover:text-app-text-primary transition-colors">
              {t('passage.recent')}
            </button>
            <button type="button" onClick={() => onFormChange(null)} className="h-6 px-2 text-xs font-medium rounded bg-red-50 text-red-600 hover:bg-red-100 transition-colors">
              {t('passage.clear')}
            </button>
          </span>
        </div>
        <PassageWords
          form={form}
          labels={labels}
          onChoose={choose}
          onOpenTerm={(id) => {
            toggle(id, true);
            boxes.current.get(id)?.scrollIntoView?.({ block: 'nearest' });
          }}
        />
        <p className="text-[11px] text-app-text-tertiary leading-snug">
          {t('passage.hint')}
          {form.source.words.length >= MAX_PASSAGE_WORDS && ` ${t('passage.cut', { n: MAX_PASSAGE_WORDS })}`}
        </p>

        {form.terms.map((term, i) => (
          <div
            key={term.id}
            ref={(el) => {
              if (el) boxes.current.set(term.id, el);
              else boxes.current.delete(term.id);
            }}
          >
            <TermBox
              api={api}
              term={term}
              source={form.source}
              label={labels[i]}
              index={i}
              open={openTerms.has(term.id)}
              onToggle={() => toggle(term.id)}
              onChange={(next) => onFormChange({ ...form, terms: form.terms.map((x) => (x.id === next.id ? next : x)) })}
              onRemove={() => onFormChange(withTerms(form, form.terms.filter((x) => x.id !== term.id)))}
            />
          </div>
        ))}

        {total >= MIN_TERMS && (
          <div className="space-y-2 pt-1 text-xs text-app-text-primary">
            <label className="flex items-center gap-2">
              {t('settings.atLeast')}
              <select
                value={needed}
                onChange={(e) => onFormChange({ ...form, minTerms: Number(e.target.value) >= total ? null : Number(e.target.value) })}
                aria-label={t('settings.atLeastLabel')}
                className={SELECT}
              >
                {Array.from({ length: total - 1 }, (_, i) => total - i).map((n) => (
                  <option key={n} value={n}>
                    {n === total ? t('settings.all', { n }) : n}
                  </option>
                ))}
              </select>
              {t('settings.ofTerms', { total })}
            </label>
            <div className="flex gap-1" role="radiogroup" aria-label={t('settings.distance')}>
              {/* All of it chooses this: the words, and the box, which also takes the number. */}
              <div
                title={t('settings.wordsTitle')}
                onClick={() => form.distance !== 'words' && onFormChange({ ...form, distance: 'words' })}
                className={`flex-[2] h-8 flex items-center justify-center gap-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${choice(form.distance === 'words')}`}
              >
                <button type="button" role="radio" aria-checked={form.distance === 'words'} className="h-full">
                  {t('settings.within')}
                </button>
                <DistanceInput key={form.id} value={form.words} onChange={(words) => onFormChange({ ...form, distance: 'words', words })} />
                <span>{t('settings.words')}</span>
              </div>
              <button
                type="button"
                role="radio"
                aria-checked={form.distance === 'page'}
                title={t('settings.pageTitle')}
                onClick={() => onFormChange({ ...form, distance: 'page' })}
                className={`flex-1 h-8 rounded text-xs font-medium transition-colors ${choice(form.distance === 'page')}`}
              >
                {t('settings.page')}
              </button>
            </div>
            <label className="flex items-center gap-2 cursor-pointer" title={t('settings.orderedTitle')}>
              <input
                type="checkbox"
                checked={form.ordered}
                onChange={(e) => onFormChange({ ...form, ordered: e.target.checked })}
                className="w-3.5 h-3.5 rounded accent-app-accent"
              />
              {t('settings.ordered')}
            </label>
            <label className="flex items-center gap-2">
              {t('settings.sort')}
              <select
                value={form.sort}
                onChange={(e) => onFormChange({ ...form, sort: e.target.value as VariantsForm['sort'] })}
                className={SELECT}
              >
                <option value="earliest">{t('settings.earliest')}</option>
                <option value="best">{t('settings.best')}</option>
              </select>
            </label>
          </div>
        )}

        {line && (
          <div className="rounded-lg bg-app-surface-variant p-2 space-y-1">
            <p dir="auto" className="text-xs text-app-text-primary break-words select-text" data-testid="query-line">
              {line}
            </p>
            <button type="button" onClick={() => void copy()} className={`text-[11px] ${LINK}`}>
              {copied ? t('logic.copied') : t('logic.copy')}
            </button>
          </div>
        )}
      </div>

      {blocked && (
        <p className="text-xs text-app-text-secondary flex-shrink-0" id="variants-blocked" role="status">
          {blocked.reason === 'twoTerms' ? t('search.needTwo') : t('search.emptyTerm', { label: labels[blocked.index] })}
        </p>
      )}
      <button
        type="button"
        onClick={() => onSearch(form)}
        disabled={loading || blocked !== null}
        aria-describedby={blocked ? 'variants-blocked' : undefined}
        className="w-full h-11 bg-app-brand hover:bg-app-brand-hover text-white rounded-md font-semibold text-sm
                   disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm flex-shrink-0"
      >
        {loading ? t('search.searching') : t('search.submit')}
      </button>
    </div>
  );
}
