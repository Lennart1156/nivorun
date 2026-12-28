import './style.css';
import { createEngine, type Engine } from './core/Engine';

declare global {
  interface Window {
    __nivorun?: Engine;
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const loadingText = document.getElementById('loading-text');
  if (!canvas) return;
  try {
    const engine = createEngine(canvas);
    window.__nivorun = engine;
    await engine.init();
  } catch (err) {
    console.error('[NIVORUN] fatal startup error', err);
    if (loadingText) {
      loadingText.textContent = 'WEBGL2 COULD NOT START — TRY A DESKTOP BROWSER WITH HARDWARE ACCELERATION';
      loadingText.style.color = '#ff6a4a';
    }
    const sub = document.getElementById('loading-title');
    if (sub) sub.textContent = 'STARTUP FAILED';
  }
}

void boot();
