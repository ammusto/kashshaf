import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { SettingsModal } from './SettingsModal';
import { FONT_SIZE_DEFAULTS, applyFontSizes, getFontSizes, readFontSizes, saveFontSizes, scaledRowHeight } from '../../utils/fontSizes';

/**
 * Settings > Display: a slider of four notches for the text of each part of
 * the app, with an example above it. Nothing is in force until Apply; closing
 * with a choice not applied asks whether to apply it.
 */
vi.mock('../../contexts/OperatingModeContext', () => ({
  useOperatingMode: () => ({ capabilities: null, refreshCapabilities: vi.fn() }),
}));

const ui = { autoCollapseSidebar: false, autoShowToc: false, showExperimental: false };

function open() {
  const onClose = vi.fn();
  render(<SettingsModal onClose={onClose} isOnlineMode ui={ui} onUiChange={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Display' }));
  return { onClose };
}

const slider = (area: string) => within(screen.getByTestId(`font-size-${area}`)).getByRole('slider');
const scaleOf = (area: string) => document.documentElement.style.getPropertyValue(`--font-scale-${area}`);

beforeEach(() => {
  applyFontSizes(FONT_SIZE_DEFAULTS);
});

describe('Settings > Display', () => {
  it('has a slider and an example for each of the five areas, the Arabic ones in Arabic', () => {
    open();
    for (const area of ['ui', 'reader', 'results', 'toc', 'browser']) {
      expect(slider(area)).toHaveValue('1');
      expect(screen.getByTestId(`font-sample-${area}`)).not.toBeEmptyDOMElement();
    }
    expect(screen.getByTestId('font-sample-ui')).toHaveTextContent('Boolean');
    expect(screen.getByTestId('font-sample-reader').querySelector('[dir="rtl"]')).not.toBeNull();
  });

  it('resizes the example as the slider moves, and nothing else until Apply', () => {
    open();
    const sample = () => screen.getByTestId('font-sample-reader').querySelector('p') as HTMLElement;
    expect(sample().style.fontSize).toBe('20px');
    fireEvent.change(slider('reader'), { target: { value: '3' } });
    expect(sample().style.fontSize).toBe('26px');
    expect(getFontSizes().reader).toBe('normal');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(getFontSizes().reader).toBe('muchLarger');
    expect(scaleOf('reader')).toBe('1.3');
    expect(scaleOf('ui')).toBe('1');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('closes at once when nothing is waiting to be applied', () => {
    const { onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before closing with a choice not applied: Yes applies it', () => {
    const { onClose } = open();
    fireEvent.change(slider('results'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Apply unsaved settings?');
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getFontSizes().results).toBe('smaller');
  });

  it('No closes and leaves the sizes as they were', () => {
    const { onClose } = open();
    fireEvent.change(slider('toc'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Close'));
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getFontSizes().toc).toBe('normal');
  });

  it('Cancel, and Escape, go back to the settings with the choice kept', () => {
    const { onClose } = open();
    fireEvent.change(slider('browser'), { target: { value: '2' } });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByTestId('settings-backdrop'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(slider('browser')).toHaveValue('2');
  });
});

describe('Settings > Display: the reader\'s Arabic font and line height', () => {
  const css = (name: string) => document.documentElement.style.getPropertyValue(name);

  it('offers four faces, the app\'s own chosen, and puts the chosen one in force on Apply', () => {
    open();
    const faces = within(screen.getByTestId('arabic-font')).getAllByRole('radio');
    expect(faces).toHaveLength(4);
    expect(faces[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(screen.getByTestId('arabic-font')).getByRole('radio', { name: /Amiri/ }));
    // The reader and contents examples are drawn in it; nothing is in force yet.
    expect((screen.getByTestId('font-sample-reader').querySelector('p') as HTMLElement).style.fontFamily).toContain('Amiri');
    expect(css('--reader-arabic-font')).toBe("'Scheherazade New'");
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(css('--reader-arabic-font')).toBe("'Amiri'");
    expect(getFontSizes().arabicFont).toBe('amiri');
  });

  it('has a line height slider of four stops, shown in its example and in force on Apply', () => {
    open();
    const lineHeight = within(screen.getByTestId('line-height')).getByRole('slider');
    expect(lineHeight).toHaveValue('1');
    fireEvent.change(lineHeight, { target: { value: '3' } });
    expect((screen.getByTestId('line-height-sample').querySelector('p') as HTMLElement).style.lineHeight).toBe('2.2');
    expect(css('--reader-line-height')).toBe('1.8');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(css('--reader-line-height')).toBe('2.2');
  });

  it('a font not applied is asked about on closing, as a size is', () => {
    const { onClose } = open();
    fireEvent.click(within(screen.getByTestId('arabic-font')).getByRole('radio', { name: /Noto Naskh/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('the editors\' marks are not offered for now: drawn small, and still saved under reader.editor_marks', async () => {
    open();
    expect(screen.queryByTestId('editor-marks')).toBeNull();
    expect(getFontSizes().editorMarks).toBe('small');
    const data = new Map<string, string>();
    const store = { get: async (k: string) => data.get(k) ?? null, set: async (k: string, v: string) => void data.set(k, v) };
    await saveFontSizes({ ...FONT_SIZE_DEFAULTS, editorMarks: 'source' }, store);
    expect(data.get('reader.editor_marks')).toBe('source');
    expect((await readFontSizes(store)).editorMarks).toBe('source');
  });

  it('are saved and read back', async () => {
    const data = new Map<string, string>();
    const store = { get: async (k: string) => data.get(k) ?? null, set: async (k: string, v: string) => void data.set(k, v) };
    await saveFontSizes({ ...FONT_SIZE_DEFAULTS, arabicFont: 'notoSans', lineHeight: 'compact' }, store);
    expect(data.get('ui.reader.arabic_font')).toBe('notoSans');
    expect(data.get('ui.reader.line_height')).toBe('compact');
    expect(await readFontSizes(store)).toEqual({ ...FONT_SIZE_DEFAULTS, arabicFont: 'notoSans', lineHeight: 'compact' });
  });
});

describe('Settings > Display: back to the defaults', () => {
  it('Default asks first, and Cancel leaves everything as it is', () => {
    applyFontSizes({ ...FONT_SIZE_DEFAULTS, reader: 'larger', arabicFont: 'amiri' });
    open();
    fireEvent.click(screen.getByTestId('display-defaults'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Are you sure you want to reset to application defaults?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(getFontSizes().reader).toBe('larger');
  });

  it('Reset puts the application\'s own settings in force at once', () => {
    applyFontSizes({ ...FONT_SIZE_DEFAULTS, reader: 'larger', arabicFont: 'amiri', lineHeight: 'loose' });
    open();
    fireEvent.click(screen.getByTestId('display-defaults'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(getFontSizes()).toEqual(FONT_SIZE_DEFAULTS);
    expect(slider('reader')).toHaveValue('1');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('the largest size is called Largest', () => {
    open();
    expect(within(screen.getByTestId('font-size-ui')).getByText('Largest')).toBeInTheDocument();
  });
});

describe('the saved text sizes', () => {
  it('are written a key an area, and read back; anything else read is the default', async () => {
    const data = new Map<string, string>();
    const store = { get: async (k: string) => data.get(k) ?? null, set: async (k: string, v: string) => void data.set(k, v) };
    await saveFontSizes({ ...FONT_SIZE_DEFAULTS, reader: 'larger', ui: 'smaller' }, store);
    expect(data.get('ui.font_size.reader')).toBe('larger');
    data.set('ui.font_size.toc', 'enormous');
    expect(await readFontSizes(store)).toEqual({ ...FONT_SIZE_DEFAULTS, reader: 'larger', ui: 'smaller' });
  });

  it('a fixed-height row grows and shrinks with its text', () => {
    expect(scaledRowHeight(38, 1)).toBe(38);
    expect(scaledRowHeight(38, 1.3)).toBe(49);
    expect(scaledRowHeight(48, 0.9)).toBe(43);
  });
});
