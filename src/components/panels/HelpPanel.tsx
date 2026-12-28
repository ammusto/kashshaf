import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import { ExperimentalBadge } from '../shared/ExperimentalBadge';
import { McpTab } from './HelpMcpTab';

export type HelpTab = 'overview' | 'term-search' | 'name-search' | 'variant-search' | 'search-modes' | 'wildcards' | 'features' | 'mcp';

/** The elements the help text's named tags render as. */
const strongTag = { strong: <strong /> };
const exampleCode = { code: <code className="bg-white px-1 rounded" /> };
const wildcardCode = { code: <code className="bg-app-surface-variant px-1 rounded" /> };

interface TabButtonProps {
  id: HelpTab;
  label: string;
  active: boolean;
  onClick: (id: HelpTab) => void;
}

function TabButton({ id, label, active, onClick }: TabButtonProps) {
  return (
    <button
      onClick={() => onClick(id)}
      data-help-tab={id}
      aria-current={active || undefined}
      className={`flex-shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium rounded-t-lg transition-colors
        ${active
          ? 'bg-white text-app-accent border-t border-x border-app-border-light'
          : 'bg-app-surface-variant text-app-text-secondary hover:bg-app-accent-light'
        }`}
    >
      {label}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h3 className="text-lg font-semibold text-app-text-primary mb-2">{title}</h3>
      {children}
    </div>
  );
}

function OverviewTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <Section title={t('overview.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('overview.about.body')}
        </p>
      </Section>

      <Section title={t('overview.gettingStarted.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.sidebar" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.modes" components={strongTag} /></li>
          <li>{t('overview.gettingStarted.items.results')}</li>
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.folding" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.browse" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.select" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="overview.gettingStarted.items.bugAbout" components={strongTag} /></li>
        </ul>
      </Section>

      <Section title={t('overview.searchTabs.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('overview.searchTabs.body')}
        </p>
      </Section>
    </div>
  );
}

function TermSearchTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <Section title={t('termSearch.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('termSearch.about.body')}
        </p>
      </Section>

      <Section title={t('termSearch.phrases.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('termSearch.phrases.body')}
        </p>
      </Section>

      <Section title={t('termSearch.boolean.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          <Trans t={t} i18nKey="termSearch.boolean.intro" components={strongTag} />
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="termSearch.boolean.items.and" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="termSearch.boolean.items.or" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="termSearch.boolean.items.add" components={strongTag} /></li>
        </ul>
        <div className="mt-3 p-3 bg-app-surface-variant rounded-lg">
          <p className="text-sm font-medium text-app-text-primary mb-2">{t('termSearch.boolean.example.label')}</p>
          <p className="text-lg text-app-text-secondary mb-1">
            <Trans t={t} i18nKey="termSearch.boolean.example.and" components={exampleCode} />
          </p>
          <p className="text-lg text-app-text-secondary mb-2">
            <Trans t={t} i18nKey="termSearch.boolean.example.or" components={exampleCode} />
          </p>
          <p className="text-lg text-app-text-tertiary italic">
            {t('termSearch.boolean.example.logic')}
          </p>
          <p className="text-lg text-app-text-tertiary mt-1">
            {t('termSearch.boolean.example.explanation')}
          </p>
        </div>
      </Section>

      <Section title={t('termSearch.proximity.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('termSearch.proximity.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="termSearch.proximity.items.distance" components={strongTag} /></li>
          <li>{t('termSearch.proximity.items.tokens')}</li>
          <li><Trans t={t} i18nKey="termSearch.proximity.items.ordered" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="termSearch.proximity.items.andTerm" components={strongTag} /></li>
          <li>{t('termSearch.proximity.items.modes')}</li>
          <li>{t('termSearch.proximity.items.pageBreak')}</li>
        </ul>
      </Section>

      <Section title={t('termSearch.clitics.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('termSearch.clitics.body')}
        </p>
      </Section>
    </div>
  );
}

function VariantSearchTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <ExperimentalBadge />
      <Section title={t('variantSearch.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">{t('variantSearch.about.body')}</p>
      </Section>
      {(['build', 'run'] as const).map((part) => (
        <Section key={part} title={t(`variantSearch.${part}.title`)}>
          <ul className="list-disc list-inside text-app-text-secondary space-y-2">
            {(part === 'build' ? (['start', 'words', 'rows', 'synonyms'] as const) : (['search', 'needed', 'distance', 'beside'] as const)).map((item) => (
              <li key={item}>
                <Trans t={t} i18nKey={`variantSearch.items.${item}`} components={strongTag} />
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  );
}

function NameSearchTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <Section title={t('nameSearch.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('nameSearch.about.body')}
        </p>
      </Section>

      <Section title={t('nameSearch.components.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="nameSearch.components.items.kunya" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="nameSearch.components.items.nasab" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="nameSearch.components.items.nisba" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="nameSearch.components.items.shuhra" components={strongTag} /></li>
        </ul>
      </Section>

      <Section title={t('nameSearch.howItWorks.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('nameSearch.howItWorks.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li>{t('nameSearch.howItWorks.items.cases')}</li>
          <li>{t('nameSearch.howItWorks.items.connectors')}</li>
          <li>{t('nameSearch.howItWorks.items.combinations')}</li>
          <li>{t('nameSearch.howItWorks.items.proclitics')}</li>
        </ul>
        <p className="text-app-text-secondary leading-relaxed mt-2">
          {t('nameSearch.howItWorks.outro')}
        </p>
      </Section>
    </div>
  );
}

function SearchModesTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <Section title={t('searchModes.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('searchModes.about.body')}
        </p>
      </Section>

      <Section title={t('searchModes.surface.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('searchModes.surface.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('searchModes.surface.items.precise')}</li>
          <li>{t('searchModes.surface.items.diacritics')}</li>
          <li>{t('searchModes.surface.items.wildcards')}</li>
          <li>{t('searchModes.surface.items.best')}</li>
        </ul>
      </Section>

      <Section title={t('searchModes.lemma.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('searchModes.lemma.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('searchModes.lemma.items.example')}</li>
          <li>{t('searchModes.lemma.items.morphology')}</li>
          <li>{t('searchModes.lemma.items.noWildcards')}</li>
          <li>{t('searchModes.lemma.items.best')}</li>
        </ul>
      </Section>

      <Section title={t('searchModes.root.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('searchModes.root.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('searchModes.root.items.broadest')}</li>
          <li>{t('searchModes.root.items.example')}</li>
          <li>{t('searchModes.root.items.noWildcards')}</li>
          <li>{t('searchModes.root.items.best')}</li>
        </ul>
      </Section>

      <Section title={t('searchModes.otherReadings.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          <Trans t={t} i18nKey="searchModes.otherReadings.body" components={strongTag} />
        </p>
      </Section>
    </div>
  );
}

function WildcardsTab() {
  const { t } = useTranslation('help');
  const types = ['prefix', 'suffix', 'internal', 'contains', 'severalStars'] as const;
  return (
    <div className="space-y-4">
      <Section title={t('wildcards.about.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('wildcards.about.body')}
        </p>
      </Section>

      <Section title={t('wildcards.rules.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="wildcards.rules.items.surfaceOnly" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.rules.items.minLetters" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.rules.items.anyPosition" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.rules.items.phrases" components={strongTag} /></li>
        </ul>
      </Section>

      <Section title={t('wildcards.types.title')}>
        <div className="space-y-3">
          {types.map(type => (
            <div key={type}>
              <p className="font-medium text-app-text-primary">{t(`wildcards.types.${type}.label`)}</p>
              <p className="text-app-text-secondary">
                <Trans t={t} i18nKey={`wildcards.types.${type}.example`} components={wildcardCode} />
              </p>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('wildcards.counts.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="wildcards.counts.items.singleWords" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.counts.items.phrases" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.counts.items.exactCounts" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="wildcards.counts.items.faster" components={strongTag} /></li>
        </ul>
      </Section>
    </div>
  );
}

function FeaturesTab() {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-4">
      <Section title={t('features.metadata.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          <Trans t={t} i18nKey="features.metadata.intro" components={strongTag} />
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('features.metadata.items.viewAll')}</li>
          <li>{t('features.metadata.items.filter')}</li>
          <li>{t('features.metadata.items.sort')}</li>
          <li>{t('features.metadata.items.cite')}</li>
          <li>{t('features.metadata.items.export')}</li>
          <li>{t('features.metadata.items.counts')}</li>
        </ul>
      </Section>

      <Section title={t('features.textSelection.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          <Trans t={t} i18nKey="features.textSelection.body" components={strongTag} />
        </p>
      </Section>

      <Section title={t('features.collections.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('features.collections.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="features.collections.items.create" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.collections.items.name" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.collections.items.manage" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.collections.items.editTexts" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.collections.items.filter" components={strongTag} /></li>
        </ul>
        <div className="mt-3 p-3 bg-app-surface-variant rounded-lg">
          <p className="text-sm font-medium text-app-text-primary mb-1">{t('features.collections.tipLabel')}</p>
          <p className="text-sm text-app-text-secondary">
            {t('features.collections.tip')}
          </p>
        </div>
      </Section>

      <Section title={t('features.exporting.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('features.exporting.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('features.exporting.items.button')}</li>
          <li>{t('features.exporting.items.limits')}</li>
        </ul>
      </Section>

      <Section title={t('features.sideBySide.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li><Trans t={t} i18nKey="features.sideBySide.items.open" components={strongTag} /></li>
          <li>{t('features.sideBySide.items.stays')}</li>
          <li><Trans t={t} i18nKey="features.sideBySide.items.back" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.sideBySide.items.link" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.sideBySide.items.main" components={strongTag} /></li>
        </ul>
      </Section>

      <Section title={t('features.history.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li><Trans t={t} i18nKey="features.history.items.history" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.history.items.saved" components={strongTag} /></li>
          <li>{t('features.history.items.delete')}</li>
        </ul>
      </Section>

      <Section title={t('features.settings.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('features.settings.intro')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li><Trans t={t} i18nKey="features.settings.items.collapse" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.settings.items.experimental" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.settings.items.exactCounts" components={strongTag} /></li>
          <li>{t('features.settings.items.dataDir')}</li>
        </ul>
      </Section>

      <Section title={t('features.reporting.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          <Trans t={t} i18nKey="features.reporting.body" components={strongTag} />
        </p>
      </Section>

      <Section title={t('features.tokenInfo.title')}>
        <p className="text-app-text-secondary leading-relaxed">
          {t('features.tokenInfo.body')}
        </p>
      </Section>

      <Section title={t('features.keyboard.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li><Trans t={t} i18nKey="features.keyboard.items.reader" components={strongTag} /></li>
          <li><Trans t={t} i18nKey="features.keyboard.items.shortcuts" components={strongTag} /></li>
          <li>{t('features.keyboard.items.results')}</li>
          <li>{t('features.keyboard.items.enter')}</li>
        </ul>
      </Section>
    </div>
  );
}

/** Where the reader was in Help: the page and how far down it. */
export interface HelpPlace {
  tab: HelpTab;
  scrollTop: number;
}

/** An arrow at an end of the strip of pages: towards the first page, or on towards the last. */
function StripArrow({ back = false, disabled, label, onClick }: { back?: boolean; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex-shrink-0 w-7 h-9 flex items-center justify-center rounded transition-colors ${
        disabled ? 'text-gray-300 cursor-not-allowed' : 'text-app-text-secondary hover:bg-app-accent-light hover:text-app-text-primary'
      }`}
    >
      <svg className="w-4 h-4 rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={back ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7'} />
      </svg>
    </button>
  );
}

interface HelpPanelProps {
  /** The page it opens at, and how far down: where Help was left, so closing and reopening it loses nothing. */
  initialTab?: HelpTab;
  initialScrollTop?: number;
  /** Told of every change of page and of scroll position, for the owner to open Help there again. */
  onPlaceChange?: (place: HelpPlace) => void;
  /** Whether the pages on experimental features are listed. */
  showExperimental?: boolean;
  onClose: () => void;
  /** Opens the bug report; the button sits beside the title. */
  onBugReport?: () => void;
}

export function HelpPanel({
  onClose,
  onBugReport,
  initialTab = 'overview',
  initialScrollTop = 0,
  onPlaceChange,
  showExperimental = false,
}: HelpPanelProps) {
  const { t } = useTranslation('help');
  const [activeTab, setActiveTab] = useState<HelpTab>(initialTab);
  useEscape(onClose);

  const contentRef = useRef<HTMLDivElement>(null);
  const placeChanged = useRef(onPlaceChange);
  placeChanged.current = onPlaceChange;

  // Opens where it was left.
  useLayoutEffect(() => {
    if (contentRef.current && initialScrollTop > 0) contentRef.current.scrollTop = initialScrollTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A page chosen from the strip starts at its top.
  const chooseTab = useCallback((id: HelpTab) => {
    setActiveTab(id);
    if (contentRef.current) contentRef.current.scrollTop = 0;
    placeChanged.current?.({ tab: id, scrollTop: 0 });
  }, []);

  // The strip of pages. When the panel is too narrow for all of them it
  // scrolls, with an arrow at each end, as the search tabs do; a tab is
  // always as wide as its label.
  const stripRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollOn, setCanScrollOn] = useState(false);
  const updateStrip = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const room = strip.scrollWidth - strip.clientWidth;
    // In a right-to-left interface scrollLeft runs from 0 down to a negative number.
    const scrolled = Math.abs(strip.scrollLeft);
    setOverflowing(room > 1);
    setCanScrollBack(scrolled > 1);
    setCanScrollOn(scrolled < room - 1);
  }, []);
  useEffect(() => {
    updateStrip();
    const strip = stripRef.current;
    window.addEventListener('resize', updateStrip);
    // The panel is also resized by the sidebar's splitter and by folding it.
    const observer = typeof ResizeObserver !== 'undefined' && strip ? new ResizeObserver(updateStrip) : null;
    if (observer && strip) observer.observe(strip);
    return () => {
      window.removeEventListener('resize', updateStrip);
      observer?.disconnect();
    };
  }, [updateStrip, showExperimental]);
  const scrollStrip = (towardsEnd: boolean) => {
    const strip = stripRef.current;
    if (!strip) return;
    const rtl = document.documentElement.dir === 'rtl';
    strip.scrollBy({ left: (towardsEnd ? 1 : -1) * (rtl ? -1 : 1) * 200, behavior: 'smooth' });
  };
  // The open page's tab is never left out of sight.
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-help-tab="${activeTab}"]`);
    tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    updateStrip();
  }, [activeTab, updateStrip]);

  const tabs: { id: HelpTab; label: string }[] = [
    { id: 'overview', label: t('panel.tabs.overview') },
    { id: 'term-search', label: t('panel.tabs.termSearch') },
    { id: 'search-modes', label: t('panel.tabs.searchModes') },
    { id: 'wildcards', label: t('panel.tabs.wildcards') },
    { id: 'name-search', label: t('panel.tabs.nameSearch') },
    ...(showExperimental ? [{ id: 'variant-search' as const, label: t('panel.tabs.variantSearch') }] : []),
    { id: 'features', label: t('panel.tabs.features') },
    { id: 'mcp', label: t('panel.tabs.mcp') },
  ];

  const renderContent = () => {
    switch (activeTab) {
      case 'overview':
        return <OverviewTab />;
      case 'term-search':
        return <TermSearchTab />;
      case 'name-search':
        return <NameSearchTab />;
      case 'variant-search':
        return <VariantSearchTab />;
      case 'search-modes':
        return <SearchModesTab />;
      case 'wildcards':
        return <WildcardsTab />;
      case 'features':
        return <FeaturesTab />;
      case 'mcp':
        return <McpTab />;
    }
  };

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header */}
      <div className="h-14 border-b border-app-border-light px-6 flex items-center justify-between flex-shrink-0 bg-app-surface">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="font-semibold text-app-text-primary text-lg truncate">{t('panel.title')}</h2>
          {onBugReport && (
            <button
              onClick={onBugReport}
              title={t('toolbar.bugReportTitle', { ns: 'app' })}
              data-testid="help-bug-report"
              className="px-3 py-1.5 rounded text-sm font-medium transition-colors flex-shrink-0
                         bg-app-surface-variant text-app-text-primary hover:bg-app-accent-light"
            >
              {t('toolbar.bugReport', { ns: 'app' })}
            </button>
          )}
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded hover:bg-app-accent-light transition-colors"
          title={t('panel.close')}
        >
          <svg className="w-5 h-5 text-app-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-end gap-1 px-6 pt-4 bg-app-surface border-b border-app-border-light flex-shrink-0">
        {overflowing && (
          <StripArrow back disabled={!canScrollBack} label={t('panel.scrollTabsBack')} onClick={() => scrollStrip(false)} />
        )}
        <div ref={stripRef} onScroll={updateStrip} className="flex gap-1 flex-1 min-w-0 overflow-hidden" data-testid="help-tabs">
          {tabs.map(tab => (
            <TabButton
              key={tab.id}
              id={tab.id}
              label={tab.label}
              active={activeTab === tab.id}
              onClick={chooseTab}
            />
          ))}
        </div>
        {overflowing && (
          <StripArrow disabled={!canScrollOn} label={t('panel.scrollTabsOn')} onClick={() => scrollStrip(true)} />
        )}
      </div>

      {/* Content */}
      <div
        ref={contentRef}
        onScroll={(e) => placeChanged.current?.({ tab: activeTab, scrollTop: e.currentTarget.scrollTop })}
        className="flex-1 overflow-y-auto p-6"
        data-testid="help-content"
      >
        <div className="max-w-3xl">
          {renderContent()}
        </div>
      </div>
    </div>
  );
}
