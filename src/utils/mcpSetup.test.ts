import { describe, it, expect } from 'vitest';
import { commandLine, jsonConfig, guessOs } from './mcpSetup';

describe('what is pasted to connect an MCP client', () => {
  it('writes a Windows path as JSON takes it, and leaves args out when there are none', () => {
    const text = jsonConfig('C:\\Program Files\\Kashshaf\\kashshaf-mcp.exe');
    expect(text).toContain('"C:\\\\Program Files\\\\Kashshaf\\\\kashshaf-mcp.exe"');
    expect(text).not.toContain('args');
    expect(JSON.parse(text).mcpServers.kashshaf.command).toBe('C:\\Program Files\\Kashshaf\\kashshaf-mcp.exe');
  });

  it('points an AppImage at itself with the flag', () => {
    expect(JSON.parse(jsonConfig('/home/u/Kashshaf.AppImage', ['--mcp'])).mcpServers.kashshaf)
      .toEqual({ command: '/home/u/Kashshaf.AppImage', args: ['--mcp'] });
    expect(commandLine('/home/u/Kashshaf.AppImage', ['--mcp']))
      .toBe('"/home/u/Kashshaf.AppImage" --mcp');
  });

  it('guesses the operating system for the tab shown first', () => {
    expect(guessOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('macos');
    expect(guessOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(guessOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
  });
});
