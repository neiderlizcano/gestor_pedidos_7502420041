import { afterEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NativeSecureSessionStore } from '../../src/adapters/storage/NativeSecureSessionStore';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey, provisionalSessionKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import type { InspectableSessionStore } from '../../src/domain/ports/out/SessionStore';
import { createFakeAuthServer, flush } from '../support/fake-supabase';
import { ControlledStore, FakeSecurePlugin } from '../support/test-stores';

/**
 * Riesgos residuales de C4-03C, comprobados siempre DESPUÉS de reabrir el almacenamiento:
 * 1. el plazo vence mientras se confirma un login y el proceso muere a mitad;
 * 2. marca dañada con fallo simultáneo al escribir su reemplazo y al borrar la sesión.
 * SDK real de Supabase, respuestas HTTP simuladas y el cableado de la app (createSupabaseAuth).
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const BARRIER = provisionalSessionKey(KEY);
const TIMEOUT_MS = 100;

const clients: SupabaseClient[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(store: InspectableSessionStore, operationTimeoutMs = 0) {
  const server = createFakeAuthServer();
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  clients.push(client);
  return { server, service: new AuthApplicationService(gateway, { operationTimeoutMs, sessionBarrier }) };
}

// Otra instancia de la app (o un reinicio) sobre el mismo almacenamiento
async function reopen(store: InspectableSessionStore) {
  const ctx = setup(store);
  await ctx.service.initialize().catch(() => undefined);
  return ctx;
}

// Lo que quien llamó sabe en este momento (sin esperar más)
async function reportedNow(outcome: Promise<string>): Promise<string> {
  return Promise.race([outcome, sleep(0).then(() => 'sin respuesta')]);
}

afterEach(() => {
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('riesgo 1: plazo vencido durante la confirmación del login', () => {
  it('el proceso muere a mitad de la confirmación: nunca se informa TIMEOUT de una sesión que luego se restaura', async () => {
    const store = new ControlledStore();
    const a = setup(store, TIMEOUT_MS);
    await a.service.initialize();
    // La confirmación tarda más que el plazo, y el proceso muere justo después de retirar la barrera
    const release = store.holdRemove((key) => key === BARRIER);
    store.crashAfterRemove((key) => key === BARRIER);
    const outcome = a.service.signIn('a@prueba.test', 'x').then(
      () => 'signedIn',
      (error: { code?: string }) => error.code ?? 'error',
    );
    await sleep(TIMEOUT_MS * 3);
    const reported = await reportedNow(outcome);
    release();
    await flush();

    const b = await reopen(new ControlledStore(store.disk));
    // Lo informado y lo restaurable coinciden
    expect({ reported, restored: b.service.state.status }).not.toEqual({ reported: 'TIMEOUT', restored: 'signedIn' });
    expect(reported).not.toBe('TIMEOUT');
  });

  it('sin cierre: se informa el resultado real de la confirmación y coincide al reabrir', async () => {
    const store = new ControlledStore();
    const a = setup(store, TIMEOUT_MS);
    await a.service.initialize();
    const release = store.holdRemove((key) => key === BARRIER);
    const outcome = a.service.signIn('a@prueba.test', 'x').then(
      () => 'signedIn',
      (error: { code?: string }) => error.code ?? 'error',
    );
    await sleep(TIMEOUT_MS * 3);
    release();
    const reported = await outcome;
    await flush();

    const b = await reopen(new ControlledStore(store.disk));
    expect(reported).toBe('signedIn');
    expect(a.service.state.status).toBe('signedIn');
    expect(b.service.state.status).toBe('signedIn');
  });

  it('el plazo vence antes de empezar la confirmación: TIMEOUT y nada restaurable', async () => {
    const store = new ControlledStore();
    const a = setup(store, TIMEOUT_MS);
    await a.service.initialize();
    const release = a.server.hold('password');
    const outcome = a.service.signIn('a@prueba.test', 'x').then(
      () => 'signedIn',
      (error: { code?: string }) => error.code ?? 'error',
    );
    expect(await outcome).toBe('TIMEOUT');
    release();
    await flush();
    await flush();
    const b = await reopen(new ControlledStore(store.disk));
    expect(b.service.state.status).toBe('signedOut');
    expect(store.disk.has(KEY)).toBe(false);
  });
});

describe('riesgo 2: marca dañada con fallo al escribir su reemplazo y al borrar la sesión', () => {
  // Login sin confirmar en disco: el SDK guardó la sesión y el proceso murió antes de confirmarla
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

  it('ninguna instancia posterior restaura la sesión que debía quedar bloqueada', async () => {
    const plugin = await provisionalOnDisk();
    const second = plugin.reopened();
    second.damage(BARRIER);
    second.failSet = (key) => key === BARRIER;
    second.failRemove = (key) => key === KEY;
    const b = await reopen(new NativeSecureSessionStore(second));
    expect(b.service.state.status).not.toBe('signedIn');

    // El almacenamiento vuelve a funcionar: la marca dañada ya se descartó y no se pudo reponer
    const c = await reopen(new NativeSecureSessionStore(plugin.reopened()));
    expect(c.service.state.status).not.toBe('signedIn');
    const d = await reopen(new NativeSecureSessionStore(plugin.reopened()));
    expect(d.service.state.status).toBe('signedOut');
    expect(plugin.disk.has(KEY)).toBe(false);
  });

  it('una sesión confirmada sigue restaurándose con normalidad (sin falsos bloqueos)', async () => {
    const plugin = new FakeSecurePlugin();
    const a = setup(new NativeSecureSessionStore(plugin));
    await a.service.initialize();
    await a.service.signIn('a@prueba.test', 'x');
    expect(a.service.state.status).toBe('signedIn');
    const b = await reopen(new NativeSecureSessionStore(plugin.reopened()));
    expect(b.service.state.status).toBe('signedIn');
    expect(count(b.server.calls, 'password')).toBe(0);
  });
});

const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;
