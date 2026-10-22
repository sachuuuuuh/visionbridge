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

// Toast container
const toastContainer = document.createElement('div');
toastContainer.className = 'toast-container';
toastContainer.setAttribute('role', 'region');
toastContainer.setAttribute('aria-label', 'Notifications');
toastContainer.setAttribute('aria-live', 'polite');

function showToast(message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.setAttribute('role', 'alert');
  toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  
  const iconMap = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ'
  };
  
  toast.innerHTML = `
    <span class="toast-icon" aria-hidden="true">${iconMap[type]}</span>
    <div class="toast-content">${message}</div>
    <button class="toast-close" aria-label="Dismiss">&times;</button>
  `;
  
  toast.querySelector('.toast-close')!.addEventListener('click', () => {
    toast.classList.add('removing');
    toast.addEventListener('animationend', () => toast.remove());
  });
  
  toastContainer.appendChild(toast);
  
  if (type !== 'error') {
    setTimeout(() => {
      if (toast.isConnected) {
        toast.classList.add('removing');
        toast.addEventListener('animationend', () => toast.remove());
      }
    }, 8000);
  }
}

export function toast(message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') {
  showToast(message, type);
}

function createThemeToggle(): HTMLElement {
  const btn = document.createElement('button');
  btn.className = 'theme-toggle';
  btn.setAttribute('aria-label', 'Toggle theme');
  btn.setAttribute('type', 'button');
  
  const updateIcon = () => {
    const theme = document.documentElement.getAttribute('data-theme') || 
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    btn.innerHTML = theme === 'dark' 
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg><span>Dark</span>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>Light</span>`;
  };
  
  btn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const newTheme = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateIcon();
  });
  
  const savedTheme = localStorage.getItem('theme');
  if (savedTheme) {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }
  updateIcon();
  
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!localStorage.getItem('theme')) {
      document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light');
      updateIcon();
    }
  });
  
  return btn;
}

function renderShell(): void {
  const app = document.getElementById('app')!;
  app.innerHTML = `
    <a href="#view" class="skip-link">Skip to main content</a>
    <nav aria-label="Main navigation">
      <div class="brand">VisionBridge<small id="addr"></small></div>
      ${NAV.map(([k, label]) => `<a href="#/${k}" data-route="${k}">${label}</a>`).join('')}
    </nav>
    <main id="view" tabindex="-1"></main>
  `;
  document.getElementById('addr')!.textContent = location.host;
  
  const nav = document.querySelector('nav')!;
  nav.appendChild(createThemeToggle());
  
  document.body.appendChild(toastContainer);
  
  window.addEventListener('hashchange', route);
}

async function route(): Promise<void> {
  const hash = location.hash.replace(/^#\/?/, '');
  const name = hash.split('/')[0];
  const view = document.getElementById('view')!;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('data-route') === name));
  closeAllStreams();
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

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    // TODO: Implement command palette
  }
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
  }
});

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