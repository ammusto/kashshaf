import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContinuousReaderHandle } from '../components/reader/ContinuousReader';

type ReaderRef = React.MutableRefObject<ContinuousReaderHandle | null>;

/** How long after a Shift+wheel the panes stay apart, so the scroll it caused is not followed. */
const SOLO_MS = 200;

/** How quickly the following pane closes the distance still to go: about two thirds of it in this time. */
const EASE_MS = 35;

/**
 * Moves one reader after the other.
 *
 * The browser animates the pane being scrolled on every frame; the app hears
 * of it in uneven steps, and a pane moved by those steps visibly jitters. So
 * a distance is not applied as it arrives: it is added to what is still to
 * go, and each frame covers a share of that. The whole distance is covered,
 * a few hundredths of a second late.
 */
class Follower {
  private left = 0;
  private frame: number | null = null;
  private last = 0;

  constructor(private readonly reader: ReaderRef) {}

  add(delta: number) {
    this.left += delta;
    if (this.frame !== null) return;
    // At rest: the first step is taken in this frame, not the next.
    this.last = performance.now() - 16;
    this.step();
  }

  stop() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.left = 0;
  }

  private step = () => {
    this.frame = null;
    const now = performance.now();
    const elapsed = Math.min(100, Math.max(1, now - this.last));
    this.last = now;
    const share = this.left * (1 - Math.exp(-elapsed / EASE_MS));
    // Never less than a pixel, which a browser may round to nothing, and never past the end.
    const size = Math.min(Math.abs(this.left), Math.max(1, Math.abs(share)));
    const wanted = Math.sign(this.left) * size;
    const moved = this.reader.current?.scrollByLinked(wanted) ?? 0;
    // Not moved: the end of the book, or a jump in progress. The rest is not owed.
    if (moved === 0) {
      this.left = 0;
      return;
    }
    // By what it did move: a browser rounds scroll positions, and the rounding must not add up.
    this.left -= moved;
    if (Math.abs(this.left) < 0.5) return;
    this.frame = requestAnimationFrame(this.step);
  };
}

/**
 * Two readers scrolling together.
 *
 * Linked by distance, not by position: when one is scrolled by so many
 * pixels the other moves by as many, from wherever each was when they were
 * linked. A long work and a short one both move at reading pace, where a
 * shared percentage would throw the long one volumes at a time. A jump in
 * one (Go, the contents, a clicked result) moves that one alone, and they
 * go on together from the new pair of places.
 *
 * Shift with the wheel scrolls the pane under the pointer alone, to bring
 * the two back in step.
 *
 * `watch` is what the readers in the refs depend on (the tab in front, the
 * book in the second pane): the Shift+wheel listeners are attached again
 * when it changes.
 */
export function useLinkedScroll(linked: boolean, main: ReaderRef, second: ReaderRef, watch: unknown) {
  const linkedRef = useRef(linked);
  linkedRef.current = linked;
  const soloUntil = useRef(0);

  const [toMain] = useState(() => new Follower(main));
  const [toSecond] = useState(() => new Follower(second));

  const onMainScroll = useCallback((delta: number) => {
    // The pane the user has hold of is not also being moved.
    toMain.stop();
    if (!linkedRef.current || performance.now() < soloUntil.current) return;
    toSecond.add(delta);
  }, [toMain, toSecond]);
  const onSecondScroll = useCallback((delta: number) => {
    toSecond.stop();
    if (!linkedRef.current || performance.now() < soloUntil.current) return;
    toMain.add(delta);
  }, [toMain, toSecond]);

  // Unlinked, or another text in either pane: what was still to go is dropped.
  useEffect(
    () => () => {
      toMain.stop();
      toSecond.stop();
    },
    [linked, watch, toMain, toSecond]
  );

  useEffect(() => {
    if (!linked) return;
    const elements = [main.current?.scrollElement(), second.current?.scrollElement()].filter(
      (el): el is HTMLElement => !!el
    );
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      // With Shift a browser turns the wheel sideways; here it scrolls this pane alone.
      e.preventDefault();
      soloUntil.current = performance.now() + SOLO_MS;
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? (e.currentTarget as HTMLElement).clientHeight : 1;
      (e.currentTarget as HTMLElement).scrollTop += (e.deltaY || e.deltaX) * unit;
    };
    for (const el of elements) el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      for (const el of elements) el.removeEventListener('wheel', onWheel);
    };
  }, [linked, main, second, watch]);

  return { onMainScroll, onSecondScroll };
}
