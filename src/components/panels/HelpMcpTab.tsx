import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { isDesktopTarget } from '../../utils/platform';
import { MCP_USUAL, commandLine, jsonConfig, guessOs, type McpOs } from '../../utils/mcpSetup';
import type { McpSetup } from '../../api/tauri';

const OS_LABEL: Record<McpOs, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

/** What differs from one operating system to the next: keys into the help namespace. */
const PER_OS = {
  windows: {
    where: 'mcp.os.windows.where',
    notes: ['mcp.os.windows.notes.noWindow', 'mcp.os.windows.notes.console'],
  },
  macos: {
    where: 'mcp.os.macos.where',
    notes: ['mcp.os.macos.notes.applications', 'mcp.os.macos.notes.noWindow'],
  },
  linux: {
    where: 'mcp.os.linux.where',
    notes: ['mcp.os.linux.notes.appImage', 'mcp.os.linux.notes.noWindow'],
  },
} as const satisfies Record<McpOs, { where: string; notes: readonly string[] }>;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h3 className="text-lg font-semibold text-app-text-primary mb-2">{title}</h3>
      {children}
    </div>
  );
}

/** A block of text to paste, with a button that copies it. */
function Copyable({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation('help');
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard: the text is on screen to select by hand.
    }
  };
  return (
    <div className="relative mt-2">
      <pre className="p-3 pr-20 bg-app-surface-variant rounded-lg text-xs text-app-text-primary overflow-x-auto whitespace-pre-wrap break-all" dir="ltr">
        {text}
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={t('mcp.copy.ariaLabel', { label })}
        className="absolute top-2 right-2 h-7 px-2 rounded border border-app-border-light bg-white text-xs
                   text-app-text-primary hover:bg-app-accent-light transition-colors"
      >
        {copied ? t('mcp.copy.copied') : t('mcp.copy.copy')}
      </button>
    </div>
  );
}

/**
 * Help: what the MCP server installed with Kashshaf is and how an MCP client
 * is connected to it, one tab for each operating system. On the computer the
 * application runs on, the text to paste carries the real path.
 */
export function McpTab() {
  const { t } = useTranslation('help');
  const [setup, setSetup] = useState<McpSetup | null>(null);
  const [os, setOs] = useState<McpOs>(guessOs());

  useEffect(() => {
    if (!isDesktopTarget()) return;
    let alive = true;
    import('../../api/tauri')
      .then((m) => m.getMcpSetup())
      .then((s) => {
        if (!alive) return;
        setSetup(s);
        setOs(s.os);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const here = setup?.os === os ? setup : null;
  const exact = here?.command ? { command: here.command, args: here.args } : null;
  const shown = exact ?? MCP_USUAL[os];
  const details = PER_OS[os];

  return (
    <div className="space-y-4">
      <Section title={t('mcp.about.title')}>
        <p className="text-app-text-secondary leading-relaxed mb-2">
          {t('mcp.about.body')}
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li><Trans t={t} i18nKey="mcp.about.items.anyClient" components={{ strong: <strong /> }} /></li>
          <li>{t('mcp.about.items.startedByClient')}</li>
          <li>{t('mcp.about.items.corpus')}</li>
          <li>{t('mcp.about.items.readOnly')}</li>
        </ul>
        {!isDesktopTarget() && (
          <p className="mt-3 p-3 bg-app-surface-variant rounded-lg text-sm text-app-text-secondary">
            {t('mcp.about.webVersion')}
          </p>
        )}
      </Section>

      <Section title={t('mcp.connecting.title')}>
        <div className="flex gap-1.5 mb-3" role="tablist" aria-label={t('mcp.connecting.osTabsLabel')}>
          {(Object.keys(OS_LABEL) as McpOs[]).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={os === id}
              onClick={() => setOs(id)}
              className={`h-8 px-4 rounded text-xs font-medium transition-colors ${os === id
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
                }`}
            >
              {OS_LABEL[id]}
            </button>
          ))}
        </div>

        <p className="text-app-text-secondary leading-relaxed">
          <Trans
            t={t}
            i18nKey="mcp.connecting.whereItIs"
            values={{ where: t(details.where) }}
            components={{ strong: <strong /> }}
          />
        </p>

        {here?.problem === 'translocated' && (
          <p className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-app-text-primary" data-testid="mcp-problem">
            {t('mcp.connecting.translocated')}
          </p>
        )}
        {here?.problem === 'missing' && (
          <p className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-app-text-primary" data-testid="mcp-problem">
            {t('mcp.connecting.missing')}
          </p>
        )}

        <p className="text-app-text-secondary leading-relaxed mt-4">
          <Trans t={t} i18nKey="mcp.connecting.command" components={{ strong: <strong /> }} />
        </p>
        <Copyable text={commandLine(shown.command, shown.args)} label={t('mcp.connecting.commandLabel')} />

        <p className="text-app-text-secondary leading-relaxed mt-4">
          <Trans
            t={t}
            i18nKey="mcp.connecting.json"
            components={{ strong: <strong />, code: <code className="bg-app-surface-variant px-1 rounded text-xs" /> }}
          />
        </p>
        <Copyable text={jsonConfig(shown.command, shown.args)} label={t('mcp.connecting.jsonLabel')} />

        <p className="text-xs text-app-text-tertiary mt-2" data-testid="mcp-path-note">
          {exact
            ? t('mcp.connecting.exactPath')
            : t('mcp.connecting.usualPath')}
        </p>

        <ul className="list-disc list-inside text-app-text-secondary space-y-2 mt-4">
          {details.notes.map((note) => (
            <li key={note}>{t(note)}</li>
          ))}
        </ul>
      </Section>

      <Section title={t('mcp.capabilities.title')}>
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>{t('mcp.capabilities.items.findBooks')}</li>
          <li>{t('mcp.capabilities.items.search')}</li>
          <li>{t('mcp.capabilities.items.near')}</li>
          <li>{t('mcp.capabilities.items.read')}</li>
          <li>{t('mcp.capabilities.items.headings')}</li>
        </ul>
        <p className="text-app-text-secondary leading-relaxed mt-2">
          {t('mcp.capabilities.caveat')}
        </p>
      </Section>
    </div>
  );
}
