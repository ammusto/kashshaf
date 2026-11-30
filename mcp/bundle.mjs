// Builds kashshaf-mcp and puts it where the Tauri bundler takes it from:
// src-tauri/binaries/kashshaf-mcp-<target triple>[.exe] (bundle.externalBin in
// tauri.conf.json). The installers then carry it beside the app's executable.
//
// Run by `tauri build` (beforeBuildCommand), which names the target it is
// building for in TAURI_ENV_TARGET_TRIPLE; by hand, `npm run bundle:mcp`
// builds for this machine.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const host = /^host: (.+)$/m.exec(read('rustc', ['-vV']))?.[1].trim();
if (!host) throw new Error('rustc -vV did not name a host');
const triple = process.env.TAURI_ENV_TARGET_TRIPLE || host;
if (triple.startsWith('universal')) {
  throw new Error(`kashshaf-mcp: build each macOS architecture on its own and join them with lipo (asked for ${triple})`);
}
// Cargo puts a build for the machine's own target in target/release, and one
// for a named other target in target/<triple>/release.
const cross = triple !== host;
const args = ['build', '--release', '-p', 'kashshaf-mcp-server', ...(cross ? ['--target', triple] : [])];
console.log(`kashshaf-mcp: cargo ${args.join(' ')}`);
execFileSync('cargo', args, { cwd: root, stdio: 'inherit' });

const targetDir = JSON.parse(read('cargo', ['metadata', '--format-version', '1', '--no-deps'])).target_directory;
const ext = triple.includes('windows') ? '.exe' : '';
// Cargo's name for it is kashshaf-mcp-server; installed, it is kashshaf-mcp.
const built = join(targetDir, cross ? triple : '', 'release', `kashshaf-mcp-server${ext}`);
if (statSync(built).size === 0) throw new Error(`${built} is empty`);
const dest = join(root, 'src-tauri', 'binaries', `kashshaf-mcp-${triple}${ext}`);
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(built, dest);
console.log(`kashshaf-mcp: ${built} -> ${dest} (${statSync(dest).size} bytes)`);
