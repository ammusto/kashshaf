/**
 * The shared components' text, in the `shared` i18next namespace.
 *
 * The package does not create an i18next instance: the app registers these
 * with its own, as namespace `shared`, and the components call
 * `useTranslation('shared')`.
 */
import en from './locales/en.json';
import fr from './locales/fr.json';
import de from './locales/de.json';
import es from './locales/es.json';
import it from './locales/it.json';
import ar from './locales/ar.json';

export const sharedEn = en;

/** Every language's file, by code. */
export const sharedLocales = { en, fr, de, es, it, ar } as const;
