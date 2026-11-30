import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { McpTab } from './HelpMcpTab';

const bridge = vi.hoisted(() => ({ getMcpSetup: vi.fn() }));
vi.mock('../../api/tauri', () => bridge);

afterEach(() => {
  cleanup();
  bridge.getMcpSetup.mockReset();
});

describe('the MCP help tab', () => {
  it('shows this computer\'s own path, and the usual one for another system', async () => {
    bridge.getMcpSetup.mockResolvedValue({ os: 'windows', command: 'D:\\Apps\\Kashshaf\\kashshaf-mcp.exe', args: [], problem: null });
    render(<McpTab />);
    await waitFor(() => expect(screen.getByTestId('mcp-path-note').textContent).toMatch(/on this computer/));
    expect(screen.getByText('"D:\\Apps\\Kashshaf\\kashshaf-mcp.exe"')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'macOS' }));
    expect(screen.getByTestId('mcp-path-note').textContent).toMatch(/usual path/);
    expect(screen.getByText('"/Applications/Kashshaf.app/Contents/MacOS/kashshaf-mcp"')).toBeTruthy();
    expect(screen.getByText(/Move Kashshaf to the Applications folder first/)).toBeTruthy();
  });

  it('points an AppImage at itself, and copies what it shows', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    bridge.getMcpSetup.mockResolvedValue({ os: 'linux', command: '/home/u/Kashshaf.AppImage', args: ['--mcp'], problem: null });
    render(<McpTab />);
    await waitFor(() => expect(screen.getByText('"/home/u/Kashshaf.AppImage" --mcp')).toBeTruthy());
    fireEvent.click(screen.getByLabelText('Copy the command'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('"/home/u/Kashshaf.AppImage" --mcp'));
    expect(JSON.parse(screen.getByText(/mcpServers/, { selector: 'pre' }).textContent!).mcpServers.kashshaf.args).toEqual(['--mcp']);
  });

  it('says so when macOS runs the app from a temporary copy', async () => {
    bridge.getMcpSetup.mockResolvedValue({ os: 'macos', command: null, args: [], problem: 'translocated' });
    render(<McpTab />);
    await waitFor(() => expect(screen.getByTestId('mcp-problem').textContent).toMatch(/Applications folder/));
  });
});
