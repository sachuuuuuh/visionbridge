let token: string | null = null;

export async function initApi(): Promise<void> {
  const res = await fetch('/api/token');
  if (!res.ok) throw new Error('Could not obtain session token. Is the backend running?');
  token = (await res.json()).token;
}

async function req(path: string, options: RequestInit = {}, retry = true): Promise<any> {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-visionbridge-session': token } : {}),
      ...(options.headers ?? {}),
    },
  });
  // Server restarts rotate the session token: refresh once and retry.
  if (res.status === 403 && retry) {
    try { await initApi(); return await req(path, options, false); } catch { /* fall through */ }
  }
  let body: any = null;
  const text = await res.text();
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body;
}

export const api = {
  get: (p: string) => req(p),
  post: (p: string, body?: unknown) => req(p, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  put: (p: string, body?: unknown) => req(p, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  del: (p: string) => req(p, { method: 'DELETE' }),
};

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',').pop() ?? '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
