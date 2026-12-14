import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookMetadata } from '../../types';
import {
  parseCitation,
  formatCitation,
  formatArabicCitation,
  stripCitationMarkup,
  citationWarningLabels,
  originalAuthorOf,
  type CitationStyle,
  type CitationForm,
} from '@kashshaf/shared';
import { paginationNotice } from '../../utils/pagination';

interface CitationBlockProps {
  book: BookMetadata;
  /** Volume label as printed; only relevant when withPageRef is true. */
  volume?: string;
  /** Page number as printed; only relevant when withPageRef is true. */
  page?: string;
  /**
   * Whether the consumer wants a vol/page reference appended. When this is
   * true and `book.paginated` is falsy, we render a warning and silently
   * suppress the vol/page reference (per spec: "still create the citation
   * but it should NOT include the vol and page number").
   */
  withPageRef?: boolean;
  /** Default style to render with. */
  defaultStyle?: CitationStyle;
}

export function CitationBlock({
  book,
  volume,
  page,
  withPageRef = false,
  defaultStyle = 'chicago',
}: CitationBlockProps) {
  const { t } = useTranslation('results');
  const [style, setStyle] = useState<CitationStyle>(defaultStyle);
  // From a page of the reader, the reference to that page; from a book alone, its entry in a bibliography.
  const [form, setForm] = useState<CitationForm>(withPageRef ? 'note' : 'bibliography');
  const [copied, setCopied] = useState(false);

  const citation = useMemo(() => parseCitation(book.citation_json), [book.citation_json]);
  // The citation as the source gave it in Arabic (5.0.0), shown beside the
  // romanized one and never in its place.
  const arabic = useMemo(() => parseCitation(book.citation_arabic), [book.citation_arabic]);

  // Suppress page reference when the underlying source doesn't have reliable
  // pagination matching the printed edition. We still render the citation,
  // just without vol/page.
  const isPaginated = book.paginated === true;
  const effectiveIncludePageRef = withPageRef && isPaginated;
  const showPaginationWarning = withPageRef && !isPaginated && form === 'note';

  const formattedHtml = useMemo(() => {
    if (!citation) return '';
    return formatCitation(citation, style, {
      form,
      volume,
      page,
      includePageRef: effectiveIncludePageRef,
    });
  }, [citation, style, form, volume, page, effectiveIncludePageRef]);

  // The Arabic record follows Arabic practice whatever the English style; it has the same two forms.
  const arabicHtml = useMemo(
    () => (arabic ? formatArabicCitation(arabic, { form, volume, page, includePageRef: effectiveIncludePageRef }) : ''),
    [arabic, form, volume, page, effectiveIncludePageRef]
  );
  const warnings = useMemo(() => (citation ? citationWarningLabels(citation.warnings) : []), [citation]);
  const originalAuthor = citation ? originalAuthorOf(citation) : null;

  if (!citation) {
    return (
      <div className="text-sm text-app-text-tertiary italic">
        {t('citation.unavailable')}
      </div>
    );
  }

  const handleCopy = async () => {
    const plain = stripCitationMarkup(formattedHtml);
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('Failed to copy citation:', err);
    }
  };

  return (
    <div className="space-y-3">
      {/* Style selector */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm text-app-text-tertiary font-medium">{t('citation.style')}</span>
        <div className="flex gap-1">
          <StyleButton
            label={t('citation.chicago')}
            active={style === 'chicago'}
            onClick={() => setStyle('chicago')}
          />
          <StyleButton
            label={t('citation.mla')}
            active={style === 'mla'}
            onClick={() => setStyle('mla')}
          />
        </div>
        {/* Which form: the entry for the list at the end, or the reference at the point of use.
            MLA cites in the text, not in footnotes, so its two are named differently. */}
        <div className="flex gap-1 ms-2">
          <StyleButton
            label={style === 'mla' ? t('citation.worksCited') : t('citation.bibliography')}
            active={form === 'bibliography'}
            onClick={() => setForm('bibliography')}
          />
          <StyleButton
            label={style === 'mla' ? t('citation.inText') : t('citation.footnote')}
            active={form === 'note'}
            onClick={() => setForm('note')}
          />
        </div>
        <button
          onClick={handleCopy}
          className="ms-auto px-3 py-1 text-xs font-medium rounded
                     border border-app-border-light text-app-text-secondary
                     hover:bg-app-surface-variant transition-colors"
        >
          {copied ? t('citation.copied') : t('citation.copy')}
        </button>
      </div>

      {/* Pagination warning when relevant */}
      {showPaginationWarning && (
        <div className="px-3 py-2 rounded-lg bg-yellow-50 border border-yellow-200 text-sm text-yellow-800">
          {paginationNotice(false, book.pagination_basis)} {t('citation.pageRefOmitted')}
        </div>
      )}

      {/* Rendered citation */}
      <div
        className="px-4 py-3 rounded-lg bg-app-surface-variant border border-app-border-light
                   text-base text-app-text-primary leading-relaxed"
        dir="auto"
        dangerouslySetInnerHTML={{ __html: formattedHtml }}
      />

      {/* A commentary, an abridgement or a translation: whose work it is built on */}
      {originalAuthor && (
        <div className="text-sm text-app-text-secondary" dir="auto">
          {t('citation.onWorkBy', { author: originalAuthor })}
        </div>
      )}

      {/* The citation in Arabic script, where the source gave one */}
      {arabicHtml && (
        <div
          className="px-4 py-3 rounded-lg border border-app-border-light
                     text-base text-app-text-secondary leading-relaxed font-arabic"
          dir="rtl"
          dangerouslySetInnerHTML={{ __html: arabicHtml }}
        />
      )}

      {/* The corpus's notes on this record: a sentence for each term, never the term */}
      {warnings.length > 0 && (
        <ul className="text-xs text-app-text-tertiary list-disc ps-5 space-y-0.5">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StyleButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1 text-xs font-medium rounded border transition-colors
        ${active
          ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline'
          : 'border-app-border-light text-app-text-secondary hover:bg-app-row-hover'
        }`}
    >
      {label}
    </button>
  );
}
