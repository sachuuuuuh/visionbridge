import './styles.css';
import { initApi } from './api';
import { dashboardPage } from './pages/dashboard';
import { providersPage } from './pages/providers';
import { labPage } from './pages/lab';
import { comparePage } from './pages/compare';
import { capturePage } from './pages/capture';
import { historyPage } from './pages/history';
import { opencodePage } from './pages/opencode';
import { settingsPage } from './pages/settings';
import { flowPage } from './pages/flow';
import { runsPage } from './pages/runs';
import { closeAllStreams } from './pages/widgets';

const routes: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  '': dashboardPage,
  providers: providersPage,
  lab: labPage,
  compare: comparePage,
  capture: capturePage,
  flow: flowPage,
  runs: runsPage,
  history: historyPage,
  opencode: opencodePage,
  settings: settingsPage,
};

const NAV: [string, string][] = [
  ['', 'Dashboard'],
  ['providers', 'Providers & Models'],
  ['lab', 'Vision Lab'],
  ['compare', 'Model Comparison'],
  ['capture', 'Browser Capture'],
  ['flow', 'Live Flow'],
  ['runs', 'Runs'],
  ['history', 'Review History'],
  ['opencode', 'OpenCode Integration'],
  ['settings', 'Settings'],
];

function renderShell(): void {
  const app = document.getElementById('app')!;
  app.innerHTML = `
    <nav aria-label="Main navigation">
      <div class="brand">VisionBridge<small id="addr"></small></div>
      ${NAV.map(([k, label]) => `<a href="#/${k}" data-route="${k}">${label}</a>`).join('')}
    </nav>
    <main id="view" tabindex="-1"></main>`;
  document.getElementById('addr')!.textContent = location.host;
  window.addEventListener('hashchange', route);
}

async function route(): Promise<void> {
  const hash = location.hash.replace(/^#\/?/, '');
  const name = hash.split('/')[0];
  const view = document.getElementById('view')!;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('data-route') === name));
  closeAllStreams(); // release SSE connections before re-rendering
  view.innerHTML = '';
  const handler = routes[name] ?? dashboardPage;
  try {
    await handler(view);
  } catch (e) {
    view.innerHTML = `<div class="card"><h3>Error</h3><p class="sev-critical"></p></div>`;
    view.querySelector('p')!.textContent = (e as Error).message;
  }
  view.focus();
}

(async () => {
  renderShell();
  try {
    await initApi();
  } catch (e) {
    document.getElementById('view')!.innerHTML =
      `<div class="card"><h3>Backend unavailable</h3><p>${(e as Error).message}</p></div>`;
  }
  await route();
})();
