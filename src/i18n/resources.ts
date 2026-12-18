/**
 * The interface text, one JSON file per namespace and language.
 *
 * English is the source language: its files define the keys, and the
 * `CustomTypeOptions` in `i18next.d.ts` types every `t()` call against them,
 * so a key that does not exist fails the type check. Another language adds a
 * folder `src/locales/<code>/` with the same files, plus its entry below; a
 * key it lacks falls back to English.
 */
import en_app from '../locales/en/app.json';
import en_catalog from '../locales/en/catalog.json';
import en_help from '../locales/en/help.json';
import en_history from '../locales/en/history.json';
import en_reader from '../locales/en/reader.json';
import en_results from '../locales/en/results.json';
import en_search from '../locales/en/search.json';
import en_system from '../locales/en/system.json';
import en_variants from '../locales/en/variants.json';
import fr_app from '../locales/fr/app.json';
import fr_catalog from '../locales/fr/catalog.json';
import fr_help from '../locales/fr/help.json';
import fr_history from '../locales/fr/history.json';
import fr_reader from '../locales/fr/reader.json';
import fr_results from '../locales/fr/results.json';
import fr_search from '../locales/fr/search.json';
import fr_system from '../locales/fr/system.json';
import fr_variants from '../locales/fr/variants.json';
import de_app from '../locales/de/app.json';
import de_catalog from '../locales/de/catalog.json';
import de_help from '../locales/de/help.json';
import de_history from '../locales/de/history.json';
import de_reader from '../locales/de/reader.json';
import de_results from '../locales/de/results.json';
import de_search from '../locales/de/search.json';
import de_system from '../locales/de/system.json';
import de_variants from '../locales/de/variants.json';
import es_app from '../locales/es/app.json';
import es_catalog from '../locales/es/catalog.json';
import es_help from '../locales/es/help.json';
import es_history from '../locales/es/history.json';
import es_reader from '../locales/es/reader.json';
import es_results from '../locales/es/results.json';
import es_search from '../locales/es/search.json';
import es_system from '../locales/es/system.json';
import es_variants from '../locales/es/variants.json';
import it_app from '../locales/it/app.json';
import it_catalog from '../locales/it/catalog.json';
import it_help from '../locales/it/help.json';
import it_history from '../locales/it/history.json';
import it_reader from '../locales/it/reader.json';
import it_results from '../locales/it/results.json';
import it_search from '../locales/it/search.json';
import it_system from '../locales/it/system.json';
import it_variants from '../locales/it/variants.json';
import ar_app from '../locales/ar/app.json';
import ar_catalog from '../locales/ar/catalog.json';
import ar_help from '../locales/ar/help.json';
import ar_history from '../locales/ar/history.json';
import ar_reader from '../locales/ar/reader.json';
import ar_results from '../locales/ar/results.json';
import ar_search from '../locales/ar/search.json';
import ar_system from '../locales/ar/system.json';
import ar_variants from '../locales/ar/variants.json';
import { sharedLocales } from '@kashshaf/shared';

export const en = {
  app: en_app,
  catalog: en_catalog,
  help: en_help,
  history: en_history,
  reader: en_reader,
  results: en_results,
  search: en_search,
  system: en_system,
  variants: en_variants,
  shared: sharedLocales.en,
} as const;

export const namespaces = Object.keys(en) as (keyof typeof en)[];

export const resources = {
  en,
  fr: {
    app: fr_app,
    catalog: fr_catalog,
    help: fr_help,
    history: fr_history,
    reader: fr_reader,
    results: fr_results,
    search: fr_search,
    system: fr_system,
    variants: fr_variants,
    shared: sharedLocales.fr,
  },
  de: {
    app: de_app,
    catalog: de_catalog,
    help: de_help,
    history: de_history,
    reader: de_reader,
    results: de_results,
    search: de_search,
    system: de_system,
    variants: de_variants,
    shared: sharedLocales.de,
  },
  es: {
    app: es_app,
    catalog: es_catalog,
    help: es_help,
    history: es_history,
    reader: es_reader,
    results: es_results,
    search: es_search,
    system: es_system,
    variants: es_variants,
    shared: sharedLocales.es,
  },
  it: {
    app: it_app,
    catalog: it_catalog,
    help: it_help,
    history: it_history,
    reader: it_reader,
    results: it_results,
    search: it_search,
    system: it_system,
    variants: it_variants,
    shared: sharedLocales.it,
  },
  ar: {
    app: ar_app,
    catalog: ar_catalog,
    help: ar_help,
    history: ar_history,
    reader: ar_reader,
    results: ar_results,
    search: ar_search,
    system: ar_system,
    variants: ar_variants,
    shared: sharedLocales.ar,
  },
} as const;
