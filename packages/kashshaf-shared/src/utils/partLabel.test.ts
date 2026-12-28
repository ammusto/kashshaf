import { describe, it, expect } from 'vitest';
import { shortPageLabel, shortPartLabel } from './partLabel';

describe('a volume label, as a result row shows it', () => {
  const cases: [string, string][] = [
    ['3', '3'],
    ['', ''],
    ['0', ''],
    // The main text of a book whose other part is an introduction: nothing.
    ['الكتاب', ''],
    ['المتن', ''],
    ['متن', ''],
    ['النص', ''],
    // Introductions, numbered or not, however the source wrote them.
    ['المقدمة', 'م'],
    ['مقدمة', 'م'],
    ['مقدمه', 'م'],
    ['تقديم', 'م'],
    ['تصدير', 'م'],
    ['الدراسة', 'م'],
    ['م', 'م'],
    ['مقدمة 3', 'م3'],
    ['م 3', 'م3'],
    ['م12', 'م12'],
    ['مقدمةج 18', 'م18'],
    ['مقدمة 1 أ', 'م1أ'],
    // The dībāja, Arabic or Persian spelling.
    ['ديباچه', 'د'],
    ['ديباجة', 'د'],
    ['الديباجة', 'د'],
    ['ديباچه 2', 'د2'],
    // Volume and part.
    ['1 ق 2', '1/2'],
    ['1ق2', '1/2'],
    ['20 ق 1', '20/1'],
    ['3/ 2', '3/2'],
    ['1 أ', '1أ'],
    // Ranges, whatever their spacing, and journal issues.
    ['1 - 2', '1–2'],
    ['69 -  70', '69–70'],
    ['73  -  74', '73–74'],
    ['العدد 39', 'ع39'],
    ['العدد 67 - 68', 'ع67–68'],
    // Back matter.
    ['الفهارس', 'ف'],
    ['فهارس 2', 'ف2'],
    ['فهارس 1 ب', 'ف1ب'],
    ['الملحق', 'ل'],
    ['التتمة', 'ت'],
    ['التكملة', 'ت'],
    ['د 1', 'د1'],
    // Of no known kind: as it is, cut when long.
    ['ليدن', 'ليدن'],
    ['سيرة 1', 'سيرة 1'],
    ['ط الصميعي', 'ط الص…'],
    ['راشدون', 'راشدون'],
  ];
  it.each(cases)('%s → %s', (label, short) => {
    expect(shortPartLabel(label)).toBe(short);
  });

  it('takes a missing label as none', () => {
    expect(shortPartLabel(undefined)).toBe('');
    expect(shortPartLabel(null)).toBe('');
  });
});

describe('a page number, as a result row shows it', () => {
  const cases: [string, string][] = [
    ['15', '15'],
    ['', ''],
    ['12-13', '12-13'],
    // Introductions, whoever wrote them and however spelled.
    ['المقدمة 15', 'م15'],
    ['مقدمة 1', 'م1'],
    ['مقدمه 7', 'م7'],
    ['مقدّمة التحقيق 12', 'م12'],
    ['مقدمة المصحح 50', 'م50'],
    ['مقدمهء مصحح 3', 'م3'],
    ['تقديم 4', 'م4'],
    ['تصدير 2', 'م2'],
    ['پيشگفتار 9', 'م9'],
    ['پيش گفتار', 'م'],
    ['ديباچه 79', 'د79'],
    // Contents, indexes, the book's identity page.
    ['فهرست 3', 'ف3'],
    ['فهرست مطالب 3', 'ف3'],
    ['الفهارس 20', 'ف20'],
    ['هوية الكتاب 1', 'ه1'],
    ['تعريف الكتاب 2', 'ه2'],
    ['تعريف الكتاب', 'ه'],
    ['شناسنامه كتاب 1', 'ه1'],
    // Any other section: its first letter, without the article.
    ['ترجمة المؤلف 5', 'ت5'],
    ['كلمة الناشر 1', 'ك1'],
    ['صور النسخ المخطوطة 10', 'ص10'],
    ['القياس 606', 'ق606'],
    ['المنطق - المدخل 99', 'م99'],
    ['الف 160', 'ا160'],
    ['ب 130', 'ب130'],
    // Pages numbered in letters.
    ['ج', 'ج'],
    ['يب', 'يب'],
    ['مقدمة ج', 'م ج'],
    ['مقدمة يب', 'م يب'],
    ['مقدمة الف', 'م ا'],
    ['الف', 'ا'],
    ['الفن الثاني 1', 'ف1'],
    // A folio and its side: as written.
    ['1220 ب', '1220 ب'],
    ['1220 الف', '1220 الف'],
  ];
  it.each(cases)('%s → %s', (page, short) => {
    expect(shortPageLabel(page)).toBe(short);
  });
});
