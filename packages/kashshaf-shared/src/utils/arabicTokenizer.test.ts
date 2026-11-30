import { describe, it, expect } from 'vitest';
import { buildCharToTokenMap, getTokenCount, stripHtml } from './arabicTokenizer';

/**
 * The alignment contract: token `idx` as the pipeline and the
 * backends report it must equal the index this tokenizer produces for the same
 * page body. These cases are the fixtures for the counting rules.
 */

/** What both implementations agree on: the number of tokens in a page body. */
function count(body: string): number {
  return getTokenCount(buildCharToTokenMap(stripHtml(body)));
}

describe('token counting', () => {
  const cases: [string, string, number][] = [
    ['empty', '', 0],
    ['one word', 'كتاب', 1],
    ['three words', 'قال رسول الله', 3],
    ['collapses runs of whitespace', '  قال   رسول \n\n الله  ', 3],
    ['tashkil stays inside its word', 'قَالَ رَسُولُ اللَّهِ', 3],
    ['superscript alef stays inside its word', 'هَٰذَا', 1],
    // The pipeline turns punctuation, Latin letters and digits into spaces
    // before tokenizing, so each ends a word.
    ['punctuation splits a word', 'كتا.ب', 2],
    ['punctuation between words is not a word', 'قال، رسول', 2],
    ['arabic comma with no space splits', 'قال،رسول', 2],
    ['digits split a word', 'كتا5ب', 2],
    ['arabic-indic digits split a word', 'كتا٥ب', 2],
    ['latin letters split a word', 'كتاxب', 2],
    ['a digit-only run is not a token', 'قال 123 رسول', 2],
    ['a latin-only run is not a token', 'قال abc رسول', 2],
    ['bare punctuation is not a token', 'قال ، رسول', 2],
    ['a hyphen splits', 'عبد-الله', 2],
    ['aya brackets are not words', '﴿الحمد لله﴾', 2],
    ['the hemistich marker is not a token', 'قفا نبك * من ذكرى', 4],
    ['a rule of tatweel is not a token', 'قال ـــــ رسول', 2],
    ['tatweel inside a word stays in it', 'الرحمـــن الرحيم', 2],
    ['a mark on tatweel alone is not a token', 'قال ـَ رسول', 2],
    ['single guillemets split', 'ينبغي ‹لا› أن', 3],
  ];
  for (const [name, text, expected] of cases) {
    it(name, () => expect(count(text)).toBe(expected));
  }

  it('gives a tatweel rule no token and numbers the next word after the last', () => {
    const map = buildCharToTokenMap('قال ـــ رسول');
    expect(map.slice(4, 7)).toEqual([null, null, null]);
    expect(map[8]).toBe(1);
  });
});

describe('stripHtml', () => {
  // A tag is removed without a separator in its place, so a heading that ended
  // flush against the following word would merge with it. The 5.0.0 cleaner
  // puts a space wherever a heading tag touches a word, so no page has one;
  // putting a separator in here would still break the contract, not mend it.
  it('removes a tag without putting a separator in its place', () => {
    expect(count('<title id="1" parent="0">باب الإيمان</title>قال رسول')).toBe(3);
    expect(count('<title id="1" parent="0">باب الإيمان</title>\nقال رسول')).toBe(4);
  });

  it('keeps the words apart when the body separates them, as real pages do', () => {
    expect(count('نص\n<title id=1 parent=0> باب الإيمان</title>\nقال رسول')).toBe(5);
  });

  it('leaves an unclosed angle bracket in the text, where it ends a word', () => {
    // `<[^>]*>` needs a closing '>' to match, so the '<' survives stripHtml;
    // like any punctuation it parts the words. (The 5.0.0 cleaner leaves no
    // `<` or `>` in a body but a heading's.)
    expect(stripHtml('قال < رسول')).toBe('قال < رسول');
    expect(count('قال<رسول')).toBe(2);
  });

  it('turns <br> into a newline, which is a word boundary', () => {
    expect(stripHtml('قال<br/>رسول')).toBe('قال\nرسول');
    expect(count('قال<br/>رسول')).toBe(2);
  });
});

describe('char-to-token map', () => {
  it('maps every character of a word to that word’s index', () => {
    const map = buildCharToTokenMap('قال رسول');
    expect(map.slice(0, 3)).toEqual([0, 0, 0]);
    expect(map[3]).toBeNull();               // the space
    expect(map.slice(4)).toEqual([1, 1, 1, 1]);
  });

  it('maps punctuation to null and begins a new word after it', () => {
    const map = buildCharToTokenMap('كتا.ب');
    expect(map).toEqual([0, 0, 0, null, 1]);
  });

  it('does not emit an index for a trailing boundary', () => {
    expect(getTokenCount(buildCharToTokenMap('قال '))).toBe(1);
    expect(getTokenCount(buildCharToTokenMap('قال'))).toBe(1);
  });
});

