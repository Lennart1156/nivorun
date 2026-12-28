// Shared Chromium launcher for the NIVORUN browser tests (smoke + visual QA).
// Prefers a Playwright-cached full Chromium build, adds SwiftShader flags for GPU-less CI
// machines and wires up extracted system libraries on minimal Linux images.
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CHROME_ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-networking', '--mute-audio'];

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith('chromium')).sort().reverse()) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win/chrome.exe']) {
      const p = join(cache, dir, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

/** On minimal Linux images the system Chromium libs live in these extracted folders. */
export function ensureLibs() {
  for (const [k, p] of [['LD_LIBRARY_PATH', '/tmp/clibs/usr/lib/x86_64-linux-gnu'], ['FONTCONFIG_FILE', '/tmp/fonts/fonts.conf']]) {
    if (!process.env[k] && existsSync(p)) process.env[k] = p;
  }
}

export async function launchBrowser(extraArgs = []) {
  ensureLibs();
  const args = [...CHROME_ARGS, ...extraArgs];
  const exe = findChrome();
  if (exe) {
    try { return await chromium.launch({ executablePath: exe, args }); } catch (e) { console.log('custom chrome failed:', String(e).slice(0, 200)); }
  }
  return chromium.launch({ args });
}
