import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NativeSecureSessionStore } from '../../src/adapters/storage/NativeSecureSessionStore';
import * as clientModule from '../../src/adapters/supabase/createSupabaseClient';
import { SupabaseAuthGateway } from '../../src/adapters/supabase/SupabaseAuthGateway';
import { AuthApplicationService, type AuthServiceOptions } from '../../src/application/services/AuthApplicationService';
import type { AuthGateway } from '../../src/domain/ports/out/AuthGateway';
import type { SessionStore } from '../../src/domain/ports/out/SessionStore';
import { followSessionChanges, installAuthGuard } from '../../src/presentation/auth/route-guard';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, delayedScheduler, FakeSecurePlugin } from '../support/test-stores';

/**
 * Seis defectos de la persistencia provisional reproducidos por Codex en C4-03C, con el SDK
 * real de Supabase, respuestas HTTP simuladas y almacenamiento compartido entre instancias.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = clientModule.authStorageKey(CONFIG.projectRef);
const BARRIER_KEY = `${KEY}:provisional`;
const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);
const HOUR = 3_600_000;

const Empty = defineComponent({ render: () => null });
const clients: SupabaseClient[] = [];
type FakeServer = ReturnType<typeof createFakeAuthServer>;

interface Wiring {
  readonly client: SupabaseClient;
  readonly gateway: AuthGateway;
  readonly sessionBarrier: unknown;
}

// Fábrica única de Auth, si existe en esta versión del código (se detecta sin importarla a ciegas)
const authFactories = import.meta.glob<{ createSupabaseAuth?: unknown }>('../../src/adapters/supabase/createSupabaseAuth.ts', {
  eager: true,
});

/**
 * El mismo cableado que usa la app. Si existe la fábrica única de Auth (createSupabaseAuth),
 * se usa; si no, se replica el cableado de bootstrap/auth-container.ts anterior a la corrección.
 */
function wire(store: SessionStore, server: FakeServer): Wiring {
  const factory = Object.values(authFactories)[0]?.createSupabaseAuth as
    | ((config: typeof CONFIG, store: SessionStore, options: { storageKey: string; fetch: typeof fetch }) => Wiring)
    | undefined;
  if (factory) return factory(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  const client = clientModule.createSupabaseClient(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  return { client, gateway: new SupabaseAuthGateway(client.auth), sessionBarrier: { store, key: BARRIER_KEY } };
}

function memoryRouter(service: AuthApplicationService): Router {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/inicio', component: Empty, meta: { access: 'private' } },
      { path: '/pedidos', component: Empty, meta: { access: 'private' } },
      { path: '/login', component: Empty, meta: { access: 'guest' } },
    ],
  });
  installAuthGuard(router, service);
  return router;
}

function setup(store: SessionStore, options: { operationTimeoutMs?: number; schedule?: AuthServiceOptions['schedule'] } = {}) {
  const server = createFakeAuthServer();
  const wiring = wire(store, server);
  clients.push(wiring.client);
  const service = new AuthApplicationService(wiring.gateway, {
    operationTimeoutMs: options.operationTimeoutMs ?? 0,
    ...(options.schedule ? { schedule: options.schedule } : {}),
    sessionBarrier: wiring.sessionBarrier,
  } as AuthServiceOptions);
  const router = memoryRouter(service);
  followSessionChanges(router, service);
  return { server, service, router };
}

async function reopen(store: SessionStore) {
  const ctx = setup(store);
  await ctx.service.initialize().catch(() => undefined);
  return ctx;
}

const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;
const sessionJson = (expiresAt: unknown) => JSON.stringify({ ...fakeSession('a'), expires_at: expiresAt });

// Deja en disco una sesión provisional: el SDK la guarda y el proceso muere antes de confirmarla
async function crashDuringLogin(store: ControlledStore) {
  const a = setup(store);
  await a.service.initialize();
  const release = a.server.hold('password');
  void a.service.signIn('a@prueba.test', 'x').catch(() => undefined);
  await flush();
  store.crashAfterWrite((key) => key === KEY);
  release();
  await flush();
  expect(store.hasCrashed).toBe(true);
  expect(store.disk.has(KEY)).toBe(true);
  expect(store.disk.has(BARRIER_KEY)).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('persistencia provisional y ciclo de vida de Supabase Auth', () => {
  it('1. el plazo vence mientras se retiraba la barrera: nunca se informa TIMEOUT de una sesión restaurable', async () => {
    const store = new ControlledStore();
    const a = setup(store, { operationTimeoutMs: 100 });
    await a.service.initialize();
    // El borrado de la barrera tarda más que el plazo
    const releaseRemoval = store.holdRemove((key) => key === BARRIER_KEY);
    let reported: unknown = 'sin respuesta';
    const login = a.service.signIn('a@prueba.test', 'x').then(
      () => (reported = 'resuelto'),
      (error: unknown) => (reported = error),
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    // La confirmación empezó en plazo: no se informa TIMEOUT mientras su resultado está pendiente
    expect(reported).toBe('sin respuesta');

    releaseRemoval();
    await login;
    await flush();
    // Se informa el resultado real, y coincide con lo que se restaura al reabrir
    expect(reported).toBe('resuelto');
    expect(a.service.state.status).toBe('signedIn');
    const b = await reopen(new ControlledStore(store.disk));
    expect(b.service.state.status).toBe('signedIn');
  });

  it('2. marca cifrada corrupta: no se interpreta como ausente ni antes ni después de reabrir', async () => {
    const plugin = new FakeSecurePlugin();
    const a = setup(new NativeSecureSessionStore(plugin));
    await a.service.initialize();
    const release = a.server.hold('password');
    void a.service.signIn('a@prueba.test', 'x').catch(() => undefined);
    await flush();
    plugin.crashAfterWrite(KEY);
    release();
    await flush();
    expect(plugin.disk.has(KEY)).toBe(true);

    // La marca se daña en disco (la verificación GCM fallará y el nativo la descarta al leerla)
    const second = plugin.reopened();
    second.damage(BARRIER_KEY);
    const b = await reopen(new NativeSecureSessionStore(second));
    expect(b.service.state.status).not.toBe('signedIn');
    await b.router.push('/inicio');
    expect(b.router.currentRoute.value.path).toBe('/login');

    // Una vez descartada la marca dañada, otra apertura tampoco restaura la sesión
    const c = await reopen(new NativeSecureSessionStore(second.reopened()));
    expect(c.service.state.status).not.toBe('signedIn');
    expect(second.disk.has(KEY)).toBe(false);
  });

  it.each([
    ['negativo', -5],
    ['en el pasado', 1],
  ])('3. vencimiento numérico inválido (%s) con refresh repetitivo: renovaciones acotadas', async (_name, expiresAt) => {
    const store = new ControlledStore();
    store.disk.set(KEY, sessionJson(expiresAt));
    const ctx = setup(store);
    ctx.server.setRefreshExpiry(expiresAt);

    await ctx.service.initialize().catch(() => undefined);
    await flush();
    await flush();
    // La renovación del propio SDK al arrancar y la del intento; TOKEN_REFRESHED no inicia otras
    const afterStart = count(ctx.server.calls, 'refresh');
    expect(afterStart).toBeLessThanOrEqual(2);
    await flush();
    await flush();
    expect(count(ctx.server.calls, 'refresh')).toBe(afterStart);
    expect(ctx.service.state.status).not.toBe('signedIn');

    // Un intento explícito permite como mucho una renovación más
    await ctx.service.recover().catch(() => undefined);
    await flush();
    await flush();
    expect(count(ctx.server.calls, 'refresh')).toBe(afterStart + 1);
  });

  it('4. refresh fuera de plazo (temporizador retrasado) no concede acceso sin recover()', async () => {
    const timers = delayedScheduler();
    const ctx = setup(new ControlledStore(), { operationTimeoutMs: 100, schedule: timers.schedule });
    await ctx.service.initialize();
    await ctx.service.signIn('a@prueba.test', 'x');
    await ctx.router.push('/inicio');

    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');
    const revalidation = ctx.service.revalidate().then(() => 'resuelto', (error: unknown) => error);
    await flush();
    // El plazo vence, pero el temporizador todavía no ha corrido
    vi.setSystemTime(T0 + 2 * HOUR + 1_000);
    release();
    await revalidation;
    await flush();
    await flush();

    expect(ctx.service.state.status).not.toBe('signedIn');
    await ctx.router.push('/pedidos');
    expect(ctx.router.currentRoute.value.path).toBe('/login');

    await ctx.service.recover();
    expect(ctx.service.state.status).toBe('signedIn');
    await ctx.router.push('/pedidos');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/pedidos');
  });

  it('5. al reabrir, el SDK no lee ni renueva la sesión provisional antes de comprobar la barrera', async () => {
    const store = new ControlledStore();
    await crashDuringLogin(store);
    // El token provisional ya venció: el SDK intentaría renovarlo al arrancar
    vi.setSystemTime(T0 + 2 * HOUR);

    const reopened = new ControlledStore(store.disk);
    const b = setup(reopened);
    await flush();
    await flush();
    expect(count(b.server.calls, 'refresh')).toBe(0);
    expect(reopened.getItemCalls.filter((key) => key === KEY)).toHaveLength(0);

    await b.service.initialize().catch(() => undefined);
    expect(b.service.state.status).toBe('signedOut');
    expect(count(b.server.calls, 'refresh')).toBe(0);
    expect(store.disk.has(KEY)).toBe(false);
  });

  it('6. login rechazado por vencimiento inválido: la marca no desaparece dejando la sesión restaurable', async () => {
    const store = new ControlledStore();
    const ctx = setup(store);
    await ctx.service.initialize();
    ctx.server.setPasswordExpiry('pronto');
    await expect(ctx.service.signIn('a@prueba.test', 'x')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(ctx.service.state.status).not.toBe('signedIn');
    // O no queda sesión, o sigue protegida por la barrera
    expect(!store.disk.has(KEY) || store.disk.has(BARRIER_KEY)).toBe(true);

    const b = await reopen(new ControlledStore(store.disk));
    expect(b.service.state.status).toBe('signedOut');
    expect(store.disk.has(KEY)).toBe(false);
  });
});

describe('barrera dañada leída a la vez por el arranque del SDK e initialize() (orden de main.ts)', () => {
  // Sesión provisional en disco con su marca, como tras un cierre inesperado durante el login
  async function provisionalOnDisk() {
    const plugin = new FakeSecurePlugin();
    const a = setup(new NativeSecureSessionStore(plugin));
    await a.service.initialize();
    const release = a.server.hold('password');
    void a.service.signIn('a@prueba.test', 'x').catch(() => undefined);
    await flush();
    plugin.crashAfterWrite(KEY);
    release();
    await flush();
    expect(plugin.disk.has(KEY)).toBe(true);
    return plugin;
  }

  it('7. sin poder escribir la marca de reemplazo: no se restaura en ninguna apertura posterior', async () => {
    const plugin = await provisionalOnDisk();
    const second = plugin.reopened();
    second.damage(BARRIER_KEY);
    second.failSet = (key) => key === BARRIER_KEY;
    // Como en la app: el SDK empieza a leer al crearse e initialize() se llama en seguida
    const b = await reopen(new NativeSecureSessionStore(second));
    expect(b.service.state.status).not.toBe('signedIn');

    const c = await reopen(new NativeSecureSessionStore(plugin.reopened()));
    expect(c.service.state.status).not.toBe('signedIn');
    expect(plugin.disk.has(KEY)).toBe(false);
  });

  it('8. sin fallos: la misma apertura que detecta el daño invalida la sesión', async () => {
    const plugin = await provisionalOnDisk();
    const second = plugin.reopened();
    second.damage(BARRIER_KEY);
    const b = await reopen(new NativeSecureSessionStore(second));
    expect(b.service.state.status).toBe('signedOut');
    expect(plugin.disk.has(KEY)).toBe(false);
    expect(plugin.disk.has(BARRIER_KEY)).toBe(false);
  });
});
