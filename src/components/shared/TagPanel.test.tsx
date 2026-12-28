import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { useState } from 'react';
import type { TagCatalogData } from '@kashshaf/shared';
import { buildTagIndex, countTags, emptyTagFilter, type TagFilter } from '../../utils/tags';
import { TagPanel } from './TagPanel';

/**
 * The panel renders the corpus's own vocabulary: a column a dimension, a
 * count beside each tag, parents that fold, chips for what is selected.
 */
const DATA: TagCatalogData = {
  tags: [
    { id: 20, dimension: 'subject', slug: 'law', label: 'Law', parent_id: null, position: 1 },
    { id: 21, dimension: 'subject', slug: 'fiqh', label: 'fiqh', parent_id: 20, position: 1 },
    { id: 22, dimension: 'subject', slug: 'empty', label: 'never used', parent_id: null, position: 2 },
    { id: 30, dimension: 'form', slug: 'commentary', label: 'commentary', parent_id: null, position: 1 },
    { id: 50, dimension: 'region', slug: 'iraq', label: 'Iraq', parent_id: null, position: 1 },
  ],
  books: [
    [1, 21, 20, 21, 50],
    [2, 21, 20, 21, 30],
  ],
  relations: [],
};
const index = buildTagIndex(DATA);
const books = [{ id: 1, title: 'a' }, { id: 2, title: 'b' }, { id: 3, title: 'c' }];

function Harness({ open = true }: { open?: boolean }) {
  const [filter, setFilter] = useState<TagFilter>(emptyTagFilter);
  return <TagPanel index={index} filter={filter} onChange={setFilter} counts={countTags(index, books, filter)} open={open} />;
}

describe('the tag panel', () => {
  it('shows a column a dimension with the corpus tags and their counts', () => {
    render(<Harness />);
    for (const dim of ['subject', 'form', 'affiliation', 'region']) {
      expect(screen.getByTestId(`tag-column-${dim}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('tag-count-20')).toHaveTextContent('2');
    expect(screen.getByTestId('tag-count-30')).toHaveTextContent('1');
    // A tag no book has is greyed and cannot be ticked, not hidden.
    expect(screen.getByLabelText(/Never used/)).toBeDisabled();
    expect(screen.getByTestId('tag-count-22')).toHaveTextContent('0');
    // Any/all is offered for subject and form only.
    expect(within(screen.getByTestId('tag-column-subject')).getByRole('button', { name: 'only' })).toBeInTheDocument();
    expect(within(screen.getByTestId('tag-column-region')).queryByRole('button', { name: 'only' })).toBeNull();
  });

  it('folds the tags under a parent until it is opened, and keeps it open while one is selected', () => {
    render(<Harness />);
    expect(screen.queryByLabelText(/^Fiqh/)).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Show the tags under Law' });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByLabelText(/^Fiqh/));
    expect(screen.getByRole('button', { name: 'Hide the tags under Law' })).toBeDisabled();
    expect(screen.getByLabelText(/^Fiqh/)).toBeChecked();
  });

  it('narrows the other dimensions and lists the selection as chips that can be removed', () => {
    render(<Harness />);
    fireEvent.click(screen.getByLabelText(/^Commentary/));
    expect(screen.getByTestId('tag-count-20')).toHaveTextContent('1');
    expect(screen.getByTestId('tag-count-50')).toHaveTextContent('0');
    const chips = screen.getByTestId('tag-chips');
    expect(chips).toHaveTextContent('Form:');
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove Commentary' }));
    expect(screen.queryByTestId('tag-chips')).toBeNull();
    expect(screen.getByTestId('tag-count-20')).toHaveTextContent('2');
  });

  it('clears everything at once', () => {
    render(<Harness />);
    fireEvent.click(screen.getByLabelText(/^Commentary/));
    fireEvent.click(screen.getByLabelText(/^Iraq/));
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByLabelText(/^Commentary/)).not.toBeChecked();
  });

  it('offers the books without a tag in a dimension', () => {
    render(<Harness />);
    const region = within(screen.getByTestId('tag-column-region'));
    expect(region.getByLabelText(/^None/)).toBeInTheDocument();
    expect(screen.getByTestId('tag-count--4')).toHaveTextContent('2');
  });

  it('is nothing at all for a corpus without tags', () => {
    const { container } = render(
      <TagPanel index={buildTagIndex(null)} filter={emptyTagFilter()} onChange={() => {}} counts={new Map()} open />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
