import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { SearchAPI } from '../../api';
import type { SearchResult, SearchResults } from '../../types';
import { BooksProvider } from '../../contexts/BooksContext';
import { ResultsPanel } from './ResultsPanel';
import { createEmptyNameForm } from '../../utils/namePatterns';

/**
 * A name search's results say, row by row, how many of the name's elements
 * are there and whether the text contradicts the name; the rows can be
 * filtered by both, and sorted by the first once all of them are loaded.
 */
function api(): SearchAPI {
  return {
    getAllBooks: vi.fn(async () => [{ id: 7, title: 'كتاب', author_id: 1, parts: 1, in_corpus: true }]),
    getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
    getGenres: vi.fn(async () => []),
  } as unknown as SearchAPI;
}

/** أبو أحمد محمد بن أحمد بن حسن */
const FORM = { ...createEmptyNameForm('f'), kunyas: ['أبو أحمد'], nasab: 'محمد بن أحمد بن حسن' };

function row(page: number, body: string, matched: number[]): SearchResult {
  return { id: 7, part_index: 0, page_id: page, part_label: '1', page_number: String(page), score: 1, body, matched_token_indices: matched, snippet_start_token: 0 } as unknown as SearchResult;
}

const ROWS = [
  // kunya + ism + father: 3 of 4
  row(1, 'قال أبو أحمد محمد بن أحمد في كتابه', [1, 2, 3, 4, 5]),
  // the grandfather is someone else
  row(2, 'قال أبو أحمد محمد بن أحمد بن علي الفقيه', [1, 2, 3, 4, 5]),
  // the whole name: 4 of 4
  row(3, 'قال أبو أحمد محمد بن أحمد بن حسن الفقيه', [1, 2, 3, 4, 5, 6, 7]),
];

function renderPanel(over: Partial<SearchResults> = {}) {
  const results = { query: '', mode: 'surface', total_hits: 3, results: ROWS, elapsed_ms: 1, ...over } as SearchResults;
  render(
    <BooksProvider api={api()}>
      <ResultsPanel
        results={results}
        onResultClick={() => {}}
        onLoadMore={() => {}}
        onExport={async () => []}
        loading={false}
        loadingMore={false}
        errorMessage=""
        maxResults={2000}
        nameForm={FORM}
      />
    </BooksProvider>
  );
}

const filters = () => within(screen.getByTestId('name-filters'));

describe('a name search\'s results', () => {
  it('offer to hide the contradictions, saying how many there are', () => {
    renderPanel();
    expect(filters().getByLabelText('Hide contradictions (1)')).not.toBeChecked();
  });

  it('offer a minimum of elements up to the name\'s own count', () => {
    renderPanel();
    const options = [...filters().getByRole('combobox').querySelectorAll('option')].map((o) => o.textContent);
    expect(options).toEqual(['1', '2', '3', '4']);
  });

  it('offer sorting by elements only when every result is loaded', () => {
    renderPanel();
    expect(filters().getByLabelText('Sort by elements')).toBeEnabled();
  });

  it('do not offer it, and suggest narrowing, when the search was capped', () => {
    renderPanel({ was_capped: true, total_hits: 20000 });
    expect(filters().getByLabelText('Sort by elements')).toBeDisabled();
    expect(screen.getByTestId('name-capped-hint')).toHaveTextContent('This name is common');
  });

  it('say so when the filters leave none of the loaded rows', () => {
    renderPanel({ results: [ROWS[1]], total_hits: 1 });
    fireEvent.click(filters().getByLabelText('Hide contradictions (1)'));
    expect(screen.getByText('No loaded result passes these filters.')).toBeInTheDocument();
  });

  it('are not there for any other search', () => {
    render(
      <BooksProvider api={api()}>
        <ResultsPanel
          results={{ query: '', mode: 'surface', total_hits: 3, results: ROWS, elapsed_ms: 1 } as SearchResults}
          onResultClick={() => {}}
          onLoadMore={() => {}}
          onExport={async () => []}
          loading={false}
          loadingMore={false}
          errorMessage=""
          maxResults={2000}
        />
      </BooksProvider>
    );
    expect(screen.queryByTestId('name-filters')).toBeNull();
  });
});
