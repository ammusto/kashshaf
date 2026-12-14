import { describe, expect, it } from 'vitest';
import { resources } from './resources';
import { LANGUAGES } from './index';

/**
 * Every translation is checked against English, the source language.
 * A key English lacks is a typo or a leftover; a `{{value}}` the English
 * string does not have would print literally, and one it has but the
 * translation drops loses information. A key the translation lacks is
 * allowed: it falls back to English.
 */

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

/** The plural base of a key: `items_one` and `items_other` both stand for `items`. */
const PLURAL = /_(zero|one|two|few|many|other)$/;
const base = (key: string) => key.replace(PLURAL, '');

const placeholders = (s: string) => [...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort();
const tags = (s: string) => [...s.matchAll(/<\/?([a-zA-Z0-9]+)\s*\/?>/g)].map((m) => m[1]).sort();

const english = resources.en as unknown as Record<string, Tree>;

describe('the interface languages', () => {
  it('every listed language has resources, and every resource is listed', () => {
    expect(LANGUAGES.map((l) => l.code).sort()).toEqual(Object.keys(resources).sort());
  });

  for (const [lng, bundle] of Object.entries(resources as unknown as Record<string, Record<string, Tree>>)) {
    if (lng === 'en') continue;
    for (const [ns, tree] of Object.entries(bundle)) {
      it(`${lng}/${ns}: keys and placeholders match English`, () => {
        const en = flatten(english[ns] ?? {});
        const enBases = new Set([...en.keys()].map(base));
        for (const [key, value] of flatten(tree)) {
          expect(enBases.has(base(key)), `${lng}/${ns}: "${key}" is not an English key`).toBe(true);
          const source = en.get(key) ?? en.get(`${base(key)}_other`) ?? en.get(base(key));
          if (source === undefined) continue;
          const want = new Set(placeholders(source).filter((p) => p !== 'count'));
          const have = new Set(placeholders(value).filter((p) => p !== 'count'));
          expect([...have].sort(), `${lng}/${ns}: "${key}" placeholders`).toEqual([...want].sort());
          expect(tags(value), `${lng}/${ns}: "${key}" markup`).toEqual(tags(source));
        }
      });
    }
  }
});

describe('the English source', () => {
  it('has no empty strings', () => {
    for (const [ns, tree] of Object.entries(english)) {
      for (const [key, value] of flatten(tree)) {
        expect(value.trim(), `en/${ns}: "${key}" is empty`).not.toBe('');
      }
    }
  });
});

describe('the citation warnings', () => {
  it('every warning sentence in citation.ts is in the shared English file, word for word', async () => {
    const { CITATION_WARNING_LABELS } = await import('@kashshaf/shared');
    const inJson = (english.shared as Tree).citationWarnings as Tree;
    expect(inJson).toEqual(CITATION_WARNING_LABELS);
  });
});

describe('switching language', () => {
  it('changes the text and the page direction, and English restores both', async () => {
    const { default: i18n, setLanguage } = await import('./index');
    setLanguage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(i18n.t('search:form.submit')).not.toBe('Search');
    setLanguage('fr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(i18n.t('search:form.submit')).toBe('Rechercher');
    setLanguage('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(i18n.t('search:form.submit')).toBe('Search');
  });

  it('Arabic picks the plural form the count calls for', async () => {
    const { default: i18n } = await import('./index');
    const forms = [0, 1, 2, 5, 11, 100].map((count) => i18n.t('history:common.textCount', { count, lng: 'ar' }));
    expect(new Set(forms).size).toBeGreaterThanOrEqual(5);
  });
});
