import { useSyncExternalStore } from 'react';
import { getAppSetting, setAppSetting } from './storage';
import type { SettingsStore } from './uiSettings';

/**
 * The display preferences: how large the text is in each part of the app.
 * Persisted with the other app settings (settings.db on the desktop,
 * localStorage on the web), read once at startup and applied to the
 * document as CSS variables (`--font-scale-<area>`), which
 * `styles/index.css` multiplies Tailwind's text sizes by: the interface's
 * own at the root, and each other area's inside its `data-font-area`
 * container. Rows of a fixed height (results, the text lists) read the
 * scale here to grow with their text.
 */

/** The parts of the app whose text is sized apart. */
export const FONT_AREAS = ['ui', 'reader', 'results', 'toc', 'browser'] as const;
export type FontArea = (typeof FONT_AREAS)[number];

/** The four sizes, smallest first: the notches of the slider. */
export const FONT_SIZES = ['smaller', 'normal', 'larger', 'muchLarger'] as const;
export type FontSize = (typeof FONT_SIZES)[number];

export const FONT_SCALES: Record<FontSize, number> = {
  smaller: 0.9,
  normal: 1,
  larger: 1.15,
  muchLarger: 1.3,
};

/** The Arabic faces the reader and the contents pane can be set in; the first is the app's own. */
export const ARABIC_FONTS = ['scheherazade', 'amiri', 'notoNaskh', 'notoSans'] as const;
export type ArabicFont = (typeof ARABIC_FONTS)[number];

/** Each face's name, as CSS has it and as it is shown: a typeface's name is not translated. */
export const ARABIC_FONT_FAMILIES: Record<ArabicFont, string> = {
  scheherazade: 'Scheherazade New',
  amiri: 'Amiri',
  notoNaskh: 'Noto Naskh Arabic',
  notoSans: 'Noto Sans Arabic',
};

/** The reader's line heights, tightest first: the notches of its slider. */
export const LINE_HEIGHTS = ['compact', 'normal', 'relaxed', 'loose'] as const;
export type LineHeight = (typeof LINE_HEIGHTS)[number];

/** As multiples of the text size. */
export const LINE_HEIGHT_VALUES: Record<LineHeight, number> = {
  compact: 1.6,
  normal: 1.8,
  relaxed: 2,
  loose: 2.2,
};

/**
 * How the reader draws the editors' marks in a page (footnote markers, folio
 * references, rule lines): small, left out, or as the source has them.
 */
export const EDITOR_MARKS = ['small', 'hidden', 'source'] as const;
export type EditorMarks = (typeof EDITOR_MARKS)[number];

/** The display preferences: a size for each area, the reader's Arabic face, its line height and its editors' marks. */
export type FontSizes = Record<FontArea, FontSize> & { arabicFont: ArabicFont; lineHeight: LineHeight; editorMarks: EditorMarks };

export const FONT_SIZE_DEFAULTS: FontSizes = {
  ui: 'normal',
  reader: 'normal',
  results: 'normal',
  toc: 'normal',
  browser: 'normal',
  arabicFont: 'scheherazade',
  lineHeight: 'normal',
  editorMarks: 'small',
};

const ARABIC_FONT_KEY = 'ui.reader.arabic_font';
const LINE_HEIGHT_KEY = 'ui.reader.line_height';
const EDITOR_MARKS_KEY = 'reader.editor_marks';

export const FONT_SIZE_KEYS: Record<FontArea, string> = {
  ui: 'ui.font_size.ui',
  reader: 'ui.font_size.reader',
  results: 'ui.font_size.results',
  toc: 'ui.font_size.toc',
  browser: 'ui.font_size.browser',
};

const appStore: SettingsStore = { get: getAppSetting, set: setAppSetting };

const isFontSize = (v: unknown): v is FontSize => typeof v === 'string' && (FONT_SIZES as readonly string[]).includes(v);
const isArabicFont = (v: unknown): v is ArabicFont => typeof v === 'string' && (ARABIC_FONTS as readonly string[]).includes(v);
const isEditorMarks = (v: unknown): v is EditorMarks => typeof v === 'string' && (EDITOR_MARKS as readonly string[]).includes(v);
const isLineHeight = (v: unknown): v is LineHeight => typeof v === 'string' && (LINE_HEIGHTS as readonly string[]).includes(v);

export function sameFontSizes(a: FontSizes, b: FontSizes): boolean {
  return FONT_AREAS.every((area) => a[area] === b[area]) && a.arabicFont === b.arabicFont && a.lineHeight === b.lineHeight && a.editorMarks === b.editorMarks;
}

// ------------------------------------------------- the sizes in force ---

let current: FontSizes = { ...FONT_SIZE_DEFAULTS };
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Puts the sizes in force: on the document, and for whoever reads them here. Persists nothing. */
export function applyFontSizes(sizes: FontSizes): void {
  current = { ...sizes };
  if (typeof document !== 'undefined') {
    for (const area of FONT_AREAS) {
      document.documentElement.style.setProperty(`--font-scale-${area}`, String(FONT_SCALES[sizes[area]]));
    }
    document.documentElement.style.setProperty('--reader-arabic-font', `'${ARABIC_FONT_FAMILIES[sizes.arabicFont]}'`);
    document.documentElement.style.setProperty('--reader-line-height', String(LINE_HEIGHT_VALUES[sizes.lineHeight]));
  }
  listeners.forEach((l) => l());
}

export function getFontSizes(): FontSizes {
  return current;
}

export async function readFontSizes(store: SettingsStore = appStore): Promise<FontSizes> {
  const out = { ...FONT_SIZE_DEFAULTS };
  for (const area of FONT_AREAS) {
    try {
      const v = await store.get(FONT_SIZE_KEYS[area]);
      if (isFontSize(v)) out[area] = v;
    } catch {
      /* unreadable: the default stands */
    }
  }
  try {
    const font = await store.get(ARABIC_FONT_KEY);
    if (isArabicFont(font)) out.arabicFont = font;
    const lineHeight = await store.get(LINE_HEIGHT_KEY);
    if (isLineHeight(lineHeight)) out.lineHeight = lineHeight;
    const marks = await store.get(EDITOR_MARKS_KEY);
    if (isEditorMarks(marks)) out.editorMarks = marks;
  } catch {
    /* unreadable: the defaults stand */
  }
  return out;
}

/** Applies the sizes and saves them. */
export async function saveFontSizes(sizes: FontSizes, store: SettingsStore = appStore): Promise<void> {
  applyFontSizes(sizes);
  for (const area of FONT_AREAS) {
    try {
      await store.set(FONT_SIZE_KEYS[area], sizes[area]);
    } catch (err) {
      console.warn('Failed to save font size:', area, err);
    }
  }
  try {
    await store.set(ARABIC_FONT_KEY, sizes.arabicFont);
    await store.set(LINE_HEIGHT_KEY, sizes.lineHeight);
    await store.set(EDITOR_MARKS_KEY, sizes.editorMarks);
  } catch (err) {
    console.warn('Failed to save the reader font or line height:', err);
  }
}

/** At startup: the saved sizes, put in force. */
export async function restoreFontSizes(store: SettingsStore = appStore): Promise<void> {
  applyFontSizes(await readFontSizes(store));
}

/** The sizes in force, following every change. */
export function useFontSizes(): FontSizes {
  return useSyncExternalStore(subscribe, getFontSizes, getFontSizes);
}

/** The factor an area's text is multiplied by. */
export function useFontScale(area: FontArea): number {
  return FONT_SCALES[useFontSizes()[area]];
}

/** A row's height at an area's size: a fixed-height row grows with its text. */
export function scaledRowHeight(base: number, scale: number): number {
  return Math.round(base * scale);
}
