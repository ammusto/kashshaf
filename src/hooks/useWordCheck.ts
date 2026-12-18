import { useEffect, useReducer, useRef, useState } from 'react';
import type { SearchAPI } from '../api';
import type { FormCheck, WordField } from '../types/passage';

/** How long after the last keystroke a value is looked up. */
export const CHECK_DELAY_MS = 200;
const KEPT = 400;

/**
 * Answers by field and value, for the session: reopening a term box, or the
 * summary line of one that is closed, asks nothing again. One map per API,
 * since the desktop can move between its own corpus and the server's.
 */
const answers = new WeakMap<object, Map<string, FormCheck>>();

function answersOf(api: SearchAPI): Map<string, FormCheck> {
  let map = answers.get(api);
  if (!map) answers.set(api, (map = new Map()));
  return map;
}

const keyOf = (field: WordField, value: string) => `${field}|${value.trim()}`;

/** What is already known of a value; undefined when it has not been looked up. */
export function knownCheck(api: SearchAPI, field: WordField, value: string): FormCheck | undefined {
  return answersOf(api).get(keyOf(field, value));
}

/**
 * Look a typed value up, 200 ms after the last keystroke, in the corpus's
 * word list (never by searching). A reply for a value that is no longer in
 * the box is kept for later but not shown.
 */
export function useWordCheck(api: SearchAPI, field: WordField, value: string): FormCheck | null {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const trimmed = value.trim();
  const known = trimmed ? knownCheck(api, field, trimmed) : undefined;
  useEffect(() => {
    if (!trimmed || knownCheck(api, field, trimmed)) return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .checkWordForm(field, trimmed, true)
        .then((check) => {
          const map = answersOf(api);
          if (map.size >= KEPT) map.delete(map.keys().next().value as string);
          map.set(keyOf(field, trimmed), check);
          if (current) refresh();
        })
        .catch((err) => console.warn('word check failed:', err));
    }, CHECK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, field, trimmed]);
  return known ?? null;
}

/** A value the corpus has nowhere: some word of it is on no page. */
export function isMissing(check: FormCheck | null | undefined): boolean {
  return !!check && (check.words.length === 0 || check.words.some((w) => w.pages === 0));
}

/** Whether a press outside the element has happened while `open`. */
export function useClickOutside(open: boolean, onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const [handler] = useState(() => ({ run: onOutside }));
  handler.run = onOutside;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) handler.run();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, handler]);
  return ref;
}
