import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SelectionBar } from './SelectionBar';

/**
 * Text selection stands at the top of the search panel: the Select Texts
 * button, a label saying which texts the searches run over, and, once there
 * is a selection, save-as-collection beside the label and Clear at the end.
 */
function renderBar(selectedTextsCount: number) {
  const onSelectTexts = vi.fn();
  const onSaveCollection = vi.fn();
  const onClearSelection = vi.fn();
  render(
    <SelectionBar
      onSelectTexts={onSelectTexts}
      selectedTextsCount={selectedTextsCount}
      onSaveCollection={selectedTextsCount > 0 ? onSaveCollection : undefined}
      onClearSelection={onClearSelection}
    />
  );
  return { onSelectTexts, onSaveCollection, onClearSelection };
}

describe('the selection bar', () => {
  it('says the searches run over all texts when nothing is selected, and has neither save nor Clear', () => {
    const { onSelectTexts } = renderBar(0);
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent(/^All Texts$/);
    expect(screen.queryByLabelText('Save as Collection')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Select Texts' }));
    expect(onSelectTexts).toHaveBeenCalledTimes(1);
  });

  it('says how many texts once there is a selection, and offers to save or clear it', () => {
    const { onSaveCollection, onClearSelection } = renderBar(1234);
    expect(screen.getByTestId('text-selection-status')).toHaveTextContent(/^1,234 Texts$/);
    fireEvent.click(screen.getByLabelText('Save as Collection'));
    expect(onSaveCollection).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('puts Select Texts first and Clear last', () => {
    renderBar(5);
    const order = [...screen.getByTestId('selection-bar').querySelectorAll('button')].map((b) => b.textContent || b.getAttribute('aria-label'));
    expect(order).toEqual(['Select Texts', 'Save as Collection', 'Clear']);
  });
});
