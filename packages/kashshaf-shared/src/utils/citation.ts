/**
 * Citation formatting for MLA and Chicago bibliographic styles.
 *
 * Source data is the `citation_json` column on each book in metadata.db. The
 * structure is fixed (see CitationData below) but most fields are optional, so
 * formatters skip whatever's missing. Volume/page are passed in separately
 * from the reader since they reflect what the user is currently looking at,
 * not metadata about the book.
 */

export type CitationStyle = 'mla' | 'chicago';

export interface CitationData {
  title: string;
  /** The short form of each author's name (al-Jāḥiẓ). */
  authors: string[];
  /** The full form, for a bibliography entry (corpus 5.0.0); empty where the corpus gives none. */
  authors_full: string[];
  /** The author of the work this one is built on: a commentary, an abridgement, a translation (5.0.0). */
  original_author: string | null;
  original_author_full: string | null;
  editors: string[];
  translators: string[];
  arrangers: string[];
  place: string | null;
  publisher: string | null;
  date: string | null;
  edition: string | null;
  volumes: string | null;
  warnings: string[];
}

export interface CitationOptions {
  /** Volume label as printed (e.g. "1", "الجزء الأول"). */
  volume?: string;
  /** Page number as printed (e.g. "23", "أ"). */
  page?: string;
  /** Whether to append the vol/page reference to the citation. */
  includePageRef?: boolean;
}

export function parseCitation(jsonStr?: string | null): CitationData | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      authors: Array.isArray(parsed.authors) ? parsed.authors.filter((x: unknown) => typeof x === 'string') : [],
      authors_full: Array.isArray(parsed.authors_full) ? parsed.authors_full.filter((x: unknown) => typeof x === 'string') : [],
      original_author: typeof parsed.original_author === 'string' ? parsed.original_author : null,
      original_author_full: typeof parsed.original_author_full === 'string' ? parsed.original_author_full : null,
      editors: Array.isArray(parsed.editors) ? parsed.editors.filter((x: unknown) => typeof x === 'string') : [],
      translators: Array.isArray(parsed.translators) ? parsed.translators.filter((x: unknown) => typeof x === 'string') : [],
      arrangers: Array.isArray(parsed.arrangers) ? parsed.arrangers.filter((x: unknown) => typeof x === 'string') : [],
      place: typeof parsed.place === 'string' ? parsed.place : null,
      publisher: typeof parsed.publisher === 'string' ? parsed.publisher : null,
      date: typeof parsed.date === 'string' ? parsed.date : null,
      edition: typeof parsed.edition === 'string' ? parsed.edition : null,
      volumes: typeof parsed.volumes === 'string' ? parsed.volumes : null,
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings.filter((x: unknown) => typeof x === 'string') : [],
    };
  } catch {
    return null;
  }
}

/** Join non-empty parts with a separator, ignoring null/undefined/empty strings. */
function joinClean(parts: (string | null | undefined)[], sep: string): string {
  return parts.filter((p): p is string => !!p && p.length > 0).join(sep);
}

/** Append a period to a value unless it already ends with terminal punctuation
 *  (handles inputs like "2nd ed." that include their own trailing period). */
function withTerminalPeriod(value: string): string {
  const trimmed = value.trimEnd();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Format as Chicago bibliographic-style citation.
 *
 * Example output:
 *   al-Muḥāsibī, al-Ḥārith. *Al-tawahhum*. Aleppo: Maktabat al-Turāth al-Islāmī.
 *   Vol. 1, p. 23.
 */
export function formatChicago(c: CitationData, opts: CitationOptions = {}): string {
  const parts: string[] = [];

  const authors = bibliographyAuthors(c);
  if (authors.length > 0) {
    parts.push(withTerminalPeriod(list(authors)));
  }

  // Title in italics (HTML-safe; rendered with dangerouslySetInnerHTML or by
  // the consumer splitting on <em>). We keep the markup explicit so the
  // formatter has a single output that both copy-paste and rendered display
  // can use.
  parts.push(`<em>${escapeHtml(c.title)}</em>.`);

  if (c.editors.length > 0) {
    parts.push(`Edited by ${list(c.editors)}.`);
  }
  if (c.translators.length > 0) {
    parts.push(`Translated by ${list(c.translators)}.`);
  }
  if (c.arrangers.length > 0) {
    parts.push(`Arranged by ${list(c.arrangers)}.`);
  }
  if (c.edition) {
    parts.push(withTerminalPeriod(escapeHtml(c.edition)));
  }

  // Place: Publisher, Date.
  const pub = joinClean(
    [c.place, c.publisher ? `${c.place ? ': ' : ''}${c.publisher}` : null, c.date ? `${(c.place || c.publisher) ? ', ' : ''}${c.date}` : null],
    ''
  );
  if (pub) parts.push(withTerminalPeriod(escapeHtml(pub)));

  if (opts.includePageRef) {
    if (opts.volume && opts.page) {
      parts.push(`Vol. ${escapeHtml(opts.volume)}, p. ${escapeHtml(opts.page)}.`);
    } else if (opts.page) {
      parts.push(`P. ${escapeHtml(opts.page)}.`);
    }
  }

  return parts.join(' ');
}

/**
 * Format as MLA-style citation.
 *
 * Example output:
 *   al-Muḥāsibī, al-Ḥārith. *Al-tawahhum*. Maktabat al-Turāth al-Islāmī. Vol. 1, p. 23.
 */
export function formatMLA(c: CitationData, opts: CitationOptions = {}): string {
  const parts: string[] = [];

  const authors = bibliographyAuthors(c);
  if (authors.length > 0) {
    parts.push(withTerminalPeriod(list(authors)));
  }

  // Title in italics, comma if more follows, period if not.
  const hasMore =
    c.editors.length > 0 ||
    c.translators.length > 0 ||
    c.arrangers.length > 0 ||
    !!c.edition ||
    !!c.publisher ||
    !!c.date;
  parts.push(`<em>${escapeHtml(c.title)}</em>${hasMore ? ',' : '.'}`);

  const middle: string[] = [];
  if (c.editors.length > 0) middle.push(`edited by ${list(c.editors)}`);
  if (c.translators.length > 0) middle.push(`translated by ${list(c.translators)}`);
  if (c.arrangers.length > 0) middle.push(`arranged by ${list(c.arrangers)}`);
  if (c.edition) middle.push(escapeHtml(c.edition));
  if (c.publisher) middle.push(escapeHtml(c.publisher));
  if (c.date) middle.push(escapeHtml(c.date));
  if (middle.length > 0) parts.push(withTerminalPeriod(middle.join(', ')));

  if (opts.includePageRef) {
    if (opts.volume && opts.page) {
      parts.push(`Vol. ${escapeHtml(opts.volume)}, p. ${escapeHtml(opts.page)}.`);
    } else if (opts.page) {
      parts.push(`P. ${escapeHtml(opts.page)}.`);
    }
  }

  return parts.join(' ');
}

export function formatCitation(
  c: CitationData,
  style: CitationStyle,
  opts: CitationOptions = {}
): string {
  return style === 'mla' ? formatMLA(c, opts) : formatChicago(c, opts);
}

/** The formatted citation as plain text, for copying: without the <em> tags, and with what was escaped for HTML restored. */
export function stripCitationMarkup(html: string): string {
  return html
    .replace(/<\/?em>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/**
 * Everything the corpus supplies is text, never markup: a name or an
 * imprint goes into the citation's HTML escaped. The only tags in a
 * formatted citation are the <em> the formatter puts round the title.
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Names joined for a citation, each escaped. */
function list(names: string[]): string {
  return names.map(escapeHtml).join(', ');
}

/** A bibliography entry names its authors in full where the corpus has the full form (5.0.0), else as given. */
function bibliographyAuthors(c: CitationData): string[] {
  return c.authors_full.length > 0 ? c.authors_full : c.authors;
}

/** The author of the base work, in full where known; `null` for a work that stands on its own. */
export function originalAuthorOf(c: CitationData): string | null {
  return c.original_author_full || c.original_author || null;
}

// ------------------------------------------------------------- warnings ---

/**
 * `citation_json.warnings` is a fixed vocabulary from corpus 5.0.0. The app
 * shows a sentence for each term, never the term itself.
 */
export const CITATION_WARNING_LABELS: Record<string, string> = {
  title_variant: 'The title is given differently in other sources.',
  author_variant: "The author's name is given differently in other sources.",
  death_date_conflict: "Sources disagree on the author's death date.",
  death_date_unknown: "The author's death date is not known.",
  death_date_estimated: "The author's death date is an estimate.",
  uncertain_romanization: 'The romanization of a name or the title is uncertain.',
  transliteration_source_conflict: 'Sources romanize a name or the title differently.',
  composite_work: 'This text combines more than one work.',
  manuscript: 'The text is from a manuscript, not a printed edition.',
  digital_source_note: 'The digital source adds a note about this text; see its record.',
  imprint_uncertain: 'The place, publisher or date of the edition is uncertain.',
  missing_publisher: 'The source names no publisher.',
  attributed_work: 'The work is attributed to this author.',
  possible_misattribution: 'The attribution to this author may be mistaken.',
  contributor_uncertain: 'An editor or other contributor is uncertain.',
  metadata_conflict: 'The sources disagree on details of this record.',
  partial_text: 'The text is incomplete: part of the work only.',
  thesis_or_unpublished: 'A thesis or an unpublished work.',
  anonymous: 'The author is not known.',
  collective: 'The work of several hands, or of an institution.',
  cross_id_link: 'The same person appears under more than one identifier in the sources.',
  not_romanized: 'This citation is not romanized.',
};

/**
 * What to show for one warning. A term of the vocabulary gets its
 * sentence; a term this app does not know yet is shown as words; anything
 * else is the free text of a corpus before 5.0.0 and is shown as it is.
 */
export function citationWarningLabel(warning: string): string {
  const term = warning.trim();
  const key = term.toLowerCase().replace(/\s+/g, '_');
  if (CITATION_WARNING_LABELS[key]) return CITATION_WARNING_LABELS[key];
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(term)) {
    const words = term.replace(/_/g, ' ');
    return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
  }
  return term;
}

/** The labels of a citation's warnings, each once, in the order given. */
export function citationWarningLabels(warnings: string[]): string[] {
  return [...new Set(warnings.map(citationWarningLabel).filter((w) => w.length > 0))];
}

/** The death date behind this citation is an estimate (`death_date_estimated`). */
export function deathDateEstimated(c: CitationData | null): boolean {
  return !!c && c.warnings.includes('death_date_estimated');
}
