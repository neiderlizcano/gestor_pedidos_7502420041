import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService, type AuthServiceOptions } from '../../src/application/services/AuthApplicationService';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, type Disk } from '../support/test-stores';

/**
 * Auditoría de C4-03C (persistencia de TIMEOUT, confirmación de recover() y refresh tardío).
 * SDK real de Supabase, respuestas HTTP simuladas y el cableado de la app (createSupabaseAuth).
 * Cada resultado se contrasta con lo que restaura otra instancia sobre el mismo disco: un
 * "cierre" es copiar el disco en ese instante, sin dejar terminar nada más.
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

// Otra instancia de la app sobre una copia del disco (el proceso anterior murió en ese instante)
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

// Lo que quien llamó sabe en este momento (sin esperar más)
const reportedNow = (outcome: Promise<string>) => Promise.race([outcome, sleep(0).then(() => 'sin respuesta')]);

// Sesión confirmada con el token vencido: la app (o el SDK) tiene que renovarla por red
const expiredSession = () => JSON.stringify(fakeSession('u1', -60));
const validSession = () => JSON.stringify(fakeSession('u1'));

afterEach(() => {
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('hallazgo 1: TIMEOUT y persistencia de la marca de recuperación', () => {
  it('nunca se informa TIMEOUT de una sesión que otra instancia restauraría sin recuperación', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    // La escritura de la marca tarda: el proceso muere antes de que llegue al disco
    store.holdSet((key) => key === RECOVERY);
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    a.server.hold('refresh');
    const outcome = outcomeOf(a.service.initialize());
    await sleep(TIMEOUT_MS * 3);
    const reported = await reportedNow(outcome);
    const restored = await reopenOn(store.disk);
    expect({ reported, restored }).not.toEqual({ reported: 'TIMEOUT', restored: 'signedIn' });
  });

  it('al recibir TIMEOUT la marca ya está en disco, y otra instancia exige recuperación', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    a.server.hold('refresh');
    let atReport: Disk | null = null;
    const reported = await a.service.initialize().then(
      () => 'ok',
      (error: { code?: string }) => {
        atReport = new Map(store.disk);
        return error.code;
      },
    );
    expect(reported).toBe('TIMEOUT');
    expect(atReport!.has(RECOVERY)).toBe(true);
    expect(await reopenOn(atReport!)).toBe('unavailable');
  });

  it('si la marca no llega a escribirse a tiempo, no se informa TIMEOUT sino STORAGE, sin espera indefinida', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const release = store.holdSet((key) => key === RECOVERY);
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS, recoveryWriteTimeoutMs: TIMEOUT_MS });
    a.server.hold('refresh');
    const outcome = outcomeOf(a.service.initialize());
    await sleep(TIMEOUT_MS * 4);
    expect(await reportedNow(outcome)).toBe('STORAGE');
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    // La escritura termina más tarde: la marca queda y nada concede acceso
    release();
    await flush();
    expect(store.disk.has(RECOVERY)).toBe(true);
    expect(await reopenOn(store.disk)).toBe('unavailable');
  });
});

describe('hallazgo 2: confirmación de recover()', () => {
  // Sesión confirmada pendiente de recuperación tras un TIMEOUT anterior
  async function pendingRecovery(store: ControlledStore) {
    store.disk.set(KEY, validSession());
    store.disk.set(RECOVERY, 'recovery-v1');
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    await a.service.initialize().catch(() => undefined);
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    return a;
  }

  it('recover() no informa éxito si la marca no se pudo retirar', async () => {
    const store = new ControlledStore();
    const a = await pendingRecovery(store);
    store.failRemove = (key) => key === RECOVERY;
    const reported = await outcomeOf(a.service.recover());
    const restored = await reopenOn(store.disk);
    expect({ reported, state: a.service.state.status, restored }).toEqual({
      reported: 'STORAGE',
      state: 'unavailable',
      restored: 'unavailable',
    });
    expect(store.disk.has(RECOVERY)).toBe(true);
  });

  it('recover() no informa TIMEOUT mientras la retirada sigue pendiente y luego se completa', async () => {
    const store = new ControlledStore();
    const a = await pendingRecovery(store);
    const release = store.holdRemove((key) => key === RECOVERY);
    // El proceso muere justo después de retirar la marca
    store.crashAfterRemove((key) => key === RECOVERY);
    const outcome = outcomeOf(a.service.recover());
    await sleep(TIMEOUT_MS * 3);
    const reported = await reportedNow(outcome);
    release();
    await flush();
    const restored = await reopenOn(store.disk);
    expect({ reported, restored }).not.toEqual({ reported: 'TIMEOUT', restored: 'signedIn' });
    expect(reported).not.toBe('TIMEOUT');
  });

  it('sin cierre: la retirada lenta termina, recover() informa el resultado real y coincide al reabrir', async () => {
    const store = new ControlledStore();
    const a = await pendingRecovery(store);
    const release = store.holdRemove((key) => key === RECOVERY);
    const outcome = outcomeOf(a.service.recover());
    await sleep(TIMEOUT_MS * 3);
    release();
    expect(await outcome).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });

  it('si la retirada aún no empezó al vencer el plazo (almacenamiento ocupado), TIMEOUT acotado y la marca se conserva', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, validSession());
    store.disk.set(RECOVERY, 'recovery-v1');
    const server = createFakeAuthServer();
    const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
    clients.push(client);
    // La sección exclusiva del almacenamiento está ocupada (por ejemplo, una lectura del SDK retenida)
    let releaseLock!: () => void;
    const lockBusy = new Promise<void>((resolve) => (releaseLock = resolve));
    const busyBarrier = new Proxy(sessionBarrier, {
      get(target, prop) {
        if (prop === 'clearRecovery') {
          return async (begin?: () => boolean) => {
            await lockBusy;
            return target.clearRecovery(begin);
          };
        }
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: TIMEOUT_MS, sessionBarrier: busyBarrier });
    await service.initialize().catch(() => undefined);
    const outcome = outcomeOf(service.recover());
    await sleep(TIMEOUT_MS * 3);
    expect(await reportedNow(outcome)).toBe('TIMEOUT');
    releaseLock();
    await flush();
    expect(store.disk.has(RECOVERY)).toBe(true);
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(await reopenOn(store.disk)).toBe('unavailable');
  });

  it('recover() normal retira la marca, entra y la siguiente apertura restaura con normalidad', async () => {
    const store = new ControlledStore();
    const a = await pendingRecovery(store);
    expect(await outcomeOf(a.service.recover())).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });
});

describe('hallazgo 3: refresh que empezaría después del plazo de la app', () => {
  it('una lectura interna del SDK retenida no hace que el refresh de la operación empiece fuera de plazo', async () => {
    // Reloj (Date) simulado: el token vence para la app y para el SDK a la vez; los temporizadores son reales
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const t0 = Date.now();
      const store = new ControlledStore();
      store.disk.set(KEY, validSession());
      const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
      expect(await outcomeOf(a.service.initialize())).toBe('ok');
      // Termina el primer ciclo del renovador automático del SDK (el siguiente es a los 30 s)
      await sleep(50);
      // Pasan dos horas: el token guardado vence
      vi.setSystemTime(t0 + 2 * 3_600_000);
      // La operación de la app pasa la barrera; la lectura interna del SDK queda retenida más allá del plazo
      const outcome = outcomeOf(a.service.revalidate());
      const releaseReads = store.holdGetItem();
      expect(await outcome).toBe('TIMEOUT');
      releaseReads();
      await sleep(TIMEOUT_MS * 3);
      // El refresh no se envió: el SDK lo recibió como error de red reintentable y conserva la sesión
      expect(a.server.calls).not.toContain('refresh');
      expect(store.disk.has(KEY)).toBe(true);
      expect(store.disk.has(RECOVERY)).toBe(true);
      expect(a.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
      expect(await reopenOn(store.disk)).toBe('unavailable');
    } finally {
      vi.useRealTimers();
    }
  });

  it('una renovación interna del SDK sin operación de la app no tiene ese plazo, pero no concede acceso', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    // El arranque del SDK lee la sesión antes que la app y esa lectura queda retenida
    const releaseReads = store.holdGetItem();
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    expect(await outcomeOf(a.service.initialize())).toBe('TIMEOUT');
    releaseReads();
    await sleep(TIMEOUT_MS * 3);
    // El SDK renovó por su cuenta (fuera de una operación de la app): el acceso sigue retirado
    expect(a.server.calls).toContain('refresh');
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(await reopenOn(store.disk)).toBe('unavailable');
  });

  it('dentro de plazo el refresh del arranque funciona como siempre', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const a = setup(store, { operationTimeoutMs: 5_000 });
    expect(await outcomeOf(a.service.initialize())).toBe('ok');
    expect(a.server.calls).toContain('refresh');
    expect(a.service.state.status).toBe('signedIn');
    expect(store.disk.has(RECOVERY)).toBe(false);
  });

  it('una renovación del SDK que termina tarde no concede acceso hasta recover()', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, expiredSession());
    const a = setup(store, { operationTimeoutMs: TIMEOUT_MS });
    // Refresh que el SDK empezó en plazo y responde después
    const release = a.server.hold('refresh');
    expect(await outcomeOf(a.service.initialize())).toBe('TIMEOUT');
    release();
    await sleep(TIMEOUT_MS * 2);
    expect(a.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(await reopenOn(store.disk)).toBe('unavailable');
    expect(await outcomeOf(a.service.recover())).toBe('ok');
    expect(a.service.state.status).toBe('signedIn');
    expect(await reopenOn(store.disk)).toBe('signedIn');
  });
});
