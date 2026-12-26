import { useEffect } from 'react';
import { useBooks } from '../contexts/BooksContext';

/**
 * Keeps the selection to texts the corpus has. A collection or a saved
 * search can name a text that has since left the corpus: it cannot be
 * searched, so it is not counted. A selection none of whose texts remain
 * is left alone: emptied, it would mean "all texts", which is not what
 * was asked for; as it is, it finds nothing, which is true.
 */
export function SelectionPruner({
  selectedBookIds,
  onChange,
}: {
  selectedBookIds: Set<number>;
  onChange: (ids: Set<number>) => void;
}) {
  const { booksMap, loading } = useBooks();
  useEffect(() => {
    if (loading || booksMap.size === 0 || selectedBookIds.size === 0) return;
    const kept = [...selectedBookIds].filter((id) => booksMap.has(id));
    if (kept.length > 0 && kept.length < selectedBookIds.size) onChange(new Set(kept));
  }, [booksMap, loading, selectedBookIds, onChange]);
  return null;
}
