import i18next from 'i18next';
/**
 * Citation formatting: Chicago (18th ed.) and MLA (9th ed.), each as a
 * bibliography entry and as the reference at the point of use, and the
 * source's Arabic record in Arabic bibliographic form.
 *
 * Source data is the `citation_json` column on each book in metadata.db. The
 * structure is fixed (see CitationData below) but most fields are optional, so
 * formatters skip whatever's missing. Volume/page are passed in separately
 * from the reader since they reflect what the user is currently looking at,
 * not metadata about the book.
 */

export type CitationStyle = 'mla' | 'chicago';
/** The entry in the list of works at the end, or the reference at the point of use: Chicago's footnote, MLA's parenthetical citation. */
export type CitationForm = 'bibliography' | 'note';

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
  /** Whether to give the vol/page reference. Only the `note` form carries one: a bibliography entry stands for the whole work. */
  includePageRef?: boolean;
  /** Which form to write; the bibliography entry where not said. */
  form?: CitationForm;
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

/** An edition statement worth printing: the corpus sometimes holds a bare dash. */
function editionOf(c: CitationData): string | null {
  const e = c.edition?.trim() ?? '';
  return /[\p{L}\p{N}]/u.test(e) ? e : null;
}

/** "4 vols." for a set of more than one volume; nothing for a single volume or an unknown count. */
function volumesOf(c: CitationData): string | null {
  const n = Number.parseInt(c.volumes ?? '', 10);
  return Number.isFinite(n) && n > 1 ? `${n} vols.` : null;
}

/**
 * Whether the edition is from before 1900, the line both styles draw: from
 * 1900 on, neither names the place of publication (Chicago 18th ed., MLA 9th
 * ed.). The corpus gives a date as a Gregorian year, a Hijri one, a solar
 * Hijri one ("1387 Sh"), or two of them together ("1403/1983"). A year under
 * 1500 cannot be a printed edition's Gregorian year, so it is read as Hijri.
 * `null` where there is no year to go by.
 */
export function publishedBefore1900(date: string | null): boolean | null {
  if (!date) return null;
  let latest: number | null = null;
  for (const m of date.matchAll(/(\d{3,4})(\s*Sh\b)?/g)) {
    const n = Number(m[1]);
    const gregorian = m[2] ? n + 621 : n >= 1500 ? n : Math.round(n * 0.970224 + 621.5);
    if (latest === null || gregorian > latest) latest = gregorian;
  }
  return latest === null ? null : latest < 1900;
}

/** Names in running order: "A", "A and B", "A, B, and C". */
function andList(names: string[]): string {
  const n = names.map(escapeHtml);
  if (n.length <= 1) return n.join('');
  if (n.length === 2) return `${n[0]} and ${n[1]}`;
  return `${n.slice(0, -1).join(', ')}, and ${n[n.length - 1]}`;
}

/** Where in the work: Chicago's "2:345", or "vol. …, 345" for a volume label that is not a number. */
function chicagoLocator(opts: CitationOptions): string | null {
  if (!opts.includePageRef || !opts.page) return null;
  const page = escapeHtml(opts.page);
  if (!opts.volume) return page;
  const volume = escapeHtml(opts.volume);
  return /^\d+$/.test(opts.volume) ? `${volume}:${page}` : `vol. ${volume}, ${page}`;
}

/** Chicago's facts of publication: the place only for an edition before 1900 or of unknown date; "n.d." for no date. */
function chicagoImprint(c: CitationData): string {
  const withPlace = c.place && publishedBefore1900(c.date) !== false;
  const house = withPlace ? joinClean([c.place, c.publisher], ': ') : c.publisher ?? '';
  if (!house && !c.date) return '';
  return escapeHtml(joinClean([house, c.date ?? 'n.d.'], ', '));
}

/**
 * Chicago, 18th edition (2024), notes and bibliography.
 *
 * Bibliography entry:
 *   ʿAmr b. Baḥr al-Jāḥiẓ. *Al-Bayān wa-l-tabyīn*. Edited by ʿAbd al-Salām
 *   Hārūn. 7th ed. 4 vols. Maktabat al-Khānjī, 1998.
 * Footnote, which is where the volume and page go:
 *   al-Jāḥiẓ, *Al-Bayān wa-l-tabyīn*, ed. ʿAbd al-Salām Hārūn, 7th ed.
 *   (Maktabat al-Khānjī, 1998), 2:15.
 */
export function formatChicago(c: CitationData, opts: CitationOptions = {}): string {
  const title = `<em>${escapeHtml(c.title)}</em>`;
  const edition = editionOf(c);
  const imprint = chicagoImprint(c);

  if (opts.form === 'note') {
    const lead = [
      andList(c.authors.length > 0 ? c.authors : c.authors_full),
      title,
      c.editors.length > 0 ? `ed. ${andList(c.editors)}` : null,
      c.translators.length > 0 ? `trans. ${andList(c.translators)}` : null,
      c.arrangers.length > 0 ? `arranged by ${andList(c.arrangers)}` : null,
      edition ? escapeHtml(edition) : null,
    ];
    const body = joinClean(lead, ', ') + (imprint ? ` (${imprint})` : '');
    return withTerminalPeriod(joinClean([body, chicagoLocator(opts)], ', '));
  }

  const parts: string[] = [];
  const authors = bibliographyAuthors(c);
  if (authors.length > 0) parts.push(withTerminalPeriod(andList(authors)));
  parts.push(`${title}.`);
  if (c.editors.length > 0) parts.push(`Edited by ${andList(c.editors)}.`);
  if (c.translators.length > 0) parts.push(`Translated by ${andList(c.translators)}.`);
  if (c.arrangers.length > 0) parts.push(`Arranged by ${andList(c.arrangers)}.`);
  if (edition) parts.push(withTerminalPeriod(escapeHtml(edition)));
  const volumes = volumesOf(c);
  if (volumes) parts.push(volumes);
  if (imprint) parts.push(withTerminalPeriod(imprint));
  return parts.join(' ');
}

/**
 * MLA, 9th edition (2021).
 *
 * Works-cited entry:
 *   ʿAmr b. Baḥr al-Jāḥiẓ. *Al-Bayān wa-l-tabyīn*. Edited by ʿAbd al-Salām
 *   Hārūn, 7th ed., Maktabat al-Khānjī, 1998. 4 vols.
 * MLA cites in the text, not in footnotes; the `note` form is that
 * parenthetical citation, which is where the volume and page go:
 *   (al-Jāḥiẓ 2: 15)
 */
export function formatMLA(c: CitationData, opts: CitationOptions = {}): string {
  const title = `<em>${escapeHtml(c.title)}</em>`;

  if (opts.form === 'note') {
    const names = c.authors.length > 0 ? c.authors : c.authors_full;
    const who =
      names.length === 0 ? title
      : names.length <= 2 ? andList(names)
      : `${escapeHtml(names[0])} et al.`;
    let where = '';
    if (opts.includePageRef && opts.page) {
      const page = escapeHtml(opts.page);
      where = !opts.volume ? page
        : /^\d+$/.test(opts.volume) ? `${escapeHtml(opts.volume)}: ${page}`
        : `vol. ${escapeHtml(opts.volume)}, ${page}`;
    }
    return `(${joinClean([who, where], ' ')})`;
  }

  const parts: string[] = [];
  const authors = bibliographyAuthors(c);
  if (authors.length > 0) {
    const a = authors.map(escapeHtml);
    parts.push(withTerminalPeriod(a.length === 1 ? a[0] : a.length === 2 ? `${a[0]}, and ${a[1]}` : `${a[0]}, et al.`));
  }
  parts.push(`${title}.`);

  // What follows the title is one run of commas, its first word capitalized.
  const edition = editionOf(c);
  const run = joinClean(
    [
      c.editors.length > 0 ? `edited by ${andList(c.editors)}` : null,
      c.translators.length > 0 ? `translated by ${andList(c.translators)}` : null,
      c.arrangers.length > 0 ? `arranged by ${andList(c.arrangers)}` : null,
      edition ? escapeHtml(edition) : null,
      // The city only for an edition before 1900.
      c.place && publishedBefore1900(c.date) === true ? escapeHtml(c.place) : null,
      c.publisher ? escapeHtml(c.publisher) : null,
      c.date ? escapeHtml(c.date) : null,
    ],
    ', '
  );
  if (run) parts.push(withTerminalPeriod(run.charAt(0).toUpperCase() + run.slice(1)));
  const volumes = volumesOf(c);
  if (volumes) parts.push(volumes);
  return parts.join(' ');
}

export function formatCitation(
  c: CitationData,
  style: CitationStyle,
  opts: CitationOptions = {}
): string {
  return style === 'mla' ? formatMLA(c, opts) : formatChicago(c, opts);
}

// ---------------------------------------------------------------- Arabic ---

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Western digits as the Arabic-Indic ones an Arabic citation is set in. */
export function toArabicDigits(s: string): string {
  return s.replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);
}

/**
 * A date as an Arabic citation writes it: the eras by their Arabic marks
 * (هـ، ش، م) and the digits Arabic-Indic. A Hijri year beside a Gregorian
 * one, marked or not ("1422 AH / 2001", "1403/1983"), gets both marks.
 */
export function arabicDate(date: string): string {
  let d = date.trim();
  const pair = /^(\d{3,4})\s*(?:AH|هـ)?\s*\/\s*(\d{4})\s*(?:CE|AD|م)?$/i.exec(d);
  if (pair && Number(pair[2]) >= 1500) {
    d = `${pair[1]} هـ / ${pair[2]} م`;
  } else {
    d = d.replace(/\bAH\b/gi, 'هـ').replace(/\bSh\b/g, 'ش').replace(/\b(?:CE|AD)\b/gi, 'م');
  }
  return toArabicDigits(d);
}

/** Arabic names in running order: «أ»، «أ وب»، «أ، ب وج». */
function arabicList(names: string[]): string {
  const n = names.map(escapeHtml);
  if (n.length <= 1) return n.join('');
  return `${n.slice(0, -1).join('، ')} و${n[n.length - 1]}`;
}

/**
 * The citation in Arabic, for the record the source gives in Arabic script
 * (`citation_arabic`). It follows Arabic bibliographic practice, not an
 * English style sheet: the roles in Arabic (تحقيق، ترجمة، ترتيب), the
 * Arabic comma, Arabic-Indic digits, the place always given, and no italics,
 * which Arabic type does not have.
 *
 * Bibliography entry:
 *   سليم بن قيس الهلالي. كتاب سليم بن قيس. تحقيق: محمد باقر الأنصاري.
 *   الطبعة الأولى. قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م.
 * Footnote:
 *   سليم بن قيس الهلالي، كتاب سليم بن قيس، تحقيق: محمد باقر الأنصاري،
 *   الطبعة الأولى (قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م)، ج ٢، ص ١٥.
 */
export function formatArabicCitation(c: CitationData, opts: CitationOptions = {}): string {
  const authors = arabicList(c.authors.length > 0 ? c.authors : c.authors_full);
  const title = escapeHtml(c.title);
  const rawEdition = editionOf(c);
  // «الأولى» is the edition's number alone: it reads as «الطبعة الأولى».
  const edition = rawEdition
    ? escapeHtml(toArabicDigits(/^ال(?!طبعة)/.test(rawEdition) ? `الطبعة ${rawEdition}` : rawEdition))
    : null;
  const roles = [
    c.editors.length > 0 ? `تحقيق: ${arabicList(c.editors)}` : null,
    c.translators.length > 0 ? `ترجمة: ${arabicList(c.translators)}` : null,
    c.arrangers.length > 0 ? `ترتيب: ${arabicList(c.arrangers)}` : null,
    edition,
  ];
  const house = escapeHtml(joinClean([c.place, c.publisher], ': '));
  const imprint = joinClean([house, c.date ? escapeHtml(arabicDate(c.date)) : null], '، ');

  if (opts.form === 'note') {
    const body = joinClean([authors, title, ...roles], '، ') + (imprint ? ` (${imprint})` : '');
    let where: string | null = null;
    if (opts.includePageRef && opts.page) {
      const page = `ص ${escapeHtml(toArabicDigits(opts.page))}`;
      where = opts.volume ? `ج ${escapeHtml(toArabicDigits(opts.volume))}، ${page}` : page;
    }
    return withTerminalPeriod(joinClean([body, where], '، '));
  }

  return joinClean([authors, title, ...roles, imprint], '. ').replace(/([^.])$/, '$1.');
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

/** A bibliography entry names its authors by the short form, like every other; the full form only where the corpus has no short one. */
function bibliographyAuthors(c: CitationData): string[] {
  return c.authors.length > 0 ? c.authors : c.authors_full;
}

/** The author of the base work, by the short form where known; `null` for a work that stands on its own. */
export function originalAuthorOf(c: CitationData): string | null {
  return c.original_author || c.original_author_full || null;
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
  if (CITATION_WARNING_LABELS[key]) {
    // The sentence in the interface language; the English above is the
    // source text and the fallback.
    return i18next.t(`citationWarnings.${key}` as 'citationWarnings.title_variant', {
      ns: 'shared',
      defaultValue: CITATION_WARNING_LABELS[key],
    });
  }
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
