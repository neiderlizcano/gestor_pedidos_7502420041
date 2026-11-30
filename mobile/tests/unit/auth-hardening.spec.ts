import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey, provisionalSessionKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService, type AuthServiceOptions } from '../../src/application/services/AuthApplicationService';
import { followSessionChanges, installAuthGuard } from '../../src/presentation/auth/route-guard';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, delayedScheduler, type Disk } from '../support/test-stores';

/**
 * Reproducciones de los hallazgos de Codex en C4-03C, con el SDK real de Supabase,
 * un servidor de Auth simulado y un almacenamiento persistente compartido entre instancias.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
// Barrera persistente de sesión provisional, junto a la sesión y con el mismo almacenamiento
const BARRIER_KEY = provisionalSessionKey(KEY);
const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);
const HOUR = 3_600_000;

const Empty = defineComponent({ render: () => null });
const clients: SupabaseClient[] = [];

interface SetupOptions {
  store?: ControlledStore;
  operationTimeoutMs?: number;
  schedule?: AuthServiceOptions['schedule'];
}

function memoryRouter(service: AuthApplicationService): Router {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/inicio', component: Empty, meta: { access: 'private' } },
      { path: '/pedidos', component: Empty, meta: { access: 'private' } },
      { path: '/login', component: Empty, meta: { access: 'guest' } },
      { path: '/diagnostico', component: Empty, meta: { access: 'public' } },
    ],
  });
  installAuthGuard(router, service);
  return router;
}

// Una "instancia" de la app: cliente del SDK, servicio y router sobre un almacenamiento
function setup({ store = new ControlledStore(), operationTimeoutMs = 0, schedule }: SetupOptions = {}) {
  const server = createFakeAuthServer();
  // El mismo cableado que la app: el SDK solo ve el almacenamiento protegido por la barrera
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  clients.push(client);
  const options: AuthServiceOptions = { operationTimeoutMs, ...(schedule ? { schedule } : {}), sessionBarrier };
  const service = new AuthApplicationService(gateway, options);
  const router = memoryRouter(service);
  followSessionChanges(router, service);
  return { server, store, client, service, router };
}

// Reabrir la app (o reiniciar el proceso) sobre el mismo disco
async function reopen(disk: Disk, configure?: (store: ControlledStore) => void) {
  const store = new ControlledStore(disk);
  configure?.(store);
  const ctx = setup({ store });
  await ctx.service.initialize().catch(() => undefined);
  return ctx;
}

const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  // Los clientes de un proceso "muerto" no se esperan: sus operaciones no terminan
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('hallazgo 1: plazo absoluto de las operaciones', () => {
  it('con el temporizador retrasado, un login vencido en la cola no envía credenciales', async () => {
    const timers = delayedScheduler();
    const ctx = setup({ operationTimeoutMs: 100, schedule: timers.schedule });
    await ctx.service.initialize();
    const release = ctx.server.hold('signup');
    const signUp = ctx.service.signUp('nuevo@prueba.test', 'clave-segura-1').catch(() => undefined);
    await flush();
    const login = ctx.service.signIn('a@prueba.test', 'clave-a').then(
      () => 'resuelto',
      (error: unknown) => error,
    );

    // Pasa el plazo, pero el temporizador del plazo todavía no se ha ejecutado
    vi.setSystemTime(T0 + 1_000);
    release();
    await signUp;
    await flush();

    expect(count(ctx.server.calls, 'password')).toBe(0);
    expect(await login).toMatchObject({ code: 'TIMEOUT' });
    expect(ctx.service.state.status).not.toBe('signedIn');
  });

  it('si el plazo vence durante las comprobaciones previas, no se llama al SDK', async () => {
    const timers = delayedScheduler();
    const store = new ControlledStore();
    // Las lecturas iniciales quedan retenidas: el login empieza pero no llega al SDK
    const releaseReads = store.holdReads();
    const ctx = setup({ store, operationTimeoutMs: 100, schedule: timers.schedule });
    const login = ctx.service.signIn('a@prueba.test', 'clave-a').then(
      () => 'resuelto',
      (error: unknown) => error,
    );
    await flush();
    vi.setSystemTime(T0 + 1_000);
    releaseReads();
    await flush();

    expect(count(ctx.server.calls, 'password')).toBe(0);
    expect(await login).toMatchObject({ code: 'TIMEOUT' });
    expect(store.disk.has(KEY)).toBe(false);
  });
});

describe('hallazgo 2: sesiones provisionales persistentes', () => {
  it('el proceso muere después de que el SDK guarda la sesión: al reabrir no se restaura', async () => {
    const a = setup();
    await a.service.initialize();
    const release = a.server.hold('password');
    void a.service.signIn('a@prueba.test', 'x').catch(() => undefined);
    await flush();
    // Al escribir la sesión, el proceso termina antes de confirmar el login
    a.store.crashAfterWrite((key) => key === KEY);
    release();
    await flush();
    expect(a.store.hasCrashed).toBe(true);
    expect(a.store.disk.has(KEY)).toBe(true);

    const b = await reopen(a.store.disk);
    expect(b.service.state.status).toBe('signedOut');
    expect(b.store.disk.has(KEY)).toBe(false);
    expect(b.store.disk.has(BARRIER_KEY)).toBe(false);
    await b.router.push('/inicio');
    expect(b.router.currentRoute.value.path).toBe('/login');
  });

  it('login vencido y proceso muerto antes de descartar la sesión tardía: al reabrir no se restaura', async () => {
    const a = setup({ operationTimeoutMs: 100 });
    await a.service.initialize();
    const release = a.server.hold('password');
    await expect(a.service.signIn('a@prueba.test', 'x')).rejects.toMatchObject({ code: 'TIMEOUT' });
    a.store.crashAfterWrite((key) => key === KEY);
    release();
    await flush();
    expect(a.store.disk.has(KEY)).toBe(true);

    const b = await reopen(a.store.disk);
    expect(b.service.state.status).toBe('signedOut');
    expect(b.store.disk.has(KEY)).toBe(false);
  });

  it('si la barrera no se puede escribir, el login no envía credenciales', async () => {
    const ctx = setup();
    await ctx.service.initialize();
    ctx.store.failSet = (key) => key === BARRIER_KEY;
    await expect(ctx.service.signIn('a@prueba.test', 'x')).rejects.toMatchObject({ code: 'STORAGE' });
    expect(count(ctx.server.calls, 'password')).toBe(0);
    expect(ctx.service.state.status).not.toBe('signedIn');
  });

  it('si la barrera no se puede retirar tras el login, la sesión no se confirma ni se restaura', async () => {
    const ctx = setup();
    await ctx.service.initialize();
    ctx.store.failRemove = (key) => key === BARRIER_KEY;
    await expect(ctx.service.signIn('a@prueba.test', 'x')).rejects.toMatchObject({ code: 'STORAGE' });
    expect(ctx.service.state.status).not.toBe('signedIn');
    // Reapertura real: la instancia anterior ya no sigue trabajando sobre el mismo almacenamiento
    await flush();

    const b = await reopen(ctx.store.disk);
    expect(b.service.state.status).toBe('signedOut');
    expect(b.store.disk.has(KEY)).toBe(false);
    expect(b.store.disk.has(BARRIER_KEY)).toBe(false);
  });

  it('al reabrir con la barrera puesta y el borrado fallando, queda bloqueada hasta reintentar', async () => {
    const a = setup();
    await a.service.initialize();
    const release = a.server.hold('password');
    void a.service.signIn('a@prueba.test', 'x').catch(() => undefined);
    await flush();
    a.store.crashAfterWrite((key) => key === KEY);
    release();
    await flush();

    const b = await reopen(a.store.disk, (store) => {
      store.failRemove = (key) => key === KEY;
    });
    expect(b.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    await b.router.push('/inicio');
    expect(b.router.currentRoute.value.path).toBe('/login');

    // El almacenamiento se recupera: el reintento explícito completa la invalidación
    b.store.failRemove = null;
    await b.service.recover();
    expect(b.service.state.status).toBe('signedOut');
    expect(b.store.disk.has(KEY)).toBe(false);
    expect(b.store.disk.has(BARRIER_KEY)).toBe(false);
  });
});

describe('hallazgo 3: refresh tardío tras TIMEOUT', () => {
  it('TOKEN_REFRESHED tardío no restablece el acceso; solo la recuperación manual', async () => {
    const ctx = setup({ operationTimeoutMs: 100 });
    await ctx.service.initialize();
    await ctx.service.signIn('a@prueba.test', 'x');
    await ctx.router.push('/inicio');

    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');
    await expect(ctx.service.revalidate()).rejects.toMatchObject({ code: 'TIMEOUT' });
    release();
    await flush();
    await flush();

    // El SDK guardó la renovación (se conserva), pero el acceso sigue bloqueado
    expect(JSON.parse(ctx.store.disk.get(KEY) ?? '{}').user?.id).toBe('a');
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    await ctx.router.push('/pedidos');
    expect(ctx.router.currentRoute.value.path).toBe('/login');

    // Una revalidación automática (volver al primer plano) tampoco lo restablece
    await ctx.service.revalidate().catch(() => undefined);
    expect(ctx.service.state.status).not.toBe('signedIn');

    // Recuperación explícita de la persona usuaria
    await ctx.service.recover();
    expect(ctx.service.state.status).toBe('signedIn');
    await ctx.router.push('/pedidos');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/pedidos');
    expect(count(ctx.server.calls, 'refresh')).toBe(1);
  });
});

describe('hallazgo 4: sin ciclos de renovación forzada', () => {
  const storedWithoutExpiry = () => JSON.stringify(fakeSession('a')).replace(/"expires_at":\d+/, '"expires_at":null');

  it('respuestas consecutivas sin vencimiento: una renovación forzada por intento', async () => {
    const ctx = setup();
    ctx.server.setRefreshExpiry('unverifiable');
    await ctx.store.setItem(KEY, storedWithoutExpiry());

    await ctx.service.initialize().catch(() => undefined);
    await flush();
    await flush();
    // TOKEN_REFRESHED no vuelve a iniciar la misma renovación
    expect(count(ctx.server.calls, 'refresh')).toBe(1);
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'SESSION_EXPIRED' });

    // Cada intento explícito de recuperación permite como mucho otra
    await ctx.service.recover().catch(() => undefined);
    await flush();
    await flush();
    expect(count(ctx.server.calls, 'refresh')).toBe(2);
    expect(ctx.service.state.status).not.toBe('signedIn');
  });
});
