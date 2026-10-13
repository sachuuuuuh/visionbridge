import { el } from '../dom';

export async function opencodePage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>OpenCode Integration</h1><p class="subtle">Install VisionBridge as an MCP server that OpenCode's coding agent can call.</p>`;

  const tools = [
    ['review_screenshot', 'Submit a screenshot path to the configured vision model and return structured findings.'],
    ['compare_screenshots', 'Compare BEFORE and AFTER screenshots with a vision model.'],
    ['capture_page', 'Capture a URL with Playwright, return path + metadata.'],
    ['capture_and_review', 'Capture a URL and immediately review it (one-call loop).'],
  ];

  view.append(
    el('div', { class: 'card' },
      el('h3', {}, 'MCP server'),
      el('p', {}, 'Entry point: ', el('code', {}, 'dist/mcp/index.js'), ' (built by ', el('code', {}, 'npm run build'), ')'),
      el('p', {}, 'Transport: stdio (recommended for local tools). The dashboard does not need to stay open for the MCP server to answer tool calls; if it is running, tool events also appear in Live Flow.'),
    ),
    el('div', { class: 'card' },
      el('h3', {}, 'Available tools'),
      el('table', {}, el('tr', {}, el('th', {}, 'Tool'), el('th', {}, 'Description')),
        ...tools.map(([n, d]) => el('tr', {}, el('td', { class: 'mono' }, n), el('td', {}, d)))),
    ),
    el('div', { class: 'card' },
      el('h3', {}, 'Install into OpenCode'),
      el('p', {}, 'Detected config: ', el('code', {}, '~/.config/opencode/opencode.jsonc'), ' (Linux) / ', el('code', {}, '%APPDATA%\\opencode\\opencode.jsonc'), ' (Windows).'),
      el('pre', {}, 'npm run build\nnpm run install:opencode'),
      el('p', { class: 'subtle' }, 'The installer shows the proposed change, makes a timestamped backup, preserves all existing settings, and only touches', el('code', {}, 'mcp.servers.visionbridge'), '.'),
      el('p', {}, 'Uninstall: ', el('code', {}, 'npm run uninstall:opencode')),
    ),
    el('div', { class: 'card' },
      el('h3', {}, 'Try it'),
      el('pre', {}, `opencode -p "Use the capture_and_review tool on http://localhost:3000 in desktop view and list the findings"`),
    ),
  );
}
