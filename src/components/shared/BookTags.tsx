import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookRelationRow, EffectiveTag, SourcedTag, Tag, TagDimension } from '@kashshaf/shared';
import type { BookMetadata } from '../../types';
import { useBooks } from '../../contexts/BooksContext';
import { InfoTooltip } from '../ui';
import { fullTextOnHover } from '../../utils/fullTextOnHover';
import { TAG_DIMENSIONS, baseKey, specificTags, tagLabel, type TagIndex } from '../../utils/tags';
import { formatYear } from '../../utils/years';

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

/**
 * One work in a list of works, read right to left: what can be done with it,
 * its title, its author, the death date, and what it is to the book shown
 * (a commentary, an abridgement). The columns are those of `WorkHeadings`.
 */
function WorkRow({
  kind,
  title,
  author,
  death,
  children,
}: {
  kind: string;
  title: string;
  author: string;
  death: string;
  children: React.ReactNode;
}) {
  return (
    <li dir="rtl" className="flex items-center gap-4 px-4 h-12 border-b border-app-border-light last:border-b-0" data-testid="work-row">
      <span className="w-28 flex-shrink-0 flex justify-start">{children}</span>
      <span className="flex-[3] min-w-0 truncate text-right text-xl font-arabic text-app-text-primary" onMouseEnter={fullTextOnHover}>
        {title}
      </span>
      <span className="flex-[2] min-w-0 truncate text-right text-xl font-arabic text-app-text-secondary" onMouseEnter={fullTextOnHover}>
        {author || '—'}
      </span>
      <span dir="auto" className="w-24 flex-shrink-0 text-center text-sm text-app-text-primary">
        {death || '—'}
      </span>
      <span dir="auto" className="w-28 flex-shrink-0 truncate text-center text-sm text-app-text-primary" onMouseEnter={fullTextOnHover}>
        {kind}
      </span>
    </li>
  );
}

/** The headings over a list of works, as the text browser heads its table. */
function WorkHeadings() {
  const { t } = useTranslation('catalog');
  return (
    <div
      dir="rtl"
      className="flex items-center gap-4 px-4 h-10 border-b border-app-border-light text-sm font-semibold text-app-text-secondary select-none"
      data-testid="work-headings"
    >
      <span className="w-28 flex-shrink-0" />
      <span className="flex-[3] min-w-0 text-center">{t('common.columns.title')}</span>
      <span className="flex-[2] min-w-0 text-center">{t('common.columns.author')}</span>
      <span className="w-24 flex-shrink-0 text-center">{t('common.columns.death')}</span>
      <span className="w-28 flex-shrink-0 text-center">{t('tags.relationType')}</span>
    </div>
  );
}

const VIEW_TEXT =
  'h-8 px-3 text-sm font-medium rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors';

/**
 * A book's place among the works it belongs with, in two cards.
 *
 * Base Text: the work this one is a commentary, an abridgement or the like
 * of, as a row with a way to it when the corpus holds it and a note when it
 * does not.
 *
 * Source Text For: on a work others are built on, those texts, and a button
 * that makes them the selection.
 */
export function BookRelationsCard({
  book,
  onOpenBook,
  onSelectBooks,
}: {
  book: BookMetadata;
  /** Opens the detail view of a work the corpus holds. */
  onOpenBook?: (book: BookMetadata) => void;
  /** Makes these texts the selection: everything built on this work. */
  onSelectBooks?: (ids: number[], title: string) => void;
}) {
  const { t } = useTranslation('catalog');
  const { tagIndex, booksMap, authorEntries, authorsMap } = useBooks();
  const optional = useOptionalText();
  if (!tagIndex.present) return null;
  const relations: BookRelationRow[] = tagIndex.relationsByBook.get(book.id) ?? [];
  const built = (tagIndex.booksByBase.get(`b:${book.id}`) ?? []).filter((id) => id !== book.id && booksMap.has(id));
  if (relations.length === 0 && built.length === 0) return null;

  const kindOf = (kind: string) => optional(`tags.relationKinds.${kind}`, t('tags.relationKinds.other'));
  const authorOf = (b: BookMetadata) => (b.author_id !== undefined ? authorsMap.get(b.author_id) ?? '' : '');

  return (
    <>
      {relations.length > 0 && (
        <div className="bg-white rounded-xl p-6 shadow-app-md" data-testid="book-relations">
          <h2 className="text-lg font-semibold text-app-text-primary mb-4 flex items-center gap-1.5">
            {t('tags.baseText')}
            <InfoTooltip content={t('tags.baseTextHelp')} />
          </h2>
          <WorkHeadings />
          <ul>
            {relations.map((relation, i) => {
              const [, kind, title, personId, baseBookId] = relation;
              const base = baseBookId != null ? booksMap.get(baseBookId) : undefined;
              const person = personId != null ? authorEntries.get(personId) : undefined;
              return (
                <WorkRow
                  key={`${kind}-${title}-${i}`}
                  kind={kindOf(kind)}
                  title={base?.title ?? title}
                  author={base ? authorOf(base) || person?.name || '' : person?.name ?? ''}
                  death={formatYear(base?.death_ah ?? person?.death_ah, base?.death_uncertain ?? person?.death_uncertain)}
                >
                  {base && onOpenBook ? (
                    <button type="button" onClick={() => onOpenBook(base)} className={VIEW_TEXT}>
                      {t('tags.viewText')}
                    </button>
                  ) : (
                    !base && <span className="text-xs text-app-text-tertiary leading-tight">{t('tags.notInCorpus')}</span>
                  )}
                </WorkRow>
              );
            })}
          </ul>
        </div>
      )}

      {built.length > 0 && (
        <div className="bg-white rounded-xl p-6 shadow-app-md" data-testid="book-derived">
          <div className="flex items-center gap-4 mb-4">
            <h2 className="text-lg font-semibold text-app-text-primary flex-1">{t('tags.sourceTextFor')}</h2>
            {onSelectBooks && (
              <button
                type="button"
                onClick={() => onSelectBooks(built, book.title)}
                className="h-9 px-4 text-sm font-medium rounded-md bg-app-brand text-white hover:bg-app-brand-hover shadow-sm transition-colors"
              >
                {t('tags.selectBuiltOn', { count: built.length })}
              </button>
            )}
          </div>
          <WorkHeadings />
          <ul>
            {built.map((id) => {
              const derived = booksMap.get(id)!;
              const relation = (tagIndex.relationsByBook.get(id) ?? []).find((r) => baseKey(r) === `b:${book.id}`);
              return (
                <WorkRow
                  key={id}
                  kind={kindOf(relation?.[1] ?? 'other')}
                  title={derived.title}
                  author={authorOf(derived)}
                  death={formatYear(derived.death_ah, derived.death_uncertain)}
                >
                  {onOpenBook && (
                    <button type="button" onClick={() => onOpenBook(derived)} className={VIEW_TEXT}>
                      {t('tags.viewText')}
                    </button>
                  )}
                </WorkRow>
              );
            })}
          </ul>
        </div>
      )}
    </>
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
