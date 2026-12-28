import { describe, it, expect } from 'vitest';
import { classifyNameMatch } from './nameMatch';
import { booksAfterCutoff, completeNameForm, createEmptyNameForm, generateDisplayPatterns, nameDeathYear, type NameFormData } from './namePatterns';

/**
 * A name-search result is read against the name searched for: how many of
 * its elements the text has at the match, and whether the text says
 * something else where the form says something.
 */
const form = (over: Partial<NameFormData>): NameFormData => ({ ...createEmptyNameForm('f'), ...over });

/** أبو أحمد محمد بن أحمد بن حسن بن محمد */
const AHMAD = form({ kunyas: ['أبو أحمد'], nasab: 'محمد بن أحمد بن حسن بن محمد' });
/** أبو منصور معمر بن أحمد بن زياد الأصبهاني */
const MAMAR = form({ kunyas: ['أبو منصور'], nasab: 'معمر بن أحمد بن زياد', nisbas: ['الأصبهاني'] });

/** Classifies `text`, the match being the words between « and ». */
function classify(f: NameFormData, text: string) {
  const words: string[] = [];
  const matched: number[] = [];
  let inside = false;
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (w === '«') inside = true;
    else if (w === '»') inside = false;
    else {
      if (inside) matched.push(words.length);
      words.push(w);
    }
  }
  return classifyNameMatch(f, words, matched);
}

describe('counting the elements of a name at a match', () => {
  it('counts each kunya, each name of the nasab and each nisba the form gave', () => {
    expect(classify(MAMAR, 'حدثنا « أبو منصور معمر بن أحمد بن زياد الأصبهاني » قال')).toEqual({ elements: 5, total: 5 });
  });

  it('counts what the text confirms beyond the matched pattern', () => {
    // The pattern is kunya + two names; the grandfather and the nisba follow it.
    expect(classify(MAMAR, 'حدثنا « أبو منصور معمر بن أحمد » بن زياد الأصبهاني قال')).toEqual({ elements: 5, total: 5 });
  });

  it('a shorter form has fewer, and is no contradiction', () => {
    expect(classify(MAMAR, 'قال « أبو منصور معمر بن أحمد » في كتابه')).toEqual({ elements: 3, total: 5 });
    expect(classify(MAMAR, 'قال « معمر بن أحمد الأصبهاني » في كتابه')).toEqual({ elements: 3, total: 5 });
  });

  it('finds a kunya in any of its three forms, and with a proclitic', () => {
    expect(classify(MAMAR, 'سمعت « أبا منصور معمر بن أحمد » يقول')?.elements).toBe(3);
    expect(classify(MAMAR, 'عن « وأبي منصور معمر بن أحمد » قال')?.elements).toBe(3);
  });

  it('counts the nasab from the father when the ism is left out after the kunya', () => {
    expect(classify(MAMAR, 'قال « أبو منصور بن أحمد بن زياد » رحمه الله')).toEqual({ elements: 3, total: 5 });
  });

  it('counts a laqab on either side of the match', () => {
    const f = form({ ...MAMAR, laqab: 'الحافظ' });
    expect(classify(f, 'قال الحافظ « أبو منصور معمر بن أحمد » في كتابه')).toEqual({ elements: 4, total: 6 });
    expect(classify(f, 'قال « أبو منصور معمر بن أحمد » الأصبهاني الحافظ')).toEqual({ elements: 5, total: 6 });
  });

  it('uses every name of the nasab, past the three that are searched', () => {
    expect(classify(AHMAD, 'قال « أبو أحمد محمد بن أحمد بن حسن » بن محمد الفقيه')).toEqual({ elements: 5, total: 5 });
  });
});

describe('a match that contradicts the name', () => {
  it('the name is a link in someone else\'s nasab: بن stands before it', () => {
    const f = form({ kunyas: ['أبو منصور'], nasab: 'معمر بن أحمد بن زياد', nisbas: ['الأصبهاني', 'الإصفهاني'] });
    expect(classify(f, 'عبد اللّه بن « أبي منصور بن أحمد » أبو محمّد')?.contradiction).toEqual({ kind: 'descent', text: 'بن أبي منصور' });
    expect(classify(f, 'حدثنا علي بن « معمر بن أحمد بن زياد » قال')?.contradiction).toEqual({ kind: 'descent', text: 'بن معمر بن' });
    expect(classify(f, 'قال ابن « أبي منصور معمر بن أحمد » في كتابه')?.contradiction?.kind).toBe('descent');
  });

  it('the nasab goes on with another grandfather', () => {
    const m = classify(AHMAD, 'قال « أبو أحمد محمد بن أحمد بن حسن » بن عبد الرحمن الفقيه');
    expect(m?.contradiction).toEqual({ kind: 'nasab', text: 'بن عبد الرحمن' });
    expect(m?.elements).toBe(4);
  });

  it('the nasab goes on with another grandfather after a kunya with the ism left out', () => {
    const f = form({ kunyas: ['أبو منصور'], nasab: 'معمر بن أحمد بن زياد', nisbas: ['الأصبهاني', 'الإصفهاني'] });
    const m = classify(f, 'أخبرنا « أبو منصور بن أحمد » بن العلاء الدامغاني');
    expect(m?.contradiction).toEqual({ kind: 'nasab', text: 'بن العلاء' });
    expect(m?.elements).toBe(2);
  });

  it('the nasab goes on with another father', () => {
    expect(classify(MAMAR, 'قال « أبو منصور معمر » بن علي الأصبهاني')?.contradiction).toEqual({ kind: 'nasab', text: 'بن علي' });
  });

  it('another kunya stands before the name', () => {
    expect(classify(AHMAD, 'قال أبو عبد الرحمن « محمد بن أحمد بن حسن » بن محمد')?.contradiction).toEqual({
      kind: 'kunya',
      text: 'أبو عبد الرحمن',
    });
  });

  it('another name stands between the kunya and the father', () => {
    expect(classify(AHMAD, 'قال « أبو أحمد » علي بن أحمد بن حسن')?.contradiction).toEqual({ kind: 'ism', text: 'علي' });
  });

  it('a nasab longer than the form gave is not one', () => {
    expect(classify(MAMAR, 'قال « أبو منصور معمر بن أحمد بن زياد » بن عيسى الأصبهاني')?.contradiction).toBeUndefined();
  });

  it('no kunya before the name is not one, nor is a kunya the form did not ask about', () => {
    expect(classify(AHMAD, 'حدثنا « محمد بن أحمد بن حسن » قال')?.contradiction).toBeUndefined();
    const noKunya = form({ nasab: 'محمد بن أحمد بن حسن' });
    expect(classify(noKunya, 'قال أبو بكر « محمد بن أحمد بن حسن » الفقيه')?.contradiction).toBeUndefined();
  });

  it('a new person after the name is not one: he begins with ابن', () => {
    expect(classify(MAMAR, 'عن « أبي منصور معمر بن أحمد » عن ابن عباس')?.contradiction).toBeUndefined();
  });

  it('either of two kunyas given is accepted', () => {
    const two = form({ ...AHMAD, kunyas: ['أبو أحمد', 'أبو عبد الرحمن'] });
    expect(classify(two, 'قال أبو عبد الرحمن « محمد بن أحمد بن حسن » بن محمد')?.contradiction).toBeUndefined();
  });
});

describe('the name form\'s new fields', () => {
  it('a laqab is searched before the kunya and after it, in the kunya\'s three forms', () => {
    const patterns = generateDisplayPatterns(form({ kunyas: ['أبو أحمد'], laqab: 'الحاكم' }));
    expect(patterns).toContain('اب* احمد الحاكم');
    expect(patterns).toEqual(expect.arrayContaining(['الحاكم ابو احمد', 'الحاكم ابا احمد', 'الحاكم ابي احمد']));
  });

  it('the ism alone is no longer searched', () => {
    expect(generateDisplayPatterns(form({ nasab: 'محمد بن أحمد' }))).not.toContain('محمد');
  });

  it('a death year leaves out the texts of authors who died more than a hundred years before', () => {
    const books = [{ id: 1, death_ah: 250 }, { id: 2, death_ah: 300 }, { id: 3, death_ah: 310 }, { id: 4, death_ah: 700 }, { id: 5 }];
    expect(booksAfterCutoff(400, books, null)).toEqual([2, 3, 4, 5]);
    expect(booksAfterCutoff(400, books, [1, 3, 4])).toEqual([3, 4]);
    expect(nameDeathYear(form({ deathAh: ' 400 ' }))).toBe(400);
    expect(nameDeathYear(form({ deathAh: 'x' }))).toBeNull();
  });

  it('a form saved before the new fields is completed with them empty', () => {
    const old = { id: 'f', kunyas: ['أبو أحمد'], nasab: 'محمد بن أحمد', nisbas: [''], shuhra: '' } as Partial<NameFormData> & { id: string };
    expect(completeNameForm(old)).toMatchObject({ laqab: '', deathAh: '', allowTwoNasab: false, kunyas: ['أبو أحمد'] });
  });
});
