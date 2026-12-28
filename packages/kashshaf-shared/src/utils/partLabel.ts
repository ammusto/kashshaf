/**
 * A volume label as a result row shows it: short, and of a fixed kind.
 *
 * The corpus's labels are whatever the source had: mostly numbers, but also
 * "المقدمة", "الكتاب", "1 ق 2", "مقدمةج 9", "ط الصميعي". A row has room for a
 * few characters, so each kind gets one short form. The label itself is not
 * changed: the reader and the jump by label still use it as stored.
 *
 *   main text (الكتاب، المتن، النص)      ''     the page number stands alone
 *   introduction (المقدمة، تقديم، …)     م      numbered: م3, م1أ
 *   preface (ديباجة، ديباچه)              د
 *   volume and part (1 ق 2, 3/ 2)       1/2
 *   range (1 - 2)                       1–2
 *   journal issue (العدد 39)             ع39
 *   indexes (الفهارس، فهارس 2)           ف, ف2
 *   appendix (الملحق)                    ل
 *   continuation (التتمة، التكملة)        ت
 *   anything else                       as it is, cut to a few letters
 */

const MAIN_TEXT = new Set(['الكتاب', 'المتن', 'متن', 'النص']);
const INTRODUCTION = new Set(['المقدمة', 'مقدمة', 'مقدمه', 'تقديم', 'التقديم', 'تصدير', 'تمهيد', 'مدخل', 'الدراسة', 'م']);
/** The dībāja, in its Arabic and Persian spellings. */
const PREFACE = new Set(['ديباجة', 'الديباجة', 'ديباجه', 'ديباچه', 'ديباچة', 'دیباچه']);
const INDEXES = new Set(['الفهارس', 'الفهرس', 'فهارس', 'فهرس']);
const APPENDIX = new Set(['الملحق', 'ملحق']);
const CONTINUATION = new Set(['التتمة', 'التكملة']);

/** The longest a label of no known kind is shown before it is cut. */
const MAX_UNKNOWN = 6;

/** A number, or two with a dash between them, then perhaps a letter: "3", "67 - 68", "1 أ". */
const NUMBERED = /^(\d+)(?:\s*-\s*(\d+))?(?:\s*([أب]))?$/;

function numberPart(text: string): string | null {
  const m = NUMBERED.exec(text);
  if (!m) return null;
  return `${m[1]}${m[2] ? `–${m[2]}` : ''}${m[3] ?? ''}`;
}

export function shortPartLabel(label: string | undefined | null): string {
  const text = (label ?? '').trim().replace(/\s+/g, ' ');
  if (text === '' || text === '0') return '';
  if (/^\d+$/.test(text)) return text;
  if (MAIN_TEXT.has(text)) return '';

  // Volume and part: "1 ق 2", "1ق2", "3/ 2".
  const volumePart = /^(\d+)\s*(?:ق|\/)\s*(\d+)$/.exec(text);
  if (volumePart) return `${volumePart[1]}/${volumePart[2]}`;

  const plain = numberPart(text);
  if (plain) return plain;

  // A word, then perhaps a number: "مقدمة 3", "مقدمةج 9", "م12", "فهارس 1 أ", "العدد 67 - 68".
  const worded = /^([^\d\s]+?)\s*(\d.*)?$/.exec(text);
  if (worded) {
    const word = worded[1];
    const number = worded[2] ? numberPart(worded[2]) : '';
    if (number !== null) {
      if (INTRODUCTION.has(word) || word === 'مقدمةج') return `م${number}`;
      if (PREFACE.has(word)) return `د${number}`;
      if (INDEXES.has(word)) return `ف${number}`;
      if (APPENDIX.has(word)) return `ل${number}`;
      if (CONTINUATION.has(word)) return `ت${number}`;
      if (word === 'العدد') return `ع${number}`;
      // One letter and a number ("د 1"): the two together.
      if (word.length === 1 && number) return `${word}${number}`;
    }
  }
  return text.length > MAX_UNKNOWN ? `${text.slice(0, MAX_UNKNOWN - 1)}…` : text;
}

/**
 * A page number as a result row shows it. Most are numbers, and stay as they
 * are. Front and back matter is often numbered by section in the source:
 * "المقدمة 15", "ديباچه 79", "مقدمة المصحح 50", "مقدمة ج". The section's name
 * becomes one letter and its number follows: م15, د79, م50, "م ج".
 *
 *   introduction (مقدمة، مقدمه، تقديم، تصدير، تمهيد، پيشگفتار، …)   م
 *   preface (ديباچه، ديباجة)                                       د
 *   contents and indexes (فهرس، فهرست، الفهارس)                    ف
 *   the book's identity page (هوية الكتاب، تعريف الكتاب، شناسنامه)   ه
 *   any other section                                             its first letter, without the article
 */
const MARKS = /[\u064B-\u0652\u0670\u0640\u200C\u200D]/g;

function sectionLetter(section: string): string {
  const first = section.split(' ')[0];
  if (/^(ال)?(مقدم|تقديم|تقدیم|تصدير|تمهيد)/.test(first) || /^پيش ?گفتار|^پیش ?گفتار/.test(section)) return 'م';
  if (/^(ال)?(ديبا[جچ]|دیباچ)/.test(first)) return 'د';
  if (/^(ال)?(فهر|فهار)/.test(first)) return 'ف';
  if (/^(هوية|هویة|شناسنامه)/.test(first) || /^تعريف (ال)?كتاب/.test(section)) return 'ه';
  // Without the article ("الف" is alif, not al-f).
  const bare = first.startsWith('ال') && first.length >= 4 && first !== 'الف' ? first.slice(2) : first;
  return bare.charAt(0);
}

export function shortPageLabel(pageNumber: string | undefined | null): string {
  const raw = (pageNumber ?? '').trim();
  const text = raw.replace(MARKS, '').replace(/\s+/g, ' ').trim();
  // Numbers, and anything without a letter in it ("12-13"), as written.
  if (!/\p{L}/u.test(text)) return raw;

  // A number first ("1220 ب", a folio and its side): as written.
  if (/^\d/.test(text)) return raw;

  const numbered = /^(.*\p{L})\s*(\d+)$/u.exec(text);
  if (numbered) return `${sectionLetter(numbered[1])}${numbered[2]}`;

  const words = text.split(' ');
  const last = words[words.length - 1];
  // Pages numbered in letters: "ج", "يب", and under a section, "مقدمة ج".
  if (last.length <= 2 || last === 'الف') {
    const letters = last === 'الف' ? 'ا' : last;
    return words.length === 1 ? letters : `${sectionLetter(words.slice(0, -1).join(' '))} ${letters}`;
  }
  // A section's name alone, or something of no known shape.
  return /^[\p{L} -]+$/u.test(text) ? sectionLetter(text) : raw;
}
