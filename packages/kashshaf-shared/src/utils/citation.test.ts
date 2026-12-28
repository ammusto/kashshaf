import { describe, it, expect } from 'vitest';
import {
  citationWarningLabel,
  citationWarningLabels,
  deathDateEstimated,
  arabicDate,
  formatArabicCitation,
  formatChicago,
  formatMLA,
  publishedBefore1900,
  originalAuthorOf,
  parseCitation,
  stripCitationMarkup,
} from './citation';

/**
 * Corpus 5.0.0's citations: the short author names in every form, a fixed
 * vocabulary of warnings shown as sentences, and nothing from the corpus
 * reaching the page as markup.
 */

const json = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: 'Al-Bayān wa-l-tabyīn',
    authors: ['al-Jāḥiẓ'],
    authors_full: ['ʿAmr b. Baḥr al-Jāḥiẓ'],
    editors: ['ʿAbd al-Salām Hārūn'],
    translators: [],
    arrangers: [],
    place: 'Cairo',
    publisher: 'Maktabat al-Khānjī',
    date: '1418/1998',
    edition: '7th ed.',
    volumes: '4',
    warnings: ['title_variant'],
    ...extra,
  });

describe('parseCitation', () => {
  it('reads the 5.0.0 keys and does without them in an older row', () => {
    const now = parseCitation(json({ original_author: 'Arisṭū', original_author_full: 'Arisṭūṭālīs' }))!;
    expect(now.authors_full).toEqual(['ʿAmr b. Baḥr al-Jāḥiẓ']);
    expect(originalAuthorOf(now)).toBe('Arisṭū');
    expect(originalAuthorOf(parseCitation(json({ original_author_full: 'Arisṭūṭālīs' }))!)).toBe('Arisṭūṭālīs');
    const old = parseCitation(JSON.stringify({ title: 'x', authors: ['a'] }))!;
    expect(old.authors_full).toEqual([]);
    expect(originalAuthorOf(old)).toBeNull();
    expect(parseCitation(null)).toBeNull();
    expect(parseCitation('not json')).toBeNull();
  });
});

describe('the formatted citation', () => {
  it('names the authors by the short form, and in full only where the corpus has no short one', () => {
    const c = parseCitation(json())!;
    // Chicago 18th ed.: no place of publication for an edition from 1900 on.
    expect(formatChicago(c)).toBe(
      'al-Jāḥiẓ. <em>Al-Bayān wa-l-tabyīn</em>. Edited by ʿAbd al-Salām Hārūn. 7th ed. 4 vols. Maktabat al-Khānjī, 1418/1998.'
    );
    // MLA 9th ed.: a period after the title, then one run of commas.
    expect(formatMLA(c)).toBe(
      'al-Jāḥiẓ. <em>Al-Bayān wa-l-tabyīn</em>. Edited by ʿAbd al-Salām Hārūn, 7th ed., Maktabat al-Khānjī, 1418/1998. 4 vols.'
    );
    expect(formatChicago(parseCitation(json({ authors: [] }))!)).toMatch(/^ʿAmr b\. Baḥr al-Jāḥiẓ\. /);
  });

  it('writes the Chicago footnote with the short name, abbreviated roles, and the facts of publication in parentheses', () => {
    const c = parseCitation(json({ translators: ['T. One', 'T. Two'] }))!;
    expect(formatChicago(c, { form: 'note', volume: '2', page: '15', includePageRef: true })).toBe(
      'al-Jāḥiẓ, <em>Al-Bayān wa-l-tabyīn</em>, ed. ʿAbd al-Salām Hārūn, trans. T. One and T. Two, 7th ed. (Maktabat al-Khānjī, 1418/1998), 2:15.'
    );
    // One volume, or a book whose pages are not an edition's: the page alone, or nothing.
    expect(formatChicago(c, { form: 'note', page: '15', includePageRef: true })).toMatch(/1998\), 15\.$/);
    expect(formatChicago(c, { form: 'note', volume: '2', page: '15' })).toMatch(/1998\)\.$/);
    // A volume label that is not a number is not run into the page.
    expect(formatChicago(c, { form: 'note', volume: 'muqaddimah', page: '15', includePageRef: true })).toMatch(/, vol\. muqaddimah, 15\.$/);
  });

  it('writes MLA at the point of use as its parenthetical citation', () => {
    const c = parseCitation(json())!;
    expect(formatMLA(c, { form: 'note', volume: '2', page: '15', includePageRef: true })).toBe('(al-Jāḥiẓ 2: 15)');
    expect(formatMLA(c, { form: 'note', page: '15', includePageRef: true })).toBe('(al-Jāḥiẓ 15)');
    expect(formatMLA(c, { form: 'note' })).toBe('(al-Jāḥiẓ)');
    const three = parseCitation(json({ authors: ['A', 'B', 'C'], authors_full: [] }))!;
    expect(formatMLA(three, { form: 'note', page: '3', includePageRef: true })).toBe('(A et al. 3)');
    expect(formatMLA(three)).toMatch(/^A, et al\. /);
    expect(formatChicago(three)).toMatch(/^A, B, and C\. /);
  });

  it('gives the volume and page in the note alone: a bibliography entry stands for the whole work', () => {
    const c = parseCitation(json())!;
    const opts = { volume: '2', page: '15', includePageRef: true };
    expect(formatChicago(c, opts)).toBe(formatChicago(c));
    expect(formatMLA(c, opts)).toBe(formatMLA(c));
  });

  it('names the place only for an edition before 1900, or in Chicago where the date is not known', () => {
    expect(publishedBefore1900('1403/1983')).toBe(false);
    expect(publishedBefore1900('1413')).toBe(false); // Hijri: 1992
    expect(publishedBefore1900('1387 Sh')).toBe(false); // solar Hijri: 2008
    expect(publishedBefore1900('1299')).toBe(true); // Hijri: 1882
    expect(publishedBefore1900('1881')).toBe(true);
    expect(publishedBefore1900(null)).toBeNull();
    const old = parseCitation(json({ date: '1299', edition: null, volumes: null, editors: [] }))!;
    expect(formatChicago(old)).toMatch(/<\/em>\. Cairo: Maktabat al-Khānjī, 1299\.$/);
    expect(formatMLA(old)).toMatch(/<\/em>\. Cairo, Maktabat al-Khānjī, 1299\.$/);
    const undated = parseCitation(json({ date: null, edition: '-', volumes: null, editors: [] }))!;
    expect(formatChicago(undated)).toMatch(/<\/em>\. Cairo: Maktabat al-Khānjī, n\.d\.$/);
    expect(formatMLA(undated)).toMatch(/<\/em>\. Maktabat al-Khānjī\.$/);
  });

  it('writes the Arabic record in Arabic: its roles, its comma, its digits, no italics', () => {
    const ar = parseCitation(
      JSON.stringify({
        title: 'كتاب سليم بن قيس الهلالي',
        authors: ['سليم بن قيس الهلالي'],
        editors: ['محمد باقر الأنصاري'],
        translators: ['فلان', 'علان'],
        place: 'قم',
        publisher: 'دليل ما',
        date: '1422 AH / 2001',
        edition: 'الأولى',
      })
    )!;
    expect(formatArabicCitation(ar)).toBe(
      'سليم بن قيس الهلالي. كتاب سليم بن قيس الهلالي. تحقيق: محمد باقر الأنصاري. ترجمة: فلان وعلان. الطبعة الأولى. قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م.'
    );
    expect(formatArabicCitation(ar, { form: 'note', volume: '2', page: '15', includePageRef: true })).toBe(
      'سليم بن قيس الهلالي، كتاب سليم بن قيس الهلالي، تحقيق: محمد باقر الأنصاري، ترجمة: فلان وعلان، الطبعة الأولى (قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م)، ج ٢، ص ١٥.'
    );
    for (const html of [formatArabicCitation(ar), formatArabicCitation(ar, { form: 'note' })]) {
      expect(html).not.toMatch(/[A-Za-z0-9<>]/);
    }
    expect(arabicDate('1429 AH')).toBe('١٤٢٩ هـ');
    expect(arabicDate('1403/1983')).toBe('١٤٠٣ هـ / ١٩٨٣ م');
    expect(arabicDate('1387 Sh')).toBe('١٣٨٧ ش');
    expect(arabicDate('1413')).toBe('١٤١٣');
  });

  it('lets nothing from the corpus through as markup', () => {
    const c = parseCitation(
      json({
        title: 'A <b>title</b>',
        authors: ['<img src=x onerror=alert(1)>'],
        authors_full: [],
        editors: ['<script>x</script>'],
        translators: ['T & "Co"'],
        arrangers: ['<i>a</i>'],
        place: '<p>',
        publisher: 'Dār <u>al-Fikr</u>',
        date: '<1400>',
        edition: '<s>2nd</s>',
      })
    )!;
    const at = { volume: '<v>', page: '<p>', includePageRef: true };
    for (const html of [
      formatChicago(c, at),
      formatMLA(c, at),
      formatChicago(c, { ...at, form: 'note' }),
      formatArabicCitation(c, { ...at, form: 'note' }),
    ]) {
      // The only tags are the formatter's own <em> round the title.
      expect(html.replace(/<\/?em>/g, '')).not.toMatch(/[<>]/);
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('Dār &lt;u&gt;al-Fikr&lt;/u&gt;');
    }
    const inText = formatMLA(c, { ...at, form: 'note' });
    expect(inText).not.toMatch(/[<>]/);
    expect(inText).toContain('&lt;v&gt;');
  });

  it('copies as the plain text it stands for', () => {
    const c = parseCitation(json({ authors_full: [], authors: ['Ṭ & Sons <eds>'], publisher: 'A "B"' }))!;
    const plain = stripCitationMarkup(formatChicago(c));
    expect(plain).toContain('Ṭ & Sons <eds>.');
    expect(plain).toContain('A "B"');
    expect(plain).not.toMatch(/&amp;|&lt;|&gt;|&quot;|<em>/);
    // An ampersand that was text stays one: "&lt;" typed by a cataloguer is not turned into "<".
    expect(stripCitationMarkup(formatChicago(parseCitation(json({ publisher: 'a &lt; b' }))!))).toContain('a &lt; b');
  });
});

describe('the warnings', () => {
  it('are shown as a sentence for each term of the vocabulary, never the term', () => {
    expect(citationWarningLabel('title_variant')).toBe('The title is given differently in other sources.');
    expect(citationWarningLabel('death_date_estimated')).toBe("The author's death date is an estimate.");
    for (const term of [
      'title_variant', 'author_variant', 'death_date_conflict', 'uncertain_romanization', 'composite_work', 'manuscript',
      'digital_source_note', 'imprint_uncertain', 'attributed_work', 'transliteration_source_conflict',
      'contributor_uncertain', 'death_date_unknown', 'metadata_conflict', 'missing_publisher', 'partial_text',
      'thesis_or_unpublished', 'anonymous', 'possible_misattribution', 'death_date_estimated', 'collective',
    ]) {
      const label = citationWarningLabel(term);
      expect(label).not.toContain('_');
      expect(label).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('turn a term this app does not know yet into words', () => {
    expect(citationWarningLabel('some_new_term')).toBe('Some new term.');
  });

  it('leave the free text of a corpus before 5.0.0 as it is', () => {
    expect(citationWarningLabel('Date is the Hijri year of printing')).toBe('Date is the Hijri year of printing');
    expect(citationWarningLabel('not romanized')).toBe('This citation is not romanized.');
  });

  it('are listed once each, in the order given', () => {
    expect(citationWarningLabels(['manuscript', 'title_variant', 'manuscript', ''])).toEqual([
      'The text is from a manuscript, not a printed edition.',
      'The title is given differently in other sources.',
    ]);
  });

  it('say when the death date is an estimate', () => {
    expect(deathDateEstimated(parseCitation(json({ warnings: ['death_date_estimated'] })))).toBe(true);
    expect(deathDateEstimated(parseCitation(json()))).toBe(false);
    expect(deathDateEstimated(null)).toBe(false);
  });
});
