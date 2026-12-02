import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { forgetRecentRefreshFailure, VERIFIED_AUTH_JS_VERSIONS } from '../../src/adapters/supabase/sdk-refresh-failure-cache';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService, PROVIDER_RENEWAL_MARGIN_MS } from '../../src/application/services/AuthApplicationService';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, delayedScheduler, type Disk } from '../support/test-stores';

/**
 * Pérdida y recuperación de la red con el SDK real, el cableado de la app (createSupabaseAuth) y
 * un disco compartido que se reabre. El reloj (Date) es simulado: el plazo de la operación, la
 * ventana de reintentos del SDK (30 s) y su caché de fallos de renovación (60 s) dependen de él.
 * Los temporizadores del servicio no se disparan solos: los plazos se comprueban por el reloj.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const RECOVERY = `${KEY}:recovery`;
const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);
const HOUR = 3_600_000;
const OPERATION_MS = 15_000;
// Corte largo: el SDK agota su ventana de reintentos (30 s) en un solo intento
const LONG_OUTAGE = 31_000;

const clients: SupabaseClient[] = [];

type Transport = (server: ReturnType<typeof createFakeAuthServer>) => typeof fetch;

function setup(
  store: ControlledStore,
  transport?: Transport,
  operationTimeoutMs = OPERATION_MS,
  scheduler: ReturnType<typeof delayedScheduler> = delayedScheduler(),
) {
  const server = createFakeAuthServer();
  const fetch = transport ? transport(server) : server.fetch;
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch });
  clients.push(client);
  const service = new AuthApplicationService(gateway, {
    operationTimeoutMs,
    sessionBarrier,
    schedule: scheduler.schedule,
  });
  return { server, service };
}

async function reopenOn(disk: Disk) {
  const ctx = setup(new ControlledStore(new Map(disk)));
  await ctx.service.initialize().catch(() => undefined);
  return ctx.service.state.status;
}

const outcomeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { code?: string }) => error.code ?? 'error',
  );

const urlOf = (input: Parameters<typeof fetch>[0]) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
const isRefresh = (input: Parameters<typeof fetch>[0]) => urlOf(input).includes('grant_type=refresh_token');
const refreshCalls = (calls: string[]) => calls.filter((route) => route === 'refresh').length;
const storedRefreshToken = (disk: Disk) => (JSON.parse(disk.get(KEY) ?? 'null') as { refresh_token?: string } | null)?.refresh_token;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
  vi.useRealTimers();
});

describe('red perdida y restaurada', () => {
  it('dependencia interna aislada: versión del SDK verificada, campo con la forma esperada y márgenes', () => {
    const installed = (name: string) =>
      (JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf-8')) as { version: string }).version;
    const declared = (JSON.parse(readFileSync('package.json', 'utf-8')) as { dependencies: Record<string, string> }).dependencies;
    // Versión controlada: exacta en package.json e instalada igual; auth-js en la lista verificada
    expect(declared['@supabase/supabase-js']).toBe(installed('@supabase/supabase-js'));
    expect(VERIFIED_AUTH_JS_VERSIONS).toContain(installed('@supabase/auth-js'));
    const constants = readFileSync('node_modules/@supabase/auth-js/dist/module/lib/constants.js', 'utf-8');
    // Margen de renovación del SDK (3 ciclos de 30 s = 90 s) cubierto por el de la app
    expect(constants).toMatch(/AUTO_REFRESH_TICK_DURATION_MS = 30 \* 1000/);
    expect(constants).toMatch(/EXPIRY_MARGIN_MS = AUTO_REFRESH_TICK_THRESHOLD \* AUTO_REFRESH_TICK_DURATION_MS/);
    expect(constants).toMatch(/AUTO_REFRESH_TICK_THRESHOLD = 3;/);
    expect(PROVIDER_RENEWAL_MARGIN_MS).toBeGreaterThanOrEqual(90_000 + 30_000);
    const { client } = createSupabaseAuth(CONFIG, new ControlledStore(), { storageKey: KEY, fetch: createFakeAuthServer().fetch });
    clients.push(client);
    expect(forgetRecentRefreshFailure(client.auth)).toBe(true);
    // Forma desconocida (otra versión): no se toca nada
    const unknownShape = { lastRefreshFailure: 'otra-cosa' };
    expect(forgetRecentRefreshFailure(unknownShape)).toBe(false);
    expect(unknownShape.lastRefreshFailure).toBe('otra-cosa');
    expect(forgetRecentRefreshFailure({})).toBe(false);
  });

  it('«Reintentar» con la red de vuelta renueva aunque el SDK conserve el fallo anterior en su caché', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    let networkDown = false;
    const ctx = setup(store, (server) => async (input, init) => {
      if (networkDown && isRefresh(input)) {
        vi.setSystemTime(Date.now() + LONG_OUTAGE);
        throw new TypeError('Failed to fetch');
      }
      return server.fetch(input, init);
    });
    expect(await outcomeOf(ctx.service.initialize())).toBe('ok');

    // El token vence sin red: la revalidación no da acceso y la sesión se conserva
    vi.setSystemTime(T0 + 2 * HOUR);
    networkDown = true;
    expect(await outcomeOf(ctx.service.revalidate())).not.toBe('ok');
    expect(ctx.service.state.status).toBe('unavailable');
    expect(store.disk.has(KEY)).toBe(true);
    const tokenBefore = storedRefreshToken(store.disk);

    // La red vuelve enseguida (dentro de los 60 s de la caché de fallos del SDK) y se pulsa «Reintentar»
    networkDown = false;
    vi.setSystemTime(Date.now() + 5_000);
    const refreshesBefore = refreshCalls(ctx.server.calls);
    expect(await outcomeOf(ctx.service.recover())).toBe('ok');
    expect(ctx.service.state.status).toBe('signedIn');
    expect(refreshCalls(ctx.server.calls)).toBe(refreshesBefore + 1);
    expect(storedRefreshToken(store.disk)).not.toBe(tokenBefore);
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });

  it('las operaciones automáticas respetan la caché de fallos del SDK (no fuerzan renovaciones)', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    let networkDown = false;
    // Sin plazo de operación: el fallo de red llega a tiempo (NETWORK, sin marca pendiente)
    const ctx = setup(
      store,
      (server) => async (input, init) => {
        if (networkDown && isRefresh(input)) {
          vi.setSystemTime(Date.now() + LONG_OUTAGE);
          throw new TypeError('Failed to fetch');
        }
        return server.fetch(input, init);
      },
      0,
    );
    await ctx.service.initialize();
    vi.setSystemTime(T0 + 2 * HOUR);
    networkDown = true;
    expect(await outcomeOf(ctx.service.revalidate())).toBe('NETWORK');
    expect(store.disk.has(RECOVERY)).toBe(false);
    networkDown = false;
    vi.setSystemTime(Date.now() + 5_000);
    const refreshesBefore = refreshCalls(ctx.server.calls);
    // Automática dentro de los 60 s: el SDK devuelve su fallo guardado, sin otra petición
    expect(await outcomeOf(ctx.service.revalidate())).toBe('NETWORK');
    expect(refreshCalls(ctx.server.calls)).toBe(refreshesBefore);
    expect(ctx.service.state.status).not.toBe('signedIn');
    // «Reintentar» sí renueva
    expect(await outcomeOf(ctx.service.recover())).toBe('ok');
    expect(refreshCalls(ctx.server.calls)).toBe(refreshesBefore + 1);
  });

  it(
    'un refresh iniciado en plazo sigue reintentando cuando la red vuelve, pero no concede acceso solo',
    async () => {
      const store = new ControlledStore();
      store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
      let networkDown = false;
      const ctx = setup(store, (server) => async (input, init) => {
        if (networkDown && isRefresh(input)) {
          // El primer intento (en plazo) falla; la red vuelve cuando la operación ya venció
          vi.setSystemTime(Date.now() + OPERATION_MS + 1_000);
          networkDown = false;
          throw new TypeError('Failed to fetch');
        }
        return server.fetch(input, init);
      });
      await ctx.service.initialize();
      const tokenBefore = storedRefreshToken(store.disk);

      vi.setSystemTime(T0 + 2 * HOUR);
      networkDown = true;
      // El reintento del SDK sale tras el plazo y renueva (el primer intento no llegó al servidor)
      expect(await outcomeOf(ctx.service.revalidate())).toBe('TIMEOUT');
      expect(refreshCalls(ctx.server.calls)).toBe(1);
      expect(storedRefreshToken(store.disk)).not.toBe(tokenBefore);
      // Renovación tardía: sin acceso automático, ni en este proceso ni al reabrir
      expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
      expect(store.disk.has(RECOVERY)).toBe(true);
      expect(await reopenOn(store.disk)).toBe('unavailable');

      // «Reintentar»: entra con la sesión ya renovada, sin otra petición
      expect(await outcomeOf(ctx.service.recover())).toBe('ok');
      expect(ctx.service.state.status).toBe('signedIn');
      expect(refreshCalls(ctx.server.calls)).toBe(1);
      expect(await reopenOn(store.disk)).toBe('signedIn');
    },
    45_000,
  );
});

describe('«Reintentar» con una renovación anterior aún en curso', () => {
  it('pulsado justo tras el TIMEOUT, con la red de vuelta: se une a la renovación del SDK y entra', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    const scheduler = delayedScheduler();
    let networkDown = false;
    let firstAttemptFailed!: () => void;
    const failed = new Promise<void>((resolve) => (firstAttemptFailed = resolve));
    const ctx = setup(
      store,
      (server) => async (input, init) => {
        if (networkDown && isRefresh(input)) {
          // Primer intento (en plazo) sin red; la red vuelve mientras el SDK espera para reintentar
          vi.setSystemTime(Date.now() + OPERATION_MS + 1_000);
          networkDown = false;
          firstAttemptFailed();
          throw new TypeError('Failed to fetch');
        }
        return server.fetch(input, init);
      },
      OPERATION_MS,
      scheduler,
    );
    await ctx.service.initialize();
    vi.setSystemTime(T0 + 2 * HOUR);
    networkDown = true;
    const first = outcomeOf(ctx.service.revalidate());
    await failed;
    // Vence el plazo de la operación (su temporizador): TIMEOUT con la marca ya en disco
    scheduler.runAll();
    expect(await first).toBe('TIMEOUT');
    expect(store.disk.has(RECOVERY)).toBe(true);
    // «Reintentar» en el acto: espera a la renovación en curso del SDK (sin otra petición) y entra
    expect(await outcomeOf(ctx.service.recover())).toBe('ok');
    expect(ctx.service.state.status).toBe('signedIn');
    expect(refreshCalls(ctx.server.calls)).toBe(1);
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });
});

describe('persistencia y restauración', () => {
  it('fallo al guardar la marca de recuperación: STORAGE (no TIMEOUT) y sin acceso en este proceso', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    const ctx = setup(store, (server) => async (input, init) => {
      // El refresh responde después del plazo de la operación
      if (isRefresh(input)) vi.setSystemTime(Date.now() + OPERATION_MS + 1_000);
      return server.fetch(input, init);
    });
    await ctx.service.initialize();
    store.failSet = (key) => key === RECOVERY;
    vi.setSystemTime(T0 + 2 * HOUR);
    expect(await outcomeOf(ctx.service.revalidate())).toBe('STORAGE');
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    expect(store.disk.has(RECOVERY)).toBe(false);
    // Un aviso del SDK (TOKEN_REFRESHED) no devuelve el acceso por su cuenta
    await flush();
    expect(ctx.service.state.status).not.toBe('signedIn');
  });

  it('una sesión válida se restaura al reabrir, sin red y sin pedir credenciales', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    const ctx = setup(store, () => async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await outcomeOf(ctx.service.initialize())).toBe('ok');
    expect(ctx.service.state.status).toBe('signedIn');
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });

  it('logout: ninguna instancia posterior restaura la sesión', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('u1')));
    const ctx = setup(store);
    await ctx.service.initialize();
    expect(ctx.service.state.status).toBe('signedIn');
    expect(await outcomeOf(ctx.service.signOut())).toBe('ok');
    expect(ctx.service.state.status).toBe('signedOut');
    expect(store.disk.has(KEY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedOut');
    expect(await reopenOn(store.disk)).toBe('signedOut');
  });
});
