import { useEffect, useState } from 'react';
import { isDesktopTarget } from '../../utils/platform';
import { MCP_USUAL, commandLine, jsonConfig, guessOs, type McpOs } from '../../utils/mcpSetup';
import type { McpSetup } from '../../api/tauri';

const OS_LABEL: Record<McpOs, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

/** What differs from one operating system to the next. */
const PER_OS: Record<McpOs, { where: string; notes: string[] }> = {
  windows: {
    where: 'kashshaf-mcp.exe, in the folder Kashshaf is installed in, beside Kashshaf.exe.',
    notes: [
      'It has no window. While a client is using it, Task Manager lists it as kashshaf-mcp.exe.',
      'Double-clicking kashshaf-mcp.exe opens a console that says whether it found the corpus and prints the text below.',
    ],
  },
  macos: {
    where: 'kashshaf-mcp, inside the application: Kashshaf.app/Contents/MacOS/.',
    notes: [
      'Move Kashshaf to the Applications folder first. Run from the disk image or from Downloads, macOS starts it from a temporary copy whose path does not last.',
      'It has no window and no Dock icon. Activity Monitor lists it as kashshaf-mcp.',
    ],
  },
  linux: {
    where: 'kashshaf-mcp, in /usr/bin, when Kashshaf was installed from the .deb package.',
    notes: [
      'AppImage: the server is inside the image, so the client is pointed at the AppImage itself with --mcp. Kashshaf started that way opens no window. Keep the AppImage where it is, or connect it again after moving it.',
      'It has no window. It is listed among the processes as kashshaf-mcp.',
    ],
  },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h3 className="text-lg font-semibold text-app-accent mb-2">{title}</h3>
      {children}
    </div>
  );
}

/** A block of text to paste, with a button that copies it. */
function Copyable({ text, label }: { text: string; label: string }) {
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
        aria-label={`Copy ${label}`}
        className="absolute top-2 right-2 h-7 px-2 rounded border border-app-border-light bg-white text-xs
                   text-app-text-primary hover:bg-app-accent-light transition-colors"
      >
        {copied ? 'Copied' : 'Copy'}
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
      <Section title="Kashshāf MCP">
        <p className="text-app-text-secondary leading-relaxed mb-2">
          Kashshāf MCP lets an AI assistant search the corpus on this computer. You ask in a conversation ("find
          where al-Jāḥiẓ uses this root near that word"), the assistant runs the searches, reads the pages and
          answers with citations. It is a small program installed with Kashshaf, and it speaks the Model Context
          Protocol (MCP), the standard way assistants use outside tools.
        </p>
        <ul className="list-disc list-inside text-app-text-secondary space-y-2">
          <li>It works with any <strong>MCP client</strong> that can start a program on your computer: desktop assistants, coding agents and editors. It does not work with a chat website in a browser</li>
          <li>The client starts it when a conversation opens and closes it afterwards; you never open it yourself</li>
          <li>Kashshaf does not have to be open, but the corpus has to be downloaded (corpus 5.0.0 or later)</li>
          <li>It only reads the corpus, and it uses no network. The pages the assistant reads become part of your conversation with it</li>
        </ul>
        {!isDesktopTarget() && (
          <p className="mt-3 p-3 bg-app-surface-variant rounded-lg text-sm text-app-text-secondary">
            It comes with the desktop application and searches the corpus that application downloaded. It does
            not work with this web version.
          </p>
        )}
      </Section>

      <Section title="Connecting a Client">
        <div className="flex gap-1.5 mb-3" role="tablist" aria-label="Operating system">
          {(Object.keys(OS_LABEL) as McpOs[]).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={os === id}
              onClick={() => setOs(id)}
              className={`h-8 px-4 rounded text-xs font-medium transition-colors ${os === id
                ? 'bg-app-accent text-white shadow-sm'
                : 'bg-white text-app-text-primary hover:bg-app-accent-light border border-app-border-light'
                }`}
            >
              {OS_LABEL[id]}
            </button>
          ))}
        </div>

        <p className="text-app-text-secondary leading-relaxed">
          <strong>Where it is:</strong> {details.where}
        </p>

        {here?.problem === 'translocated' && (
          <p className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-app-text-primary" data-testid="mcp-problem">
            Kashshaf is running from a temporary copy. Quit it, move it to the Applications folder, open it from
            there, and come back to this page for the exact text.
          </p>
        )}
        {here?.problem === 'missing' && (
          <p className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-app-text-primary" data-testid="mcp-problem">
            Kashshāf MCP was not found beside this copy of Kashshaf. Installing Kashshaf again puts it there.
          </p>
        )}

        <p className="text-app-text-secondary leading-relaxed mt-4">
          <strong>The command:</strong> in the client's MCP settings, add a server named kashshaf that runs this.
        </p>
        <Copyable text={commandLine(shown.command, shown.args)} label="the command" />

        <p className="text-app-text-secondary leading-relaxed mt-4">
          <strong>As a JSON config:</strong> most clients keep their servers in a JSON file and take an entry
          like this (inside the existing <code className="bg-app-surface-variant px-1 rounded text-xs">mcpServers</code> if
          the file has one). Save it and restart the client. Your client's documentation says where its file is.
        </p>
        <Copyable text={jsonConfig(shown.command, shown.args)} label="the JSON config" />

        <p className="text-xs text-app-text-tertiary mt-2" data-testid="mcp-path-note">
          {exact
            ? 'This is the path on this computer.'
            : 'This is the usual path. Change it if Kashshaf is installed somewhere else.'}
        </p>

        <ul className="list-disc list-inside text-app-text-secondary space-y-2 mt-4">
          {details.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Section>

      <Section title="What the Assistant Can Do">
        <ul className="list-disc list-inside text-app-text-secondary space-y-1">
          <li>Find books by title or author, in Arabic or romanized, by death year and genre</li>
          <li>Search words and phrases by surface form, lemma or root, with AND and OR</li>
          <li>Search for terms near each other</li>
          <li>Read a page in full and the pages around it</li>
          <li>List a book's headings and its edition</li>
        </ul>
        <p className="text-app-text-secondary leading-relaxed mt-2">
          Each result comes with a citation to the volume and page. Check a passage in the reader before you
          quote it: an assistant can misread a page, as anyone can.
        </p>
      </Section>
    </div>
  );
}
