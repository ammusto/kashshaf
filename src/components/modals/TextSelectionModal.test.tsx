import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import type { SearchAPI } from '../../api';
import { BooksProvider } from '../../contexts/BooksContext';
import { TextSelectionModal } from './TextSelectionModal';

/**
 * The selection modal applies a pick as it is made — the sidebar's count
 * follows — and has a bar at the foot: how many are selected, Cancel,
 * Confirm. Confirm keeps what was picked and closes. Cancel, the × and
 * Escape put back exactly the selection the modal opened with, and close.
 */

function makeApi(): SearchAPI {
  return {
    getAllBooks: vi.fn(async () => [
      { id: 1, title: 'كتاب واحد', author_id: 1, parts: 1, in_corpus: true },
      { id: 2, title: 'كتاب اثنان', author_id: 1, parts: 1, in_corpus: true },
      { id: 3, title: 'كتاب ثلاثة', author_id: 1, parts: 1, in_corpus: true },
    ]),
    getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
    getGenres: vi.fn(async () => []),
    // A book's page asks for its full row.
    getBook: vi.fn(async () => null),
  } as unknown as SearchAPI;
}

/** App's wiring: the selection is state above the modal, applied live. */
function Harness({ initial, onClose, onChange }: { initial: number[]; onClose: () => void; onChange: (s: Set<number>) => void }) {
  const [selected, setSelected] = useState(() => new Set(initial));
  return (
    <>
      <div data-testid="outside-count">{selected.size}</div>
      <TextSelectionModal
        onClose={onClose}
        selectedBookIds={selected}
        onSelectionChange={(s) => {
          onChange(s);
          setSelected(s);
        }}
      />
    </>
  );
}

function renderModal(initial: number[]) {
  const onClose = vi.fn();
  const onChange = vi.fn();
  const utils = render(
    <BooksProvider api={makeApi()}>
      <Harness initial={initial} onClose={onClose} onChange={onChange} />
    </BooksProvider>
  );
  return { ...utils, onClose, onChange };
}

const lastSelection = (onChange: ReturnType<typeof vi.fn>) =>
  [...(onChange.mock.calls[onChange.mock.calls.length - 1][0] as Set<number>)].sort();

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the selection modal', () => {
  it('shows the count on the Selected tab, not in the bar, and applies a pick at once', async () => {
    const { onChange } = renderModal([1]);
    expect(screen.getByTestId('selection-bar')).not.toHaveTextContent('selected');
    expect(screen.getByRole('button', { name: /Selected.*1/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Select Showing/));
    expect(lastSelection(onChange)).toEqual([1, 2, 3]);
    expect(screen.getByRole('button', { name: /Selected.*3/ })).toBeInTheDocument();
    expect(screen.getByTestId('outside-count')).toHaveTextContent('3');
  });

  it('Confirm keeps the picks and closes', async () => {
    const { onClose, onChange } = renderModal([1]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Select Showing/));
    fireEvent.click(screen.getByText('Confirm'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([1, 2, 3]);
  });

  it('Enter confirms as the button does, from the search field too, but not from a button', async () => {
    const { onClose, onChange } = renderModal([1]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Select Showing/));
    fireEvent.keyDown(screen.getByText('Cancel'), { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByPlaceholderText('Title or author'), { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([1, 2, 3]);
  });

  it('the search field has an × once something is typed, which empties it', async () => {
    renderModal([]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    const field = screen.getByPlaceholderText('Title or author');
    expect(screen.queryByLabelText('Clear search')).toBeNull();
    fireEvent.change(field, { target: { value: 'zzzz' } });
    expect(screen.getByText(/Select Showing \(0\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(field).toHaveValue('');
    expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument();
  });

  it('Cancel restores exactly the selection the modal opened with, and closes', async () => {
    const { onClose, onChange } = renderModal([2, 3]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText('Clear Selected'));
    expect(lastSelection(onChange)).toEqual([]);
    fireEvent.click(screen.getByText(/Select Showing/));
    expect(lastSelection(onChange)).toEqual([1, 2, 3]);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([2, 3]);
    expect(screen.getByTestId('outside-count')).toHaveTextContent('2');
  });

  it('the × restores the opening selection', async () => {
    const { onClose, onChange } = renderModal([1]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Select Showing/));
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([1]);
  });

  it('Escape restores the opening selection', async () => {
    const { onClose, onChange } = renderModal([]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Select Showing/));
    expect(lastSelection(onChange)).toEqual([1, 2, 3]);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([]);
  });

  it('the backdrop restores the opening selection', async () => {
    const { onClose, onChange } = renderModal([3]);
    await waitFor(() => expect(screen.getByText(/Select Showing \(3\)/)).toBeInTheDocument());
    fireEvent.click(screen.getByText('Clear Selected'));
    fireEvent.click(screen.getByTestId('text-selection-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastSelection(onChange)).toEqual([3]);
  });
});

describe('a book\'s page and an author\'s, from a row of the selection modal', () => {
  // The list is virtualized: it draws rows only for a container with a size.
  const sizes = ['offsetHeight', 'offsetWidth'] as const;
  beforeEach(() => {
    for (const name of sizes) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 600 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 600, height: 600, top: 0, left: 0, right: 600, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  });
  afterEach(() => {
    for (const name of sizes) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    vi.restoreAllMocks();
  });

  it('opens the book\'s page without selecting the row, and Back returns to the modal', async () => {
    const { onChange, onClose } = renderModal([]);
    await screen.findByText('كتاب واحد');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open Book Page' })[0]);
    // The row was not selected by the click.
    expect(onChange).not.toHaveBeenCalled();
    const back = await screen.findByRole('button', { name: 'Back to Select Texts' });
    // The first row: with no dates and one author, the titles are in alphabetical order.
    expect(screen.getByTestId('book-heading')).toHaveTextContent('كتاب اثنان');
    fireEvent.click(back);
    expect(screen.queryByTestId('book-heading')).toBeNull();
    // The modal is still open, as it was.
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('text-selection-backdrop')).toBeInTheDocument();
  });

  it('opens the author\'s page, from which a book\'s page and back again', async () => {
    const { onChange } = renderModal([]);
    await screen.findByText('كتاب واحد');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open Author Page' })[0]);
    expect(onChange).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Back to Select Texts' })).toBeInTheDocument();
    // Escape goes back from the page, not out of the modal.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Back to Select Texts' })).toBeNull();
    expect(screen.getByTestId('text-selection-backdrop')).toBeInTheDocument();
  });

  it('is there on the Selected tab too, and does not unselect the row', async () => {
    const { onChange } = renderModal([2]);
    await screen.findByText('كتاب اثنان');
    fireEvent.click(screen.getByRole('button', { name: /Selected Texts/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Open Book Page' })[0]);
    expect(onChange).not.toHaveBeenCalled();
    expect(await screen.findByTestId('book-heading')).toHaveTextContent('كتاب اثنان');
  });
});
