import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AUTH_TIMEOUT_MESSAGE, createAuthFetch, resolveCancellableFetch } from '../../src/adapters/supabase/auth-fetch';

// Servidor HTTP real: permite comprobar que la conexión se cierra de verdad al abortar
interface Probe {
  url: string;
  closed: Promise<number>;
  server: Server;
}

function startServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<Probe> {
  let resolveClosed!: (at: number) => void;
  const closed = new Promise<number>((resolve) => (resolveClosed = resolve));
  const server = createServer((req, res) => {
    // Momento en que el cliente cerró la conexión
    req.socket.once('close', () => resolveClosed(Date.now()));
    handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}/auth/v1/token`, closed, server });
    });
  });
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

async function probe(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const started = await startServer(handler);
  servers.push(started.server);
  return started;
}

const authFetch = (timeoutMs: number) => createAuthFetch({ baseFetch: (input, init) => fetch(input, init), timeoutMs });

describe('createAuthFetch (transporte de Auth)', () => {
  it('un servidor que no responde: falla al agotar el plazo y la conexión se cierra', async () => {
    const { url, closed } = await probe(() => undefined);
    const start = Date.now();
    await expect(authFetch(150)(url, { method: 'POST' })).rejects.toThrow(AUTH_TIMEOUT_MESSAGE);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(140);
    expect(elapsed).toBeLessThan(2_000);
    // El servidor ve el cierre: la cancelación alcanzó el socket
    const closedAt = await closed;
    expect(closedAt - start).toBeLessThan(2_000);
  });

  it('cabeceras recibidas y cuerpo detenido: el plazo cubre también el cuerpo', async () => {
    const { url, closed } = await probe((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"access_token":');
    });
    await expect(authFetch(150)(url)).rejects.toThrow(AUTH_TIMEOUT_MESSAGE);
    await expect(closed).resolves.toBeTypeOf('number');
  });

  it('respeta el aborto de quien llama y cierra la conexión', async () => {
    const { url, closed } = await probe(() => undefined);
    const controller = new AbortController();
    const request = authFetch(5_000)(url, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await expect(request).rejects.toThrow();
    await expect(request).rejects.not.toThrow(AUTH_TIMEOUT_MESSAGE);
    await expect(closed).resolves.toBeTypeOf('number');
  });

  it('una respuesta normal pasa completa, con estado y cabeceras', async () => {
    const { url } = await probe((_req, res) => {
      res.writeHead(400, { 'Content-Type': 'application/json', 'x-prueba': 'si' });
      res.end('{"error_code":"invalid_credentials"}');
    });
    const response = await authFetch(1_000)(url, { method: 'POST', body: '{}' });
    expect(response.status).toBe(400);
    expect(response.headers.get('x-prueba')).toBe('si');
    await expect(response.json()).resolves.toEqual({ error_code: 'invalid_credentials' });
  });

  it('no reintenta: una sola petición aunque falle por plazo', async () => {
    let requests = 0;
    const { url } = await probe(() => {
      requests += 1;
    });
    await expect(authFetch(100)(url)).rejects.toThrow(AUTH_TIMEOUT_MESSAGE);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(requests).toBe(1);
  });
});

describe('resolveCancellableFetch', () => {
  it('en Android prefiere el fetch original de la WebView (CapacitorWebFetch), no el de CapacitorHttp', async () => {
    const calls: string[] = [];
    const scope = {
      fetch: async () => {
        calls.push('capacitorHttp');
        return new Response(null, { status: 204 });
      },
      CapacitorWebFetch: async () => {
        calls.push('webView');
        return new Response(null, { status: 204 });
      },
    };
    await resolveCancellableFetch(scope)('https://x.test');
    expect(calls).toEqual(['webView']);
  });

  it('en el navegador usa el fetch global', async () => {
    const calls: string[] = [];
    const scope = {
      fetch: async () => {
        calls.push('global');
        return new Response(null, { status: 204 });
      },
    };
    await resolveCancellableFetch(scope)('https://x.test');
    expect(calls).toEqual(['global']);
  });
});
