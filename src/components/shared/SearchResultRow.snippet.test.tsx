import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { SearchAPI } from '../../api';
import type { SearchResult } from '../../types';
import { BooksProvider } from '../../contexts/BooksContext';
import { SearchResultRow } from './SearchResultRow';

/**
 * A 0.8.0 server sends a result row's body already cut to the snippet
 * around its first highlight, with `snippet_start_token` saying which page
 * token it starts at; the row places the page's highlight indices in it by
 * that offset. An older server sends the page and no offset, and the row
 * cuts it itself as before.
 */

function api(): SearchAPI {
  return {
    getAllBooks: vi.fn(async () => [{ id: 7, title: 'كتاب', author_id: 1, parts: 1, in_corpus: true }]),
    getAuthors: vi.fn(async () => [[1, 'مؤلف']]),
    getGenres: vi.fn(async () => []),
  } as unknown as SearchAPI;
}

const base = {
  id: 7,
  part_index: 0,
  page_id: 10,
  part_label: '1',
  page_number: '10',
  score: 1,
} as unknown as SearchResult;

function row(result: Partial<SearchResult>) {
  return render(
    <BooksProvider api={api()}>
      <SearchResultRow result={{ ...base, ...result } as SearchResult} onClick={() => {}} />
    </BooksProvider>
  );
}

function highlighted(): string[] {
  return [...document.querySelectorAll('span.bg-red-100')].map((el) => el.textContent ?? '');
}

describe('a result row with a snippet from the server', () => {
  it('places the page highlight indices by the snippet start', () => {
    row({ body: 'كلمة اولى معرفة الله كلمة', matched_token_indices: [37, 38], snippet_start_token: 35 });
    expect(highlighted()).toEqual(['معرفة', 'الله']);
    expect(screen.getByText(/^… /)).toBeInTheDocument();
  });

  it('shows no ellipsis when the snippet is the head of the page', () => {
    row({ body: 'معرفة الله كلمة', matched_token_indices: [0, 1], snippet_start_token: 0 });
    expect(highlighted()).toEqual(['معرفة', 'الله']);
    expect(screen.queryByText(/^… /)).toBeNull();
  });

  it('still cuts a whole page from an older server', () => {
    const words = Array.from({ length: 80 }, (_, i) => `كلمة${'ا'.repeat(i % 3)}`);
    words[40] = 'معرفة';
    row({ body: words.join(' '), matched_token_indices: [40] });
    expect(highlighted()).toEqual(['معرفة']);
    expect(screen.getByText(/^… /)).toBeInTheDocument();
  });
});

describe('a result row and the editors\' marks', () => {
  const body = 'قال الشيخ (1) معرفة الله ثم ذكر مجاهد٢ كلاما';
  const snippet = () => document.querySelector('p[dir="rtl"]') as HTMLElement;

  it('draws them small by default, raised onto their word, with the highlight where it was', async () => {
    const { applyFontSizes, FONT_SIZE_DEFAULTS } = await import('../../utils/fontSizes');
    applyFontSizes(FONT_SIZE_DEFAULTS);
    row({ body, matched_token_indices: [2, 3], snippet_start_token: 0 });
    expect([...snippet().querySelectorAll('sup[data-mark="note"]')].map((el) => el.textContent)).toEqual(['1', '٢']);
    expect(snippet().textContent).toBe('قال الشيخ1 معرفة الله ثم ذكر مجاهد٢ كلاما');
    expect(highlighted()).toEqual(['معرفة', 'الله']);
  });

  it('leaves them out when the setting hides them, and shows them as written for the source', async () => {
    const { applyFontSizes, FONT_SIZE_DEFAULTS } = await import('../../utils/fontSizes');
    applyFontSizes({ ...FONT_SIZE_DEFAULTS, editorMarks: 'hidden' });
    const first = row({ body, matched_token_indices: [2, 3], snippet_start_token: 0 });
    expect(snippet().textContent).toBe('قال الشيخ معرفة الله ثم ذكر مجاهد كلاما');
    expect(highlighted()).toEqual(['معرفة', 'الله']);
    first.unmount();
    applyFontSizes({ ...FONT_SIZE_DEFAULTS, editorMarks: 'source' });
    row({ body, matched_token_indices: [2, 3], snippet_start_token: 0 });
    expect(snippet().querySelector('[data-mark]')).toBeNull();
    expect(snippet().textContent).toBe(body);
    applyFontSizes(FONT_SIZE_DEFAULTS);
  });
});

describe('a name search\'s row', () => {
  it('says how many of the name\'s elements are there, and marks a contradiction with its reason', () => {
    render(
      <BooksProvider api={api()}>
        <SearchResultRow
          result={{ ...base, body: 'قال أبو أحمد محمد بن أحمد بن علي', matched_token_indices: [1, 2, 3, 4, 5], snippet_start_token: 0 } as SearchResult}
          onClick={() => {}}
          nameMatch={{ elements: 3, total: 4, contradiction: { kind: 'nasab', text: 'بن علي' } }}
        />
      </BooksProvider>
    );
    expect(screen.getByTestId('name-match')).toHaveTextContent('3/4');
    const flag = screen.getByTestId('name-contradiction');
    expect(flag).toHaveTextContent('Contradiction');
    expect(flag).toHaveAttribute('title', 'The nasab continues differently: بن علي');
  });

  it('has neither without a name search', () => {
    row({ body: 'كلمة اولى', matched_token_indices: [0], snippet_start_token: 0 });
    expect(screen.queryByTestId('name-match')).toBeNull();
  });
});
