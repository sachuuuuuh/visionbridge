import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest { path: string; auth?: string; body: any }

/** Minimal OpenAI-compatible mock that validates image payloads and returns JSON findings. */
export async function startMockProvider(opts: { failStatus?: number; malformed?: boolean; empty?: boolean; requireImage?: boolean; visionAnswer?: string } = {}) {
  const requests: RecordedRequest[] = [];
  const server = http.createServer(async (req, res) => {
    let bodyText = '';
    req.on('data', c => { bodyText += c; });
    req.on('end', () => {
      const body = bodyText ? JSON.parse(bodyText) : undefined;
      requests.push({ path: req.url ?? '', auth: req.headers.authorization, body });
      if (req.url?.endsWith('/models')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: [{ id: 'mock-vision-1' }, { id: 'mock-text-1' }] }));
        return;
      }
      if (!req.url?.endsWith('/chat/completions')) {
        res.statusCode = 404; res.end(JSON.stringify({ error: { message: 'not found' } })); return;
      }
      if (opts.failStatus) {
        res.statusCode = opts.failStatus; res.end(JSON.stringify({ error: { message: `mock failure ${opts.failStatus}` } })); return;
      }
      if (opts.malformed) { res.setHeader('content-type', 'text/plain'); res.end('not json'); return; }
      if (opts.empty) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: '' } }] })); return; }
      const content = body?.messages?.[1]?.content ?? body?.messages?.[0]?.content ?? [];
      const hasImage = Array.isArray(content) && content.some((c: any) => c.type === 'image_url' && c.image_url?.url?.startsWith('data:image/'));
      if (opts.requireImage && !hasImage) {
        res.statusCode = 400; res.end(JSON.stringify({ error: { message: 'image required' } })); return;
      }
      const answer = hasImage
        ? JSON.stringify({
            summary: 'Mock visual analysis complete.',
            topFindings: ['Mock critical finding'],
            findings: [{ title: 'Mock critical finding', severity: 'critical', category: 'layout', description: 'Simulated overlap detected by mock.', recommendation: 'Fix padding on header.', confidence: 'high' }],
            strengths: ['Everything is structured'], nextSteps: ['Verify on real provider'], limitations: ['This is a mock provider.'],
          })
        : 'pong';
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: answer } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => new Promise<void>(r => server.close(() => r())),
  };
}
