import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { useEscape } from './useEscape';

function Dialog({ close }: { close: (() => void) | null }) {
  useEscape(close);
  return null;
}
const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });

describe('useEscape', () => {
  it('closes the dialog opened last, then the one beneath it, then nothing', () => {
    const under = vi.fn();
    const over = vi.fn();
    const { rerender } = render(<><Dialog close={under} /><Dialog close={null} /></>);
    rerender(<><Dialog close={under} /><Dialog close={over} /></>);
    escape();
    expect([under.mock.calls.length, over.mock.calls.length]).toEqual([0, 1]);
    rerender(<><Dialog close={under} /><Dialog close={null} /></>);
    escape();
    expect([under.mock.calls.length, over.mock.calls.length]).toEqual([1, 1]);
    rerender(<><Dialog close={null} /><Dialog close={null} /></>);
    escape();
    expect([under.mock.calls.length, over.mock.calls.length]).toEqual([1, 1]);
  });
});
