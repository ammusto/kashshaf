import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { SearchAPI } from '../../api';
import { BooksProvider } from '../../contexts/BooksContext';
import { CollectionsModal } from './CollectionsModal';

const one = { id: 1, name: 'Hadith', description: 'the six books', book_ids: [3, 4], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
vi.mock('../../utils/collections', () => ({
  getCollections: vi.fn(async () => [one]),
  deleteCollection: vi.fn(async () => {}),
  updateCollectionDescription: vi.fn(async () => {}),
}));

describe('the collections list', () => {
  it('shows the note on a click of the row; Search this and Edit are buttons of their own', async () => {
    const onEdit = vi.fn();
    const onSearch = vi.fn();
    const onClose = vi.fn();
    render(<CollectionsModal isOpen onClose={onClose} onEditCollection={onEdit} onSearchCollection={onSearch} onCreateCollection={() => {}} />);
    fireEvent.click(await screen.findByText('Hadith'));
    expect(screen.getByText('the six books')).toBeInTheDocument();
    expect(onEdit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Hadith'));
    expect(screen.queryByText('the six books')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Search this' }));
    expect(onSearch).toHaveBeenCalledWith(one);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Edit texts' }));
    expect(onEdit).toHaveBeenCalledWith(one);
  });

  it('says how many texts of a collection the corpus no longer has, and counts those that remain', async () => {
    const api = {
      getAllBooks: vi.fn(async () => [{ id: 3, title: 'باق', parts: 1 }]),
      getAuthors: vi.fn(async () => []),
      getGenres: vi.fn(async () => []),
    } as unknown as SearchAPI;
    render(
      <BooksProvider api={api}>
        <CollectionsModal isOpen onClose={() => {}} onEditCollection={() => {}} onSearchCollection={() => {}} onCreateCollection={() => {}} />
      </BooksProvider>
    );
    await screen.findByText('Hadith');
    await waitFor(() => expect(screen.getByTestId('collection-gone')).toHaveTextContent('1 text is no longer in the corpus'));
    expect(screen.getByText('1 text')).toBeInTheDocument();
  });
});
