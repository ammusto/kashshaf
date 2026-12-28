import { describe, it, expect } from 'vitest';
import { attachRanges, findPageMarks, hiddenRanges } from './pageMarks';

/** The marks found, as the text they cover. */
const marked = (plain: string) => findPageMarks(plain).map((m) => `${m.kind}:${plain.slice(m.start, m.end)}`);
/** The text with the marks hidden. */
function hidden(plain: string): string {
  let out = '';
  let at = 0;
  for (const r of hiddenRanges(plain, findPageMarks(plain))) {
    out += plain.slice(at, r.start);
    at = r.end;
  }
  return out + plain.slice(at);
}

describe('the editors\' marks in a page', () => {
  it('finds a bracketed number in each of its three forms, and asterisks', () => {
    expect(marked('قال الشيخ (1) ثم قال [2] وذكر «3» وزاد (*) وأيضا (**)')).toEqual([
      'note:(1)', 'note:[2]', 'note:«3»', 'note:(*)', 'note:(**)',
    ]);
  });

  it('finds several guillemet markers on one line', () => {
    expect(marked('لا يبصر. «1» وهو ممكن. «2» وقرئ بالنصب. «3»')).toEqual(['note:«1»', 'note:«2»', 'note:«3»']);
  });

  it('finds digits on the end of a word, Arabic or Latin', () => {
    expect(marked('والقروي والبدوي١ وإنما حد الإعجاز٢، وما يقرب منه3.')).toEqual(['note:١', 'note:٢', 'note:3']);
  });

  it('finds a manuscript folio', () => {
    expect(marked('ثم قال [49 و] وبعده [12/ب] كلام')).toEqual(['note:[49 و]', 'note:[12/ب]']);
  });

  it('finds a rule line, a dotted filler line and OpenITI residue', () => {
    expect(marked('نص\nـــــــــــــ\n. . . . . . . .\nكلام | آخر ^ هنا')).toEqual([
      'rule:ـــــــــــــ', 'rule:. . . . . . . .', 'rule:|', 'rule:^',
    ]);
  });

  it('finds bare numbers between words where they count up from 1', () => {
    expect(marked('قال الشيخ 1 ثم ذكر مجاهد 2 وزاد عليه 3.')).toEqual(['note:1', 'note:2', 'note:3']);
    expect(marked('قال الشيخ ١ ثم ذكر ٢، وزاد')).toEqual(['note:١', 'note:٢']);
  });

  it('leaves a bare number alone when it is out of that sequence', () => {
    expect(marked('توفي سنة 355 وله 12 كتابا')).toEqual([]);
    expect(marked('روى عنه 3 رجال ثم 7 آخرون')).toEqual([]);
    // 1 and 2 are taken; the 5 after them is not the 3 that would follow.
    expect(marked('قال الشيخ 1 ثم ذكر 2 وله 5 كتب')).toEqual(['note:1', 'note:2']);
  });

  it('leaves a bare number alone after a word a number belongs with, or before a colon or a slash', () => {
    expect(marked('انظر ص 1 وج 1 وفي 1 رمضان وسنة 1 من الهجرة والحديث رقم 1')).toEqual([]);
    expect(marked('الكافي 1: 23 والتهذيب 1/ 45')).toEqual([]);
  });

  it('leaves a bare number alone at the start of a line', () => {
    expect(marked('1 قال الشيخ\n2 وقال آخر')).toEqual([]);
  });

  it('leaves a bracketed number at the start of a line alone: an item, a verse, a note', () => {
    expect(marked('(3) رسالتان فلسفيتان\n[8]\n  (1) في نسخة أخرى')).toEqual([]);
  });

  it('leaves a verse number alone: after vocalized text, after ﴾, after a Qur\'anic sign', () => {
    expect(marked('وَما هُمْ بِمُؤْمِنِينَ (8) نزلت في المنافقين')).toEqual([]);
    expect(marked('﴿الحمد لله رب العالمين﴾ (2) قال')).toEqual([]);
    expect(marked('رَبِّ الْعَالَمِينَ٢ الرحمن')).toEqual([]);
  });

  it('still takes a guillemet marker after vocalized text', () => {
    expect(marked('إِلَّا يَظُنُّونَ». «5» وقال')).toEqual(['note:«5»']);
  });

  it('leaves a sura number inside square brackets alone', () => {
    expect(marked('كلام [سورة البقرة (2): آية 8] كلام')).toEqual([]);
  });

  it('leaves a year or a reference of more than three digits, and a bracket holding words, alone', () => {
    expect(marked('عام (1354) وزاد [بن] وقال (355 للهجرة)')).toEqual([]);
  });

  it('marks nothing inside a heading', () => {
    const plain = 'باب الطهارة (1)\nقال (2)';
    const marks = findPageMarks(plain, [{ start: 0, end: 15, id: 1, parent: 0 }]);
    expect(marks.map((m) => plain.slice(m.start, m.end))).toEqual(['(2)']);
  });
});

describe('drawing a marker on its word', () => {
  it('gives the space between a word and its marker, and nothing else', () => {
    const plain = 'قال الشيخ (1) ثم ذكر مجاهد 1 وزاد عليه٢ كلاما';
    expect(attachRanges(plain, findPageMarks(plain)).map((r) => plain.slice(r.start, r.end))).toEqual([' ', ' ']);
  });
});

describe('hiding the marks', () => {
  it('leaves no doubled space and no space before punctuation', () => {
    expect(hidden('قال الشيخ (1) ثم قال')).toBe('قال الشيخ ثم قال');
    expect(hidden('قال الشيخ (1). ثم')).toBe('قال الشيخ. ثم');
    expect(hidden('قال الشيخ (1)، ثم')).toBe('قال الشيخ، ثم');
    expect(hidden('حد الإعجاز٢، وما')).toBe('حد الإعجاز، وما');
    expect(hidden('قال الشيخ 1 ثم ذكر 2، وزاد')).toBe('قال الشيخ ثم ذكر، وزاد');
  });

  it('leaves no space at the end of a line', () => {
    expect(hidden('وجعلنا. «3»\nعن الصادق')).toBe('وجعلنا.\nعن الصادق');
  });

  it('leaves no empty line where a rule stood', () => {
    expect(hidden('نص أول\nـــــــــــــ\nنص ثان')).toBe('نص أول\nنص ثان');
    expect(hidden('نص أول\nـــــــــــــ')).toBe('نص أول');
  });

  it('adds only white space to what is hidden', () => {
    const plain = 'كلمة (1) كلمة | كلمة\n.......\nكلمة٣ كلمة';
    const removed = hiddenRanges(plain, findPageMarks(plain)).map((r) => plain.slice(r.start, r.end)).join('');
    expect(/[\u0621-\u064A]/.test(removed)).toBe(false);
  });
});
