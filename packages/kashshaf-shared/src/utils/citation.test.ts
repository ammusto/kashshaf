import { describe, it, expect } from 'vitest';
import {
  citationWarningLabel,
  citationWarningLabels,
  deathDateEstimated,
  formatChicago,
  formatMLA,
  originalAuthorOf,
  parseCitation,
  stripCitationMarkup,
} from './citation';

/**
 * Corpus 5.0.0's citations: full author names for the bibliography, a fixed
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
    expect(originalAuthorOf(now)).toBe('Arisṭūṭālīs');
    const old = parseCitation(JSON.stringify({ title: 'x', authors: ['a'] }))!;
    expect(old.authors_full).toEqual([]);
    expect(originalAuthorOf(old)).toBeNull();
    expect(parseCitation(null)).toBeNull();
    expect(parseCitation('not json')).toBeNull();
  });
});

describe('the formatted citation', () => {
  it('names the authors in full where the corpus has the full form, as given where it has not', () => {
    const c = parseCitation(json())!;
    expect(formatChicago(c)).toBe(
      'ʿAmr b. Baḥr al-Jāḥiẓ. <em>Al-Bayān wa-l-tabyīn</em>. Edited by ʿAbd al-Salām Hārūn. 7th ed. Cairo: Maktabat al-Khānjī, 1418/1998.'
    );
    expect(formatMLA(c)).toBe(
      'ʿAmr b. Baḥr al-Jāḥiẓ. <em>Al-Bayān wa-l-tabyīn</em>, edited by ʿAbd al-Salām Hārūn, 7th ed., Maktabat al-Khānjī, 1418/1998.'
    );
    expect(formatChicago(parseCitation(json({ authors_full: undefined }))!)).toMatch(/^al-Jāḥiẓ\. /);
  });

  it('appends the volume and page only when asked', () => {
    const c = parseCitation(json())!;
    expect(formatChicago(c, { volume: '2', page: '15', includePageRef: true })).toMatch(/ Vol\. 2, p\. 15\.$/);
    expect(formatChicago(c, { volume: '2', page: '15' })).not.toMatch(/Vol\./);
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
    for (const html of [formatChicago(c, { volume: '<v>', page: '<p>', includePageRef: true }), formatMLA(c, { volume: '<v>', page: '<p>', includePageRef: true })]) {
      // The only tags are the formatter's own <em> round the title.
      expect(html.replace(/<\/?em>/g, '')).not.toMatch(/[<>]/);
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('Dār &lt;u&gt;al-Fikr&lt;/u&gt;');
    }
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
