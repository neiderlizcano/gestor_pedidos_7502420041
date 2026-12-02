import { afterEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService, type AuthServiceOptions } from '../../src/application/services/AuthApplicationService';
import type { SessionState } from '../../src/domain/model/AuthSession';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, type Disk } from '../support/test-stores';

/**
 * Riesgos residuales R1, R3 y R5 de C4-03C: persistencia del estado de autorización de la app
 * (marca de recuperación) frente a cierres del proceso, almacenamiento bloqueado y respuestas
 * tardías. SDK real, respuestas HTTP simuladas y el cableado de la app (createSupabaseAuth).
 * Un "cierre" copia el disco en ese instante y abre otra instancia sobre la copia.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const RECOVERY = `${KEY}:recovery`;
const TIMEOUT_MS = 100;

const clients: SupabaseClient[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(store: ControlledStore, options: AuthServiceOptions = {}) {
  const server = createFakeAuthServer();
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  clients.push(client);
  return { server, service: new AuthApplicationService(gateway, { ...options, sessionBarrier }) };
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
const reportedNow = (outcome: Promise<string>) => Promise.race([outcome, sleep(0).then(() => 'sin respuesta')]);
const expiredSession = () => JSON.stringify(fakeSession('u1', -60));
const validSession = () => JSON.stringify(fakeSession('u1'));

afterEach(() => {
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('R1: la marca existe antes de que una renovación pueda empezar', () => {
  it('cuando la app muestra TIMEOUT de una renovación enviada, la marca ya está en disco (cierre en ese instante)', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    // Escritura lenta de la marca: si se escribiera después del TIMEOUT, el cierre la perdería
    const releaseSet = store.holdSet((key) => key === RECOVERY);
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    a.server.hold('refresh');
    const timeoutStates: Disk[] = [];
    a.service.subscribe((state: SessionState) => {
      // Cierre del proceso justo cuando la app muestra TIMEOUT
      if (state.status === 'unavailable' && state.reason === 'TIMEOUT') timeoutStates.push(new Map(store.disk));
    });
    const outcome = outcomeOf(a.service.initialize());
    await sleep(TIMEOUT_MS * 3);
    // Con la marca sin confirmar no se muestra ni se informa TIMEOUT (el SDK pudo renovar al arrancar)
    expect(timeoutStates).toHaveLength(0);
    expect(await reportedNow(outcome)).toBe('sin respuesta');
    expect(a.service.state.status).not.toBe('signedIn');
    releaseSet();
    expect(await outcome).toBe('TIMEOUT');
    expect(timeoutStates.length).toBeGreaterThan(0);
    for (const atTimeout of timeoutStates) {
      expect(atTimeout.has(RECOVERY)).toBe(true);
      expect(await reopenOn(atTimeout)).toBe('unavailable');
    }
  });

  it('el proceso muere con la renovación en curso (antes del plazo): la siguiente apertura exige recuperación', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const a = setup(store, { operationTimeoutMs: 5_000 });
    a.server.hold('refresh');
    void a.service.initialize().catch(() => undefined);
    await sleep(50);
    expect(a.server.calls).toContain('refresh');
    // Cierre con la petición enviada y sin respuesta: el resultado de la renovación es incierto
    expect(store.disk.has(RECOVERY)).toBe(true);
    expect(await reopenOn(store.disk)).toBe('unavailable');
  });

  it('si la marca no se puede escribir, no se envía la renovación: STORAGE y nada incierto en disco', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    store.failSet = (key) => key === RECOVERY;
    const a = setup(store, { operationTimeoutMs: 5_000 });
    expect(await outcomeOf(a.service.initialize())).toBe('STORAGE');
    expect(a.server.calls).not.toContain('refresh');
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    expect(store.disk.has(RECOVERY)).toBe(false);
  });

  it('renovación en plazo: la marca previa se retira y la siguiente apertura restaura sin más', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const a = setup(store, { operationTimeoutMs: 5_000 });
    expect(await outcomeOf(a.service.initialize())).toBe('ok');
    expect(a.server.calls).toContain('refresh');
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });

  it('sesión confirmada lejos de vencer: la revalidación no escribe la marca (no hay renovación posible)', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, validSession());
    const a = setup(store, { operationTimeoutMs: 5_000 });
    // Al arrancar no hay estado confirmado: se escribe y se retira la marca
    expect(await outcomeOf(a.service.initialize())).toBe('ok');
    expect(store.disk.has(RECOVERY)).toBe(false);
    // Volver al primer plano con la sesión vigente: ni escrituras ni red
    store.failSet = (key) => key === RECOVERY;
    expect(await outcomeOf(a.service.revalidate())).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    expect(a.server.calls).not.toContain('refresh');
  });
});

describe('R3: almacenamiento que no responde durante recover()', () => {
  async function pendingRecovery(store: ControlledStore, options: AuthServiceOptions) {
    store.disk.set(KEY, validSession());
    store.disk.set(RECOVERY, 'recovery-v1');
    const a = setup(store, options);
    await a.service.initialize().catch(() => undefined);
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    return a;
  }

  it('la retirada de la marca no responde: respuesta STORAGE acotada, sin éxito ni acceso', async () => {
    const store = new ControlledStore();
    const a = await pendingRecovery(store, { operationTimeoutMs: TIMEOUT_MS, recoveryWriteTimeoutMs: TIMEOUT_MS });
    const release = store.holdRemove((key) => key === RECOVERY);
    const outcome = outcomeOf(a.service.recover());
    await sleep(TIMEOUT_MS * 4);
    expect(await reportedNow(outcome)).toBe('STORAGE');
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    // La retirada termina tarde: no cambia lo ya informado ni concede acceso en este proceso
    release();
    await flush();
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    // Un nuevo «Reintentar» confirma con lo que hay en disco
    expect(await outcomeOf(a.service.recover())).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });
});

describe('R5: una respuesta antigua no sustituye un resultado posterior confirmado', () => {
  it('una operación vencida en la cola no deja STORAGE ni marca después de un recover() que terminó bien', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, validSession());
    store.disk.set(RECOVERY, 'recovery-v1');
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS * 3, recoveryWriteTimeoutMs: TIMEOUT_MS * 30 });
    await a.service.initialize().catch(() => undefined);
    // recover() tarda en retirar la marca (empieza en plazo y termina bien)
    const releaseRemove = store.holdRemove((key) => key === RECOVERY);
    const recovered = outcomeOf(a.service.recover());
    await sleep(TIMEOUT_MS);
    // Una revalidación pedida después espera en la cola y vence allí; su escritura de marca es lenta
    const releaseSet = store.holdSet((key) => key === RECOVERY);
    const late = outcomeOf(a.service.revalidate());
    await sleep(TIMEOUT_MS * 4);
    expect(await reportedNow(late)).not.toBe('ok');
    releaseRemove();
    expect(await recovered).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    // La escritura antigua termina después de la recuperación confirmada
    releaseSet();
    await late;
    await sleep(TIMEOUT_MS * 5);
    // Nada de la operación antigua sustituye el resultado confirmado
    expect(a.service.state.status).toBe('signedIn');
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });
});
