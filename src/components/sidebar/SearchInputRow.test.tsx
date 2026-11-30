import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SearchInputRow } from './SearchInputRow';
import type { SearchInput } from '../../types/search';

/**
 * The readings selector: shown for a lemma or root term, with its explanation
 * on the "?" beside it.
 */
const input = (mode: SearchInput['mode'], readings?: SearchInput['readings']): SearchInput => ({ id: 1, query: 'كون', mode, cliticToggle: false, readings });
const row = (inp: SearchInput, onChange = vi.fn()) => {
  render(<SearchInputRow input={inp} onChange={onChange} onRemove={() => {}} canRemove={false} />);
  return onChange;
};

afterEach(cleanup);

describe('readings selector', () => {
  it('is absent for a surface term', () => {
    row(input('surface'));
    expect(screen.queryByTestId('readings-level')).toBeNull();
  });

  it('is folded behind Advanced, which opens the levels beside it and reads Hide', () => {
    row(input('root'));
    expect(screen.queryByLabelText('Readings to include')).toBeNull();
    fireEvent.click(screen.getByText('Advanced'));
    const select = screen.getByLabelText('Readings to include') as HTMLSelectElement;
    expect(select.value).toBe('stored');
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['First reading', 'Likely readings', 'Every reading']);
    expect(screen.queryByText(/several possible roots/)).toBeNull();
    fireEvent.mouseEnter(screen.getByText('?').parentElement!);
    expect(screen.getByText(/several possible roots/)).toBeTruthy();
    fireEvent.click(screen.getByText('Hide'));
    expect(screen.queryByLabelText('Readings to include')).toBeNull();
    expect(screen.getByText('Advanced')).toBeTruthy();
  });

  it('starts open on a term that already asks for more, and names the level when hidden', () => {
    row(input('lemma', 'likely'));
    expect((screen.getByLabelText('Readings to include') as HTMLSelectElement).value).toBe('likely');
    fireEvent.click(screen.getByText('Hide'));
    expect(screen.getByText('Advanced (likely readings)')).toBeTruthy();
  });

  it('reports the level chosen', () => {
    const onChange = row(input('lemma'));
    fireEvent.click(screen.getByText('Advanced'));
    fireEvent.change(screen.getByLabelText('Readings to include'), { target: { value: 'every' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ mode: 'lemma', readings: 'every' }));
  });
});
