import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookRelationRow, EffectiveTag, SourcedTag, Tag, TagDimension } from '@kashshaf/shared';
import type { BookMetadata } from '../../types';
import { useBooks } from '../../contexts/BooksContext';
import { InfoTooltip } from '../ui';
import { fullTextOnHover } from '../../utils/fullTextOnHover';
import { TAG_DIMENSIONS, baseKey, specificTags, tagLabel, type TagIndex } from '../../utils/tags';

/** A translation that may not exist: a relation the corpus added since. */
function useOptionalText() {
  const { t, i18n } = useTranslation('catalog');
  return (key: string, fallback: string, options?: Record<string, unknown>): string =>
    i18n.exists(`catalog:${key}`) ? (t as unknown as (k: string, o?: object) => string)(key, options) : fallback;
}

function useTagNames(index: TagIndex) {
  const { i18n } = useTranslation('catalog');
  const language = i18n.resolvedLanguage;
  return (tag: Tag | undefined): string => {
    if (!tag) return '';
    const parent = tag.parent_id != null ? index.tags.get(tag.parent_id) : undefined;
    return parent ? `${tagLabel(parent, language)} › ${tagLabel(tag, language)}` : tagLabel(tag, language);
  };
}

/**
 * A book's tags inside its data block: every dimension, which is the primary
 * subject and which came from the author.
 */
export function BookTagLines({ book }: { book: BookMetadata }) {
  const { t } = useTranslation('catalog');
  const { tagIndex, api } = useBooks();
  const nameOf = useTagNames(tagIndex);
  const [effective, setEffective] = useState<EffectiveTag[]>([]);

  useEffect(() => {
    setEffective([]);
    if (!tagIndex.present || !api.getBookTagDetail) return;
    let cancelled = false;
    api
      .getBookTagDetail(book.id)
      .then((d) => {
        if (!cancelled) setEffective(d.effective);
      })
      .catch((err) => console.warn('book tags failed:', err));
    return () => {
      cancelled = true;
    };
  }, [api, book.id, tagIndex.present]);

  const origins = useMemo(() => new Map(effective.map((e) => [e.tag_id, e.origin])), [effective]);
  const primaryId = tagIndex.primary.get(book.id);
  const byDimension = TAG_DIMENSIONS.map((dim) => ({ dim, tags: specificTags(tagIndex, book.id, dim) })).filter(
    (d) => d.tags.length > 0
  );
  if (!tagIndex.present || byDimension.length === 0) return null;

  return (
    <div className="mt-6 pt-5 border-t border-app-border-light" data-testid="book-tags">
      <div className="text-sm text-app-text-tertiary font-medium mb-3 flex items-center gap-1.5">
        <span>{t('tags.heading')}</span>
        <InfoTooltip content={t('tags.notice')} />
      </div>
      <div className="space-y-3">
        {byDimension.map(({ dim, tags }) => (
          <TagLine key={dim} dim={dim} tags={tags} primaryId={primaryId} origins={origins} nameOf={nameOf} />
        ))}
      </div>
    </div>
  );
}

/** The works a book is built on, each with a way to that work and to everything built on it. */
export function BookRelationsCard({
  book,
  onOpenBook,
  onSelectBooks,
}: {
  book: BookMetadata;
  /** Opens the detail view of a base work the corpus holds. */
  onOpenBook?: (book: BookMetadata) => void;
  /** Makes these texts the selection: everything built on one work. */
  onSelectBooks?: (ids: number[], title: string) => void;
}) {
  const { t } = useTranslation('catalog');
  const { tagIndex, booksMap, authorEntries } = useBooks();
  const optional = useOptionalText();
  const relations: BookRelationRow[] = tagIndex.relationsByBook.get(book.id) ?? [];
  if (!tagIndex.present || relations.length === 0) return null;

  return (
    <div className="bg-white rounded-xl p-6 shadow-app-md" data-testid="book-relations">
      <h2 className="text-lg font-semibold text-app-text-primary mb-4">{t('tags.builtOn')}</h2>
      <ul className="space-y-2">
        {relations.map((relation, i) => {
          const [, kind, title, personId, baseBookId] = relation;
          const base = baseBookId != null ? booksMap.get(baseBookId) : undefined;
          const author = personId != null ? authorEntries.get(personId)?.name : undefined;
          const built = tagIndex.booksByBase.get(baseKey(relation)) ?? [];
          const words = optional(`tags.relations.${kind}`, t('tags.relations.other', { title }), { title });
          return (
            <li key={`${kind}-${title}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-base text-app-text-primary" dir="auto">
                {words}
                {author && <span className="text-app-text-secondary"> {t('tags.baseAuthor', { author })}</span>}
              </span>
              {base && onOpenBook && (
                <button type="button" onClick={() => onOpenBook(base)} className="text-sm text-app-accent hover:underline">
                  {t('tags.openBase')}
                </button>
              )}
              {onSelectBooks && built.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectBooks(built, title)}
                  className="px-2.5 py-1 text-xs font-medium rounded bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light transition-colors"
                >
                  {t('tags.selectBuiltOn', { count: built.length })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TagLine({
  dim,
  tags,
  primaryId,
  origins,
  nameOf,
}: {
  dim: TagDimension;
  tags: Tag[];
  primaryId: number | undefined;
  origins: Map<number, string>;
  nameOf: (tag: Tag | undefined) => string;
}) {
  const { t } = useTranslation('catalog');
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span className="w-24 flex-shrink-0 text-sm text-app-text-tertiary font-medium">{t(`tags.dimensions.${dim}`)}</span>
      {tags.map((tag) => (
        <span key={tag.id} className="inline-flex items-baseline gap-1.5 px-2.5 py-1 rounded bg-app-surface-variant text-sm text-app-text-primary">
          <span dir="auto">{nameOf(tag)}</span>
          {tag.id === primaryId && <span className="text-xs text-app-accent font-medium">{t('tags.primary')}</span>}
          {origins.get(tag.id) === 'author' && <span className="text-xs text-app-text-secondary">{t('tags.fromAuthor')}</span>}
        </span>
      ))}
    </div>
  );
}

/** A person's affiliation and region. */
export function PersonTags({ personId }: { personId: number | undefined }) {
  const { t } = useTranslation('catalog');
  const { tagIndex, api, authorsByPerson } = useBooks();
  const nameOf = useTagNames(tagIndex);
  const [tags, setTags] = useState<SourcedTag[]>([]);

  useEffect(() => {
    setTags([]);
    if (!tagIndex.present || !authorsByPerson || personId === undefined || !api.getPersonTags) return;
    let cancelled = false;
    api
      .getPersonTags(personId)
      .then((rows) => {
        if (!cancelled) setTags(rows);
      })
      .catch((err) => console.warn('person tags failed:', err));
    return () => {
      cancelled = true;
    };
  }, [api, personId, tagIndex.present, authorsByPerson]);

  const known = tags.filter((tag) => tagIndex.tags.has(tag.tag_id));
  if (known.length === 0) return null;
  return (
    <div className="mt-3" data-testid="person-tags" aria-label={t('tags.personHeading')}>
      <div className="flex flex-wrap gap-2">
        {known.map((tag) => (
          <span
            key={tag.tag_id}
            onMouseEnter={fullTextOnHover}
            className="max-w-[17rem] truncate px-2.5 py-0.5 rounded bg-app-surface-variant text-sm text-app-text-primary"
            dir="auto"
          >
            {nameOf(tagIndex.tags.get(tag.tag_id))}
          </span>
        ))}
      </div>
    </div>
  );
}
