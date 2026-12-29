import { useTranslation } from 'react-i18next';
import { TOC_ROW_HEIGHT } from '@kashshaf/shared';
import { ROW_HEIGHT } from '../../constants/search';
import {
  ARABIC_FONTS,
  ARABIC_FONT_FAMILIES,
  FONT_AREAS,
  FONT_SCALES,
  FONT_SIZES,
  LINE_HEIGHTS,
  LINE_HEIGHT_VALUES,
  scaledRowHeight,
  type ArabicFont,
  type FontArea,
  type FontSizes,
  type LineHeight,
} from '../../utils/fontSizes';

/** A face first, then the app's own for whatever it lacks. */
const arabicStack = (font: ArabicFont) => `'${ARABIC_FONT_FAMILIES[font]}', 'Scheherazade New', sans-serif`;

/** Text in px at the size being chosen, whatever sizes are in force around the example. */
const px = (base: number, scale: number) => `${Math.round(base * scale * 100) / 100}px`;

/**
 * Each area's example is a piece of that area as the app draws it, at the
 * size being chosen. The Arabic is the corpus's own: al-Sulamī's Ṭabaqāt
 * al-ṣūfiyya (p. 23, on al-Fuḍayl b. ʿIyāḍ) for the reader, the result row
 * and the contents; al-Jāḥiẓ's al-Bayān wa-l-tabyīn for the text browser.
 */
function Sample({ area, scale, font, lineHeight }: { area: FontArea; scale: number; font: ArabicFont; lineHeight: LineHeight }) {
  const { t } = useTranslation('app');
  const { t: tc, i18n } = useTranslation('catalog');
  if (area === 'ui') {
    // The sidebar's mode buttons: they answer the pointer, and do nothing.
    return (
      <div className="flex gap-1 w-72 max-w-full mx-auto my-3" style={{ height: px(36, scale) }}>
        {(['boolean', 'proximity'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            tabIndex={-1}
            style={{ fontSize: px(14, scale) }}
            className="flex-1 rounded font-semibold bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light transition-colors"
          >
            {t(`sidebar.${mode}`)}
          </button>
        ))}
      </div>
    );
  }
  if (area === 'reader') {
    return (
      <p
        dir="rtl"
        className="px-4 py-2 text-app-text-primary text-right"
        style={{ fontSize: px(20, scale), fontFamily: arabicStack(font), lineHeight: LINE_HEIGHT_VALUES[lineHeight] }}
      >
        حَدثنِي أَبُو عُبَيْدَة بن الفضيل بن عِيَاض قَالَ أَبى فُضَيْل ابْن عِيَاض بن مَسْعُود بن بشر يكنى بِأبي عَليّ من بني تَمِيم من بني
        يَرْبُوع من أنفسهم ولد بسمرقند وَنَشَأ بأبيورد وَالْأَصْل من الْكُوفَة
      </p>
    );
  }
  if (area === 'results') {
    // A result row: page, snippet with its match, title.
    return (
      <div
        dir="ltr"
        className="w-full px-4 flex items-center gap-3 bg-white hover:bg-app-row-hover transition-colors"
        style={{ height: scaledRowHeight(ROW_HEIGHT, scale) }}
      >
        <span className="w-8 flex-shrink-0 text-center text-app-text-primary" style={{ fontSize: px(14, scale) }}>
          23
        </span>
        <div className="flex-1 min-w-0 self-stretch flex items-center border-l border-app-border-light pl-3">
          <p
            dir="rtl"
            className="flex-1 min-w-0 text-app-text-primary truncate font-arabic text-right leading-relaxed"
            style={{ fontSize: px(18, scale) }}
          >
            … بن شماس قَالَ سَمِعت{' '}
            <span className="bg-red-100 text-red-700 font-semibold px-0.5 rounded">الفضيل</span> بن عِيَاض يَقُول ولدت بسمرقند
            ونشأت بأبيورد وَرَأَيْت بسمرقند عشرَة آلَاف جوزة بدرهم
          </p>
        </div>
        <div className="w-32 flex-shrink-0 min-w-0 self-stretch flex items-center border-l border-app-border-light pl-3">
          <p
            dir="rtl"
            className="flex-1 min-w-0 font-medium text-app-text-primary truncate text-right font-arabic"
            style={{ fontSize: px(16, scale) }}
          >
            طبقات الصوفية
          </p>
        </div>
      </div>
    );
  }
  if (area === 'toc') {
    // Two headings that follow one another in the book, stacked as the contents pane stacks them.
    const headings = [
      { title: 'الطَّبَقَة الأولى', page: '22' },
      { title: 'الطَّبَقَة الثَّانِيَة من أَئِمَّة الصُّوفِيَّة', page: '129' },
    ];
    return (
      <div className="w-full py-1 bg-white" style={{ fontFamily: arabicStack(font) }}>
        {headings.map((h) => (
          <div
            key={h.page}
            dir="rtl"
            className="flex items-center gap-2 ps-9 pe-3 hover:bg-app-row-hover transition-colors"
            style={{ height: scaledRowHeight(TOC_ROW_HEIGHT, scale) }}
          >
            <span className="flex-1 min-w-0 leading-loose truncate text-right" style={{ fontSize: px(18, scale) }}>
              {h.title}
            </span>
            <span dir="ltr" className="text-[11px] text-app-text-secondary tabular-nums shrink-0">
              {h.page}
            </span>
          </div>
        ))}
      </div>
    );
  }
  // Browse Texts: its column headings, and one row under them.
  return (
    <div dir="rtl" className="w-full bg-white">
      <div
        className="px-4 flex items-center border-b border-app-border-light font-semibold text-app-text-secondary"
        style={{ height: px(40, scale), fontSize: px(14, scale) }}
      >
        <div className="w-[36%] h-full px-2 flex items-center justify-center border-e border-app-border-medium">
          <span className="truncate">{tc('common.columns.title')}</span>
        </div>
        <div className="w-[30%] h-full px-2 flex items-center justify-center border-e border-app-border-medium">
          <span className="truncate">{tc('common.columns.author')}</span>
        </div>
        <div className="w-[16%] h-full px-2 flex items-center justify-center border-e border-app-border-medium">
          <span className="truncate">{tc('common.columns.death')}</span>
        </div>
        <div className="w-[18%] h-full px-2 flex items-center justify-center">
          <span className="truncate">{tc('common.columns.subject')}</span>
        </div>
      </div>
      <div
        className="px-4 flex items-center hover:bg-app-row-hover transition-colors"
        style={{ height: scaledRowHeight(48, scale) }}
      >
        <div className="w-[36%] h-full flex items-center justify-center px-2 overflow-hidden whitespace-nowrap border-e border-app-border-light font-arabic leading-loose text-app-text-primary" style={{ fontSize: px(24, scale) }}>
          البيان والتبيين
        </div>
        <div className="w-[30%] h-full flex items-center justify-center px-2 overflow-hidden whitespace-nowrap border-e border-app-border-light font-arabic leading-loose text-app-text-secondary" style={{ fontSize: px(24, scale) }}>
          الجاحظ
        </div>
        <div className="w-[16%] h-full flex items-center justify-center px-2 overflow-hidden whitespace-nowrap border-e border-app-border-light text-app-text-primary" style={{ fontSize: px(16, scale) }}>
          255
        </div>
        {/* The subject is in the interface's language, as in the real table. */}
        <div className="w-[18%] px-2 truncate text-center text-app-text-primary" style={{ fontSize: px(16, scale) }}>
          {i18n.resolvedLanguage?.startsWith('ar') ? 'الأدب' : 'Adab'}
        </div>
      </div>
    </div>
  );
}

interface DisplaySettingsProps {
  /** The sizes being chosen: not in force until applied. */
  draft: FontSizes;
  onChange: (draft: FontSizes) => void;
}

/** A slider of a few named stops: a notch under each, and its name under that. */
function NotchSlider<T extends string>({
  options,
  value,
  onChange,
  label,
  labelledBy,
}: {
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  label: (option: T) => string;
  labelledBy: string;
}) {
  return (
    <>
      <input
        type="range"
        min={0}
        max={options.length - 1}
        step={1}
        value={options.indexOf(value)}
        onChange={(e) => onChange(options[Number(e.target.value)])}
        aria-labelledby={labelledBy}
        aria-valuetext={label(value)}
        className="block w-full accent-app-brand cursor-pointer"
      />
      {/* The notches, each under where the thumb stops, and what each one is. */}
      <div className="flex justify-between px-[7px]" aria-hidden="true">
        {options.map((o) => (
          <span key={o} className={`w-0.5 h-1.5 rounded-full ${o === value ? 'bg-app-brand' : 'bg-app-border-strong'}`} />
        ))}
      </div>
      <div className="relative h-6 mx-[8px] mt-1">
        {options.map((o, i) => (
          <button
            key={o}
            type="button"
            tabIndex={-1}
            onClick={() => onChange(o)}
            style={{ insetInlineStart: `${(i / (options.length - 1)) * 100}%` }}
            className={`absolute top-0 whitespace-nowrap text-[13px] transition-colors ${
              i === 0
                ? '-ms-[8px]'
                : i === options.length - 1
                  ? '-translate-x-full rtl:translate-x-full ms-[8px]'
                  : '-translate-x-1/2 rtl:translate-x-1/2'
            } ${o === value ? 'text-app-text-primary font-medium' : 'text-app-text-secondary hover:text-app-text-primary'}`}
          >
            {label(o)}
          </button>
        ))}
      </div>
    </>
  );
}

const HEADING = 'text-base font-semibold text-app-text-primary';
const SAMPLE_BOX = 'min-h-14 mb-2 flex flex-col justify-center overflow-hidden rounded-lg border-[0.5px] border-app-border-medium bg-white';

/**
 * Settings > Display. First the reader's type: the Arabic face of the reader
 * and the contents pane, and the reader's line height. Then the text size of
 * each part of the app, a slider of four notches each, with an example above
 * it as chosen.
 */
export function DisplaySettings({ draft, onChange }: DisplaySettingsProps) {
  const { t } = useTranslation('system');
  const sample = (area: FontArea) => (
    <Sample area={area} scale={FONT_SCALES[draft[area]]} font={draft.arabicFont} lineHeight={draft.lineHeight} />
  );
  return (
    <div className="space-y-5" data-testid="display-settings">
      <div data-testid="arabic-font">
        <div className="flex items-baseline justify-between gap-3 mb-1.5">
          <span id="arabic-font-label" className={HEADING}>
            {t('settings.display.arabicFont')}
          </span>
          <span className="text-xs text-app-text-secondary">{t('settings.display.arabicFontScope')}</span>
        </div>
        <div role="radiogroup" aria-labelledby="arabic-font-label" className="grid grid-cols-2 gap-2">
          {ARABIC_FONTS.map((font) => {
            const chosen = draft.arabicFont === font;
            return (
              <button
                key={font}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => onChange({ ...draft, arabicFont: font })}
                className={`px-3 py-2 rounded-lg text-start transition-colors ${
                  chosen
                    ? 'bg-app-surface-variant outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                    : 'bg-white hover:bg-app-row-hover border border-app-border-light'
                }`}
              >
                <span className="block text-xs text-app-text-secondary">
                  {ARABIC_FONT_FAMILIES[font]}
                  {font === ARABIC_FONTS[0] && ` (${t('settings.display.sizes.normal')})`}
                </span>
                {/* The opening of the Ṭabaqāt passage below, in this face. */}
                <span dir="rtl" className="block text-xl leading-loose text-app-text-primary truncate" style={{ fontFamily: arabicStack(font) }}>
                  حَدثنِي أَبُو عُبَيْدَة بن الفضيل
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div data-testid="line-height">
        <div className="flex items-baseline justify-between gap-3 mb-1.5">
          <span id="line-height-label" className={HEADING}>
            {t('settings.display.lineHeight')}
          </span>
          <span className="text-xs text-app-text-secondary">{t(`settings.display.lineHeights.${draft.lineHeight}`)}</span>
        </div>
        <div className={SAMPLE_BOX} data-testid="line-height-sample">
          {sample('reader')}
        </div>
        <NotchSlider
          options={LINE_HEIGHTS}
          value={draft.lineHeight}
          onChange={(lineHeight) => onChange({ ...draft, lineHeight })}
          label={(o) => t(`settings.display.lineHeights.${o}`)}
          labelledBy="line-height-label"
        />
      </div>

      {/* Editors' marks: the choice is off for now, and the reader draws them small.
      <div data-testid="editor-marks">
        <div className="mb-1.5">
          <span id="editor-marks-label" className={HEADING}>
            {t('settings.display.editorMarks.label')}
          </span>
          <p className="text-xs text-app-text-secondary mt-0.5">{t('settings.display.editorMarks.description')}</p>
        </div>
        <div role="radiogroup" aria-labelledby="editor-marks-label" className="flex gap-1 h-9">
          {EDITOR_MARKS.map((mode) => {
            const chosen = draft.editorMarks === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => onChange({ ...draft, editorMarks: mode })}
                className={`flex-1 rounded text-sm font-medium transition-colors ${
                  chosen
                    ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                    : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
                }`}
              >
                {t(`settings.display.editorMarks.${mode}`)}
              </button>
            );
          })}
        </div>
      </div>
      */}

      {FONT_AREAS.map((area) => {
        const size = draft[area];
        const labelId = `font-size-${area}`;
        return (
          <div key={area} data-testid={`font-size-${area}`}>
            <div className="flex items-baseline justify-between gap-3 mb-1.5">
              <span id={labelId} className={HEADING}>
                {t(`settings.display.areas.${area}`)}
              </span>
              <span className="text-xs text-app-text-secondary">{t(`settings.display.sizes.${size}`)}</span>
            </div>
            <div className={area === 'ui' ? 'min-h-14 mb-2 flex flex-col justify-center overflow-hidden' : SAMPLE_BOX} data-testid={`font-sample-${area}`}>
              {sample(area)}
            </div>
            <NotchSlider
              options={FONT_SIZES}
              value={size}
              onChange={(next) => onChange({ ...draft, [area]: next })}
              label={(o) => t(`settings.display.sizes.${o}`)}
              labelledBy={labelId}
            />
          </div>
        );
      })}
    </div>
  );
}
