/**
 * The two things a user pastes to connect an MCP client to the server installed
 * with Kashshaf, and where that server is on each operating system.
 */

export type McpOs = 'windows' | 'macos' | 'linux';

/** Where the installer puts the server, and what a client is pointed at. */
export const MCP_USUAL: Record<McpOs, { command: string; args: string[] }> = {
  windows: { command: 'C:\\Program Files\\Kashshaf\\kashshaf-mcp.exe', args: [] },
  macos: { command: '/Applications/Kashshaf.app/Contents/MacOS/kashshaf-mcp', args: [] },
  linux: { command: '/usr/bin/kashshaf-mcp', args: [] },
};

/** The `mcpServers` entry most clients' JSON config takes. */
export function jsonConfig(command: string, args: string[] = []): string {
  const server = args.length > 0 ? { command, args } : { command };
  return JSON.stringify({ mcpServers: { kashshaf: server } }, null, 2);
}

/** The command by itself, for a client that asks for it in another form. */
export function commandLine(command: string, args: string[] = []): string {
  return [`"${command}"`, ...args].join(' ');
}

/** The operating system this page is open on, as far as the browser says. */
export function guessOs(platform: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): McpOs {
  if (/Mac/i.test(platform)) return 'macos';
  if (/Linux|X11/i.test(platform)) return 'linux';
  return 'windows';
}
