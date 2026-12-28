import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SelectionBar } from './SelectionBar';

/**
 * Text selection stands at the top of the search panel: the Select Texts
 * button, a label saying which texts the searches run over, and, once there
 * is a selection, Clear at the end. Saving as a collection is in the dialog.
 */
function renderBar(selectedTextsCount: number) {
  const onSelectTexts = vi.fn();
  const onClearSelection = vi.fn();
  render(
    <SelectionBar
      onSelectTexts={onSelectTexts}
      selectedTextsCount={selectedTextsCount}
      onClearSelection={onClearSelection}
    />
  );
  return { onSelectTexts, onClearSelection };
}

describe('the selection bar', () => {
  it('has Select Texts alone when nothing is selected', () => {
    const { onSelectTexts } = renderBar(0);
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent(/^Select Texts \(All\)$/);
    expect(screen.queryByRole('button', { name: 'Clear Texts' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Select Texts (All)' }));
    expect(onSelectTexts).toHaveBeenCalledTimes(1);
  });

  it('offers to clear a selection, but not to save it', () => {
    const { onClearSelection } = renderBar(1234);
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent(/^Select Texts \(1,234\)$/);
    expect(screen.queryByLabelText('Save as Collection')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Texts' }));
    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('puts Select Texts first and Clear beside it', () => {
    renderBar(5);
    const order = [...screen.getByTestId('selection-bar').querySelectorAll('button')].map((b) => b.textContent || b.getAttribute('aria-label'));
    expect(order).toEqual(['Select Texts (5)', 'Clear Texts']);
  });
});
