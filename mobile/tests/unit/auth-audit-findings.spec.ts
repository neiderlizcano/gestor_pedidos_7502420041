import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey, provisionalSessionKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService, type AuthServiceOptions } from '../../src/application/services/AuthApplicationService';
import type { SessionState } from '../../src/domain/model/AuthSession';
import type { InspectableSessionStore } from '../../src/domain/ports/out/SessionStore';
import { createFakeAuthServer, flush } from '../support/fake-supabase';
import { ControlledStore } from '../support/test-stores';

/**
 * Hallazgos de la auditoría independiente de C4-03C. SDK real de Supabase, respuestas HTTP
 * simuladas y el cableado de la app (createSupabaseAuth). Cada resultado se contrasta con lo que
 * restaura una instancia nueva sobre el mismo almacenamiento.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const BARRIER = provisionalSessionKey(KEY);
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const HOUR = 3_600_000;
const TIMEOUT_MS = 100;

const clients: SupabaseClient[] = [];

/** Temporizadores bajo control de la prueba: cada plazo se dispara cuando la prueba lo decide. */
function manualScheduler() {
  const tasks: Array<{ task: () => void; delay: number; cancelled: boolean }> = [];
  return {
    schedule(task: () => void, delay: number) {
      const entry = { task, delay, cancelled: false };
      tasks.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    // Plazos de operación pedidos desde el punto indicado (no los de vencimiento del token)
    deadlinesFrom(start: number) {
      return tasks.slice(start).filter((entry) => entry.delay === TIMEOUT_MS && !entry.cancelled);
    },
    get count() {
      return tasks.length;
    },
  };
}

function setup(store: InspectableSessionStore, options: { operationTimeoutMs?: number; schedule?: AuthServiceOptions['schedule'] } = {}) {
  const server = createFakeAuthServer();
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  clients.push(client);
  const service = new AuthApplicationService(gateway, {
    operationTimeoutMs: options.operationTimeoutMs ?? 0,
    ...(options.schedule ? { schedule: options.schedule } : {}),
    sessionBarrier,
  });
  return { server, service, client };
}

async function reopen(store: InspectableSessionStore) {
  const ctx = setup(store);
  await ctx.service.initialize().catch(() => undefined);
  return ctx;
}

const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;
const outcomeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { code?: string }) => error.code ?? 'error',
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('hallazgo 1: fallos después del punto de confirmación del login', () => {
  it('el resultado del login coincide con lo que restaura una instancia nueva', async () => {
    const store = new ControlledStore();
    const a = setup(store);
    await a.service.initialize();
    // En cuanto la sesión queda reescrita sin etiqueta (confirmada), fallan lecturas y limpiezas
    const write = store.setItem.bind(store);
    vi.spyOn(store, 'setItem').mockImplementation(async (key, value) => {
      await write(key, value);
      if (key === KEY && !value.startsWith('provisional-v1:')) {
        store.failGet = (k) => k === KEY;
        store.failRemove = (k) => k === KEY;
        store.failSet = (k) => k === BARRIER;
      }
    });
    const result = await outcomeOf(a.service.signIn('a@prueba.test', 'x'));
    await flush();

    const b = await reopen(new ControlledStore(store.disk));
    const restored = b.service.state.status === 'signedIn';
    expect({ result, restored }).toEqual({ result: 'ok', restored: true });
  });
});

describe('hallazgo 2: logout pedido con una revalidación retenida', () => {
  // Sesión iniciada, revalidación retenida en el refresh y logout pedido detrás de ella
  async function logoutBehindHeldRevalidation() {
    const timers = manualScheduler();
    const store = new ControlledStore();
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS, schedule: timers.schedule });
    await a.service.initialize();
    await a.service.signIn('a@prueba.test', 'x');
    vi.setSystemTime(T0 + 2 * HOUR);
    a.server.hold('refresh');
    const mark = timers.count;
    void a.service.revalidate().catch(() => undefined);
    await flush();
    const logout = outcomeOf(a.service.signOut());
    await flush();
    vi.setSystemTime(Date.now() + TIMEOUT_MS);
    const [revalidation, signOut] = timers.deadlinesFrom(mark);
    return { a, store, logout, revalidation, signOut };
  }

  it('el plazo de la operación anterior no sustituye signingOut', async () => {
    const { a, revalidation } = await logoutBehindHeldRevalidation();
    expect(a.service.state.status).toBe('signingOut');
    revalidation.task();
    expect(a.service.state.status).toBe('signingOut');
  });

  it('aunque el cierre venza en la cola, la cuenta no se restaura al reiniciar', async () => {
    const { a, store, logout, revalidation, signOut } = await logoutBehindHeldRevalidation();
    revalidation.task();
    signOut.task();
    expect(await logout).toBe('TIMEOUT');
    expect(a.service.state.status).not.toBe('signedIn');

    // El proceso termina sin que la revalidación acabe: al reiniciar no se restaura la cuenta
    const b = await reopen(new ControlledStore(store.disk));
    expect(b.service.state.status).toBe('signedOut');
    expect(store.disk.has(KEY)).toBe(false);
  });
});

describe('hallazgo 3: plazo vencido antes de una operación de red', () => {
  it('una revalidación que vence esperando la barrera no inicia el refresh', async () => {
    const timers = manualScheduler();
    const store = new ControlledStore();
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS, schedule: timers.schedule });
    await a.service.initialize();
    await a.service.signIn('a@prueba.test', 'x');
    // Solo se observa la revalidación: el renovador automático del SDK (su propia autoridad,
    // que en Android se pausa en segundo plano) se detiene para no confundir sus peticiones
    await a.client.auth.stopAutoRefresh();
    // Precondición: no queda ninguna operación anterior en la cola (p. ej. la lectura por SIGNED_IN),
    // así que la revalidación empieza en plazo y vence dentro, esperando la barrera
    await flush();

    vi.setSystemTime(T0 + 2 * HOUR);
    const releaseReads = store.holdReads();
    const revalidation = outcomeOf(a.service.revalidate());
    await flush();
    // El plazo vence mientras la revalidación espera la lectura de la barrera
    vi.setSystemTime(Date.now() + 10 * TIMEOUT_MS);
    releaseReads();
    expect(await revalidation).toBe('TIMEOUT');
    await flush();
    expect(count(a.server.calls, 'refresh')).toBe(0);
    expect(a.service.state.status).not.toBe('signedIn');
  });
});

describe('hallazgo 4: refresh válido que llega después del plazo', () => {
  it('una instancia nueva tampoco restaura el acceso sin recover(); recover() sí, sin credenciales', async () => {
    const store = new ControlledStore();
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    await a.service.initialize();
    await a.service.signIn('a@prueba.test', 'x');

    vi.setSystemTime(T0 + 2 * HOUR);
    const release = a.server.hold('refresh');
    expect(await outcomeOf(a.service.revalidate())).toBe('TIMEOUT');
    release();
    await flush();
    await flush();
    expect(a.service.state).toEqual<SessionState>({ status: 'unavailable', reason: 'TIMEOUT' });

    const b = await reopen(new ControlledStore(store.disk));
    expect(b.service.state.status).not.toBe('signedIn');

    await b.service.recover();
    expect(b.service.state.status).toBe('signedIn');
    expect(count(b.server.calls, 'password')).toBe(0);

    // Tras recuperar, una apertura posterior entra con normalidad
    const c = await reopen(new ControlledStore(store.disk));
    expect(c.service.state.status).toBe('signedIn');
  });
});
