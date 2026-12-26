import { fullTextOnHover } from '../../utils/fullTextOnHover';
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import { useBooksOptional } from '../../contexts/BooksContext';
import type { Collection } from '../../types/collections';
import {
  getCollections,
  deleteCollection,
  updateCollectionDescription,
} from '../../utils/collections';

interface CollectionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEditCollection: (collection: Collection) => void;
  /** Search this: the collection's texts become the selection. */
  onSearchCollection: (collection: Collection) => void;
  onCreateCollection: () => void;
}

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function CollectionsModal({
  isOpen,
  onClose,
  onEditCollection,
  onSearchCollection,
  onCreateCollection,
}: CollectionsModalProps) {
  const { t } = useTranslation('catalog');
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [editingDescriptionId, setEditingDescriptionId] = useState<number | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');

  // A description being written is put away first.
  useEscape(!isOpen ? null : editingDescriptionId !== null ? () => setEditingDescriptionId(null) : onClose);
  useEffect(() => {
    if (isOpen) {
      loadCollections();
    }
  }, [isOpen]);

  async function loadCollections() {
    try {
      setLoading(true);
      setError(null);
      const results = await getCollections();
      setCollections(results);
    } catch (err) {
      setError(t('collections.loadError', { error: String(err) }));
      console.error('Failed to load collections:', err);
    } finally {
      setLoading(false);
    }
  }

  // How many of a collection's texts the corpus no longer has. Nothing is
  // counted gone until the catalogue has loaded.
  const booksMap = useBooksOptional()?.booksMap;
  const goneFrom = (collection: Collection): number =>
    booksMap && booksMap.size > 0 ? collection.book_ids.filter((id) => !booksMap.has(id)).length : 0;

  async function handleDelete(id: number, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm(t('collections.confirmDelete'))) return;
    try {
      await deleteCollection(id);
      setCollections(prev => prev.filter(c => c.id !== id));
    } catch (err) {
      console.error('Failed to delete collection:', err);
    }
  }

  /** The whole row shows or hides the collection's note. */
  function handleToggleExpand(id: number) {
    setExpandedId(expandedId === id ? null : id);
    setEditingDescriptionId(null);
  }

  function handleEditDescription(collection: Collection, e: React.MouseEvent) {
    e.stopPropagation();
    setEditingDescriptionId(collection.id);
    setDescriptionDraft(collection.description ?? '');
  }

  async function handleSaveDescription(id: number, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      const desc = descriptionDraft.trim() || null;
      await updateCollectionDescription(id, desc);
      setCollections(prev =>
        prev.map(c => (c.id === id ? { ...c, description: desc } : c))
      );
      setEditingDescriptionId(null);
    } catch (err) {
      console.error('Failed to update description:', err);
    }
  }

  function handleCancelEdit(e: React.MouseEvent) {
    e.stopPropagation();
    setEditingDescriptionId(null);
    setDescriptionDraft('');
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl w-[600px] max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-app-border-light">
          <h2 className="text-lg font-semibold text-app-text-primary">{t('collections.title')}</h2>
          <button
            onClick={onClose}
            className="p-2 rounded-md hover:bg-app-surface-variant transition-colors"
          >
            <svg className="w-5 h-5 text-app-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading && (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-app-accent"></div>
            </div>
          )}

          {error && (
            <div className="text-red-500 text-center py-8">{error}</div>
          )}

          {!loading && !error && collections.length === 0 && (
            <div className="text-center py-8">
              <p className="text-app-text-secondary mb-4">{t('collections.empty')}</p>
              <button
                onClick={() => {
                  onCreateCollection();
                  onClose();
                }}
                className="px-4 py-2 bg-white border border-app-border-strong text-app-text-primary rounded-md hover:bg-app-surface-variant transition-colors"
              >
                {t('collections.create')}
              </button>
            </div>
          )}

          {!loading && !error && collections.length > 0 && (
            <div className="space-y-2">
              {collections.map(collection => {
                const isExpanded = expandedId === collection.id;
                const isEditingDesc = editingDescriptionId === collection.id;
                return (
                  <div
                    key={collection.id}
                    className="rounded-lg bg-app-bg hover:bg-app-surface-variant border border-app-border-light cursor-pointer transition-colors"
                    aria-expanded={isExpanded}
                    onClick={() => handleToggleExpand(collection.id)}
                  >
                    {/* Main row */}
                    <div className="flex items-center gap-3 p-3">
                      {/* Icon */}
                      <div className="text-app-accent">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                            d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                        </svg>
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-app-text-primary truncate" onMouseEnter={fullTextOnHover}>
                          {collection.name}
                        </div>
                        <div className="text-xs text-app-text-tertiary">
                          {t('collections.created', { date: formatDate(collection.created_at) })}
                        </div>
                      </div>

                      {/* Text count badge */}
                      <span className="text-sm text-app-text-secondary px-2 py-0.5 bg-white rounded">
                        {t('collections.textCount', { count: collection.book_ids.length - goneFrom(collection) })}
                      </span>
                      {/* Texts the corpus has since dropped: said, not hidden. */}
                      {goneFrom(collection) > 0 && (
                        <span className="text-xs text-amber-800 bg-amber-100 px-2 py-0.5 rounded" data-testid="collection-gone">
                          {t('collections.gone', { count: goneFrom(collection) })}
                        </span>
                      )}

                      {/* Search this: its texts become the selection */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onSearchCollection(collection);
                          onClose();
                        }}
                        className="h-7 px-2.5 rounded text-xs font-medium bg-app-brand text-white hover:bg-app-brand-hover transition-colors shadow-sm"
                      >
                        {t('collections.searchThis')}
                      </button>

                      {/* Edit its texts */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditCollection(collection);
                          onClose();
                        }}
                        className="p-1.5 rounded hover:bg-white text-app-text-tertiary hover:text-app-text-primary transition-colors"
                        title={t('collections.edit')}
                        aria-label={t('collections.edit')}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </button>

                      {/* Delete button */}
                      <button
                        onClick={(e) => handleDelete(collection.id, e)}
                        className="p-1.5 rounded hover:bg-red-100 text-app-text-tertiary hover:text-red-500 transition-colors"
                        title={t('collections.delete')}
                        aria-label={t('collections.delete')}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>

                    {/* Expanded description section */}
                    {isExpanded && (
                      <div
                        className="px-3 pb-3 pt-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="p-2 bg-white rounded-lg border border-app-border-light">
                          {isEditingDesc ? (
                            <div className="space-y-2">
                              <textarea
                                value={descriptionDraft}
                                onChange={(e) => setDescriptionDraft(e.target.value.slice(0, 150))}
                                className="w-full p-2 text-sm border border-app-border-light rounded resize-none focus:outline-none focus:ring-1 focus:ring-app-accent"
                                rows={2}
                                placeholder={t('collections.descriptionPlaceholder')}
                                autoFocus
                              />
                              <div className="flex items-center justify-between">
                                <span className="text-xs text-app-text-tertiary">
                                  {descriptionDraft.length}/150
                                </span>
                                <div className="flex gap-2">
                                  <button
                                    onClick={handleCancelEdit}
                                    className="text-xs px-2 py-1 text-app-text-secondary hover:bg-app-surface-variant rounded"
                                  >
                                    {t('common.cancel')}
                                  </button>
                                  <button
                                    onClick={(e) => handleSaveDescription(collection.id, e)}
                                    className="text-xs px-2 py-1 bg-white border border-app-border-strong text-app-text-primary rounded hover:bg-app-surface-variant"
                                  >
                                    {t('collections.save')}
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start gap-2">
                              <p className="flex-1 text-sm text-app-text-secondary italic">
                                {collection.description || t('collections.noDescription')}
                              </p>
                              <button
                                onClick={(e) => handleEditDescription(collection, e)}
                                className="flex-shrink-0 text-xs text-app-text-secondary hover:text-app-text-primary underline underline-offset-2"
                              >
                                {t('collections.editDescription')}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-app-border-light flex items-center justify-between">
          <p className="text-xs text-app-text-tertiary">
            {t('collections.hint')}
          </p>
          {collections.length > 0 && (
            <button
              onClick={() => {
                onCreateCollection();
                onClose();
              }}
              className="px-3 py-1.5 bg-white border border-app-border-strong text-app-text-primary text-sm rounded-md hover:bg-app-surface-variant transition-colors flex items-center gap-1"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              {t('collections.create')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
