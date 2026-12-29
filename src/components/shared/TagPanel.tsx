import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TagDimension } from '@kashshaf/shared';
import { InfoTooltip } from '../ui/Tooltip';
import {
  ALL_OF_DIMENSIONS,
  TAG_DIMENSIONS,
  UNTAGGED,
  emptyTagFilter,
  isUntagged,
  setAllOf,
  tagFilterSize,
  tagLabel,
  toggleTag,
  type TagFilter,
  type TagIndex,
  type TagNode,
} from '../../utils/tags';

interface TagPanelProps {
  index: TagIndex;
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
  /** `countTags` for the books the other filters leave. */
  counts: Map<number, number>;
  /** The four columns are shown; the chips of the active selection always are. */
  open: boolean;
  /**
   * What Clear Filters does where the window has filters besides the tags
   * (a period, a search, collections); the tags alone where not given.
   */
  onClearFilters?: () => void;
  /** A filter besides the tags is set, so Clear Filters is offered with no tag chosen. */
  otherFiltersActive?: boolean;
}

/**
 * Filtering by tag, shared by Select Texts and Browse Texts: a column a
 * dimension, each tag a checkbox with the number of books it would give.
 * Everything shown comes from the corpus's own vocabulary.
 */
export function TagPanel({ index, filter, onChange, counts, open, onClearFilters, otherFiltersActive = false }: TagPanelProps) {
  const { t, i18n } = useTranslation('catalog');
  const language = i18n.resolvedLanguage;
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const toggleExpanded = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const labelOf = useCallback(
    (id: number) => (isUntagged(id) ? t('tags.untagged') : tagLabel(index.tags.get(id), language)),
    [index, language, t]
  );

  const chips = useMemo(
    () => TAG_DIMENSIONS.flatMap((dim) => [...filter.selected[dim]].map((id) => ({ dim, id }))),
    [filter]
  );

  // A newly chosen tag is listed under the columns; bring that list into view.
  const chipsRef = useRef<HTMLDivElement>(null);
  const chipCount = useRef(chips.length);
  useEffect(() => {
    if (chips.length > chipCount.current) chipsRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    chipCount.current = chips.length;
  }, [chips.length]);

  if (!index.present) return null;
  const showFoot = chips.length > 0 || otherFiltersActive;
  if (!open && !showFoot) return null;

  return (
    <div className="px-8 py-3 border-b border-app-border-light flex-shrink-0" data-testid="tag-panel">
      {open && (
        <div className="grid grid-cols-4 gap-4">
          {TAG_DIMENSIONS.map((dim) => (
            <TagColumn
              key={dim}
              dim={dim}
              nodes={index.roots[dim]}
              filter={filter}
              onChange={onChange}
              counts={counts}
              expanded={expanded}
              onToggleExpanded={toggleExpanded}
              labelOf={labelOf}
            />
          ))}
        </div>
      )}
      {showFoot && (
        <div ref={chipsRef} className={`flex flex-wrap items-center gap-1.5 ${open ? 'mt-3' : ''}`} data-testid="tag-chips">
          {chips.map(({ dim, id }) => (
            <span
              key={`${dim}-${id}`}
              className="inline-flex items-center gap-1 ps-2 pe-1 py-0.5 rounded bg-app-surface-variant text-xs text-app-text-primary"
            >
              <span className="text-app-text-secondary">{t(`tags.dimensions.${dim}`)}:</span>
              <span dir="auto" className="truncate max-w-[16rem]" title={labelOf(id)}>{labelOf(id)}</span>
              <button
                type="button"
                onClick={() => onChange(toggleTag(filter, dim, id))}
                aria-label={t('tags.remove', { label: labelOf(id) })}
                className="w-4 h-4 rounded flex items-center justify-center text-app-text-secondary hover:bg-red-50 hover:text-red-600"
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={onClearFilters ?? (() => onChange({ ...emptyTagFilter(), allOf: filter.allOf }))}
            className="px-2 py-0.5 text-xs font-medium rounded bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
          >
            {t('tags.clearFilters')}
          </button>
        </div>
      )}
    </div>
  );
}

function TagColumn({
  dim,
  nodes,
  filter,
  onChange,
  counts,
  expanded,
  onToggleExpanded,
  labelOf,
}: {
  dim: TagDimension;
  nodes: TagNode[];
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
  counts: Map<number, number>;
  expanded: Set<number>;
  onToggleExpanded: (id: number) => void;
  labelOf: (id: number) => string;
}) {
  const { t } = useTranslation('catalog');
  const selected = filter.selected[dim];
  const canRequireAll = ALL_OF_DIMENSIONS.includes(dim);
  const all = !!filter.allOf[dim];
  const hasParents = nodes.some((n) => n.children.length > 0);
  const untaggedCount = counts.get(UNTAGGED[dim]) ?? 0;

  const row = (id: number, child: boolean, toggle?: { open: boolean; forced: boolean }) => {
    const count = counts.get(id) ?? 0;
    const checked = selected.has(id);
    // A tag that would give nothing cannot be ticked; one already ticked can still be cleared.
    const dead = count === 0 && !checked;
    const label = labelOf(id);
    return (
      <div key={id} className={`flex items-center gap-1 ${child ? 'ps-10' : ''}`}>
        {toggle ? (
          <button
            type="button"
            onClick={() => onToggleExpanded(id)}
            disabled={toggle.forced}
            aria-expanded={toggle.open}
            aria-label={t(toggle.open ? 'tags.collapse' : 'tags.expand', { label })}
            className="w-4 h-4 flex-shrink-0 flex items-center justify-center text-app-text-secondary hover:text-app-text-primary disabled:opacity-40"
          >
            <svg className={`w-3 h-3 transition-transform ${toggle.open ? 'rotate-90' : 'rtl:rotate-180'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        ) : (
          hasParents && !child && <span className="w-4 flex-shrink-0" />
        )}
        <label
          title={label}
          className={`flex-1 min-w-0 flex items-center gap-1.5 py-0.5 px-1 rounded ${
            dead ? 'text-app-text-tertiary cursor-not-allowed' : 'text-app-text-primary cursor-pointer hover:bg-app-row-hover'
          }`}
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={dead}
            onChange={() => onChange(toggleTag(filter, dim, id))}
            className="w-3.5 h-3.5 flex-shrink-0 rounded accent-app-accent cursor-pointer disabled:cursor-not-allowed"
          />
          <span className="flex-1 truncate text-sm" dir="auto">
            {label}
          </span>
          <span className="text-xs tabular-nums text-app-text-secondary flex-shrink-0" data-testid={`tag-count-${id}`}>
            {count.toLocaleString()}
          </span>
        </label>
      </div>
    );
  };

  return (
    <fieldset className="min-w-0" data-testid={`tag-column-${dim}`}>
      <legend className="sr-only">{t(`tags.dimensions.${dim}`)}</legend>
      <div className="flex items-center gap-2 mb-1.5 h-6">
        <span className="text-sm font-semibold text-app-text-secondary" aria-hidden="true">
          {t(`tags.dimensions.${dim}`)}
        </span>
        <div className="flex-1" />
        {canRequireAll && (
          <div className="flex rounded border border-app-border-medium overflow-hidden" role="group" aria-label={t('tags.matchTitle')}>
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={all === value}
                onClick={() => onChange(setAllOf(filter, dim, value))}
                className={`px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                  all === value ? 'bg-app-surface-variant text-app-text-primary' : 'bg-white text-app-text-secondary hover:bg-app-row-hover'
                }`}
              >
                {t(value ? 'tags.only' : 'tags.any')}
              </button>
            ))}
          </div>
        )}
        {canRequireAll && <InfoTooltip content={t('tags.matchTitle')} />}
      </div>
      <div className="max-h-48 overflow-y-auto pe-3">
        {nodes.map((node) => {
          if (node.children.length === 0) return row(node.tag.id, false);
          const forced = node.children.some((c) => selected.has(c.tag.id));
          const isOpen = forced || expanded.has(node.tag.id);
          return (
            <div key={node.tag.id}>
              {row(node.tag.id, false, { open: isOpen, forced })}
              {isOpen && node.children.map((c) => row(c.tag.id, true))}
            </div>
          );
        })}
        {(untaggedCount > 0 || selected.has(UNTAGGED[dim])) && row(UNTAGGED[dim], false)}
      </div>
    </fieldset>
  );
}

/**
 * The button that shows and hides the panel, where the genre dropdown was.
 * It says what a click will do, Show Filters or Hide Filters, with how many
 * are set, and is one width whichever it says: nothing beside it moves when
 * it is pressed. In the text browser (`large`) it is the size of the fields
 * beside it.
 */
export function TagPanelButton({ filter, open, onToggle, large = false }: { filter: TagFilter; open: boolean; onToggle: () => void; large?: boolean }) {
  const { t } = useTranslation('catalog');
  const n = tagFilterSize(filter);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={`${large ? 'h-10 w-44 text-sm' : 'h-8 w-36 text-xs'} flex-shrink-0 px-2 rounded-md font-medium whitespace-nowrap truncate transition-colors ${
        open
          ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
          : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
      }`}
    >
      {t(open ? 'tags.hideFilters' : 'tags.showFilters')}
      {n > 0 && ` (${n})`}
    </button>
  );
}
