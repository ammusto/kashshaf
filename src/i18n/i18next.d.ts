import 'i18next';
import type { en } from './resources';

// Every t() call is checked against the English files: a missing key, or a
// key in the wrong namespace, is a type error.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'app';
    resources: typeof en;
  }
}
