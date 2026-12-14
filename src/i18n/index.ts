/**
 * Localization: i18next with react-i18next.
 *
 * The translations are bundled, not fetched, so initialisation is
 * synchronous: the first render, and every test, already has the text.
 * Components use `useTranslation('<namespace>')`; code outside React (hooks'
 * helpers, utils) uses `i18n.t(...)` at the moment it builds the text, never
 * at module load, so a change of language reaches it.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { namespaces, resources } from './resources';

export type Language = keyof typeof resources;

/** The interface languages, in the order a picker lists them; each with its own name for itself. */
export const LANGUAGES: { code: Language; name: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', name: 'English', dir: 'ltr' },
  { code: 'ar', name: 'العربية', dir: 'rtl' },
  { code: 'fr', name: 'Français', dir: 'ltr' },
  { code: 'de', name: 'Deutsch', dir: 'ltr' },
  { code: 'es', name: 'Español', dir: 'ltr' },
  { code: 'it', name: 'Italiano', dir: 'ltr' },
];

const STORAGE_KEY = 'kashshaf_language';

function storedLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved in resources) return saved as Language;
  } catch {
    // No storage (tests, private mode): the default.
  }
  return 'en';
}

/** The page's `lang` and `dir` follow the interface language. */
function applyToDocument(lng: string) {
  if (typeof document === 'undefined') return;
  const dir = LANGUAGES.find((l) => l.code === lng)?.dir ?? 'ltr';
  document.documentElement.lang = lng;
  document.documentElement.dir = dir;
}

i18n.on('languageChanged', applyToDocument);

void i18n.use(initReactI18next).init({
  resources,
  lng: storedLanguage(),
  fallbackLng: 'en',
  supportedLngs: LANGUAGES.map((l) => l.code),
  ns: namespaces,
  defaultNS: 'app',
  // Bundled resources: initialise synchronously.
  initAsync: false,
  interpolation: {
    // React escapes already.
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
  returnNull: false,
});

/** Switch the interface language and remember it. */
export function setLanguage(lng: Language) {
  try {
    localStorage.setItem(STORAGE_KEY, lng);
  } catch {
    // Not remembered; still switched.
  }
  void i18n.changeLanguage(lng);
}

export default i18n;
