import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useLinkedScroll } from './useLinkedScroll';
import type { ContinuousReaderHandle } from '../components/reader/ContinuousReader';

function reader() {
  const el = document.createElement('div');
  const handle: ContinuousReaderHandle = {
    goTo: vi.fn(),
    scrollByLinked: vi.fn((d: number) => d),
    scrollElement: () => el,
  };
  return { el, handle, ref: { current: handle as ContinuousReaderHandle | null } };
}

/** The steps a reader was moved by, in order. */
const steps = (r: ReturnType<typeof reader>) =>
  (r.handle.scrollByLinked as unknown as { mock: { calls: [number][] } }).mock.calls.map(([d]) => d);
const total = (r: ReturnType<typeof reader>) => steps(r).reduce((a, b) => a + b, 0);

describe('linked scrolling', () => {
  it('moves the other reader by the same distance, whichever is scrolled', async () => {
    const main = reader();
    const second = reader();
    const { result } = renderHook(() => useLinkedScroll(true, main.ref, second.ref, 'a'));
    result.current.onMainScroll(120);
    await waitFor(() => expect(total(second)).toBeCloseTo(120, 0));
    result.current.onSecondScroll(-40);
    await waitFor(() => expect(total(main)).toBeCloseTo(-40, 0));
  });

  it('spreads a step over several frames, so the pane that follows does not jump', async () => {
    const main = reader();
    const second = reader();
    const { result } = renderHook(() => useLinkedScroll(true, main.ref, second.ref, 'a'));
    result.current.onMainScroll(100);
    // It starts at once, with part of the way.
    expect(steps(second)).toHaveLength(1);
    expect(steps(second)[0]).toBeLessThan(60);
    await waitFor(() => expect(total(second)).toBeCloseTo(100, 0));
    expect(steps(second).length).toBeGreaterThan(2);
  });

  it('drops what is still to go when the readers are unlinked or the followed pane is scrolled', () => {
    const main = reader();
    const second = reader();
    const raf = vi.spyOn(window, 'cancelAnimationFrame');
    const { result, rerender } = renderHook(({ on }) => useLinkedScroll(on, main.ref, second.ref, 'a'), { initialProps: { on: true } });
    result.current.onMainScroll(100);
    result.current.onSecondScroll(10);
    expect(raf).toHaveBeenCalledTimes(1);
    rerender({ on: false });
    expect(raf).toHaveBeenCalledTimes(2);
    raf.mockRestore();
  });

  it('moves nothing while the readers are not linked', () => {
    const main = reader();
    const second = reader();
    const { result } = renderHook(() => useLinkedScroll(false, main.ref, second.ref, 'a'));
    result.current.onMainScroll(120);
    expect(second.handle.scrollByLinked).not.toHaveBeenCalled();
  });

  it('with Shift, the wheel scrolls one reader alone', () => {
    const main = reader();
    const second = reader();
    const { result } = renderHook(() => useLinkedScroll(true, main.ref, second.ref, 'a'));
    const wheel = new WheelEvent('wheel', { deltaY: 90, shiftKey: true, cancelable: true });
    main.el.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(main.el.scrollTop).toBe(90);
    // The scroll it caused is not passed on.
    result.current.onMainScroll(90);
    expect(second.handle.scrollByLinked).not.toHaveBeenCalled();
  });
});
