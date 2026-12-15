import { describe, it, expect, vi, beforeEach } from 'vitest';

const settings = new Map<string, string>();
vi.mock('../utils/storage', () => ({
  isWebTarget: false,
  getUserSetting: vi.fn(async (k: string) => settings.get(k) ?? null),
  setUserSetting: vi.fn(async (k: string, v: string) => { settings.set(k, v); }),
}));

import i18n, { setLanguage, restoreLanguage } from './index';

beforeEach(async () => {
  settings.clear();
  await i18n.changeLanguage('en');
});

describe('the interface language in settings.db', () => {
  it('is saved when the language is switched', async () => {
    setLanguage('fr');
    await vi.waitFor(() => expect(settings.get('language')).toBe('fr'));
    expect(i18n.language).toBe('fr');
  });

  it('is applied at startup when it differs from the language in use', async () => {
    settings.set('language', 'ar');
    await restoreLanguage();
    expect(i18n.language).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('ignores a value that is not a language, and adopts a language chosen before the setting existed', async () => {
    settings.set('language', 'xx');
    await i18n.changeLanguage('de');
    await restoreLanguage();
    expect(i18n.language).toBe('de');
    expect(settings.get('language')).toBe('de');
  });
});
