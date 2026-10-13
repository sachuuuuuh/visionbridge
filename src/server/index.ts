import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { ConfigStore } from './config.js';
import { CredentialStore } from './credentials.js';
import { EventBus } from './events.js';
import { HistoryStore } from './history.js';
import { buildRouter } from './routes.js';
import { validHostHeader, validOrigin } from './security.js';
import type { ServerContext } from './context.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function findFreePort(preferred: number): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(preferred, '127.0.0.1', () => {
      const addr = srv.address() as net.AddressInfo;
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', () => {
      const srv2 = net.createServer();
      srv2.listen(0, '127.0.0.1', () => {
        const addr = srv2.address() as net.AddressInfo;
        srv2.close(() => resolve(addr.port));
      });
    });
  });
}

export async function startServer(opts: { port?: number; openBrowser?: boolean } = {}): Promise<{ port: number; close: () => Promise<void> }> {
  const port = await findFreePort(opts.port ?? parseInt(process.env.PORT ?? '4173', 10));
  const config = new ConfigStore();
  const creds = new CredentialStore();
  const bus = new EventBus({
    maxEventsPerRun: config.settings.retention.maxEventsPerRun,
    maxRuns: config.settings.retention.maxRuns,
  });
  const history = new HistoryStore(() => config.settings);
  const sessionToken = crypto.randomBytes(24).toString('hex');
  const ctx: ServerContext = { config, creds, bus, history, port, sessionToken };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Security middleware: loopback host + origin validation, CSRF via secret header for mutations.
  app.use((req, res, next) => {
    if (!validHostHeader(req.headers.host, [port])) {
      return res.status(403).json({ error: 'Forbidden: invalid Host header.' });
    }
    if (!validOrigin(req.headers.origin, [port])) {
      return res.status(403).json({ error: 'Forbidden: invalid Origin.' });
    }
    // State-changing requests require the session token header except the initial token fetch.
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method) && !req.path.startsWith('/api/ipc/mcp-event')) {
      const token = req.headers['x-visionbridge-session'];
      if (token !== sessionToken) {
        return res.status(403).json({ error: 'Forbidden: missing or invalid session token.' });
      }
    }
    next();
  });

  // The frontend obtains the per-session token from this endpoint (loopback-only,
  // same-origin GET). The token is injected into the served HTML instead so that
  // no extra request is needed.
  app.get('/api/token', (req, res) => {
    if (!validOrigin(req.headers.origin, [port]) && req.headers.origin) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    res.json({ token: sessionToken });
  });

  app.use('/api', buildRouter(ctx));

  // Serve the built client.
  const clientDist = path.resolve(__dirname, '../../client/dist');
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    const index = path.join(clientDist, 'index.html');
    if (fs.existsSync(index)) res.sendFile(index);
    else res.status(503).send('Client not built. Run `npm run build` or `npm run dev`.');
  });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(port, '127.0.0.1', () => resolve(s));
  });
  // eslint-disable-next-line no-console
  console.log(`VisionBridge running at http://127.0.0.1:${port}`);

  // Best-effort: record the dashboard port so the MCP server can report events.
  fs.writeFileSync(path.join((await import('./paths.js')).dataDir(), 'server.json'), JSON.stringify({ port, pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');

  if (opts.openBrowser) {
    const { exec } = await import('node:child_process');
    const url = `http://127.0.0.1:${port}`;
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, () => {});
  }

  return { port, close: () => new Promise(r => server.close(() => r())) };
}

// CLI entry when run directly
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  startServer({ openBrowser: process.argv.includes('--open') }).catch(e => {
    // eslint-disable-next-line no-console
    console.error('Failed to start VisionBridge:', e);
    process.exit(1);
  });
}
