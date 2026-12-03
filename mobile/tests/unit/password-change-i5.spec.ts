import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRecoveryClientFactory } from '../../src/adapters/supabase/createRecoveryClient';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { provisionalSessionKey } from '../../src/adapters/supabase/createSupabaseClient';
import { NativeSecureSessionStore } from '../../src/adapters/storage/NativeSecureSessionStore';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import type { InspectableSessionStore } from '../../src/domain/ports/out/SessionStore';
import { createFakeAuthServer, deferred, fakeSession, flush } from '../support/fake-supabase';
import { ControlledStore, FakeSecurePlugin } from '../support/test-stores';

/**
 * I5 (cambio de contraseña confirmado) frente a los puntos de confirmación persistente, la
 * identidad de la sesión guardada y las interrupciones del proceso. Reproducciones de la revisión
 * independiente con el resultado correcto como expectativa. SDK real, respuestas HTTP simuladas;
 * el servidor simulado identifica la cuenta por la parte local del correo ('alpha', 'beta').
 * Interrumpir el proceso = el almacenamiento deja de completar operaciones (ControlledStore.crash*);
 * reabrir = otra instancia sobre una copia del disco.
 */
const CONFIG = { url: 'https://fixture.invalid', publishableKey: 'sb_publishable_fixture', projectRef: 'fixture' };
const KEY = 'i5-main';
const FENCE = provisionalSessionKey(KEY);
const RECOVERY = `${KEY}:recovery`;
const ALPHA_CHANGE = `${KEY}:password-changed:alpha`;
const ALPHA = 'alpha@fixture.invalid';
const BETA = 'beta@fixture.invalid';
const PASSWORD = 'synthetic-password';

const disposals: Array<() => Promise<unknown>> = [];

function wireApp(store: InspectableSessionStore) {
  const server = createFakeAuthServer();
  const { client, gateway, sessionBarrier } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  disposals.push(() => client.auth.dispose());
  const auth = new AuthApplicationService(gateway, { sessionBarrier });
  return { server, client, auth };
}

async function app(store = new ControlledStore()) {
  const { server, client, auth } = wireApp(store);
  await auth.initialize().catch(() => undefined);
  await client.auth.stopAutoRefresh();
  await flush();
  return { server, auth, store };
}

async function reopen(store: ControlledStore) {
  return (await app(new ControlledStore(new Map(store.disk)))).auth.state;
}

const userOf = (state: { status: string; session?: { user: { id: string } } }) =>
  state.status === 'signedIn' ? (state.session?.user.id ?? null) : null;

// Sesión confirmada pendiente de recuperación (tras un TIMEOUT)
function seedRecovery(store: ControlledStore, userId: string) {
  store.disk.set(KEY, JSON.stringify(fakeSession(userId)));
  store.disk.set(RECOVERY, 'recovery-v1');
}

const logoutCalls = (server: ReturnType<typeof createFakeAuthServer>) => server.calls.filter((call) => call === 'logout').length;

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(disposals.splice(0).map((dispose) => dispose().catch(() => undefined)));
});

describe('I5: recover y renovación pendientes', () => {
  it.each(['alpha', 'beta'])('recover con renovación en curso y cambio de contraseña de alpha (sesión de %s)', async (user) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const store = new ControlledStore();
    seedRecovery(store, user);
    const a = await app(store);
    expect(a.auth.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    const release = a.server.hold('refresh');
    const retry = a.auth.recover();
    await vi.waitFor(() => expect(a.server.calls).toContain('refresh'));
    const closing = a.auth.closeSessionsOf('alpha');
    release();
    const result = await retry.catch((error: { code: string }) => ({ status: 'error', code: error.code }));
    await closing;
    if (user === 'alpha') {
      // Sin acceso: con el registro persistente la sesión ya no es visible (signedOut) o, si la
      // respuesta llega antes, publish la rechaza (SESSION_EXPIRED)
      expect([JSON.stringify({ status: 'signedOut' }), JSON.stringify({ status: 'unavailable', reason: 'SESSION_EXPIRED' })])
        .toContain(JSON.stringify(result));
      expect(a.auth.state.status).toBe('signedOut');
      expect((await reopen(store)).status).toBe('signedOut');
    } else {
      expect(userOf(result as never)).toBe('beta');
      expect(userOf(a.auth.state)).toBe('beta');
      expect(userOf(await reopen(store))).toBe('beta');
    }
  });
});

describe('I5: interrupción durante la confirmación persistente', () => {
  it.each([
    ['login: tras retirar la marca aparte', 'login', 'afterFenceRemove'],
    ['login: en cualquier escritura posterior', 'login', 'anyWrite'],
    ['recover: tras retirar la marca de recuperación', 'recover', 'afterRecoveryRemove'],
  ] as const)('%s: la cuenta cuya contraseña cambió no se restaura', async (_label, operation, crashPoint) => {
    const store = new ControlledStore();
    if (operation === 'recover') seedRecovery(store, 'alpha');
    const a = await app(store);
    const target = operation === 'recover' ? RECOVERY : FENCE;
    // La confirmación ya empezó: su borrado está en curso cuando se confirma el cambio
    const removing = new Promise<void>((resolve) => {
      const remove = store.removeItem.bind(store);
      vi.spyOn(store, 'removeItem').mockImplementation(async (key) => {
        if (key === target) resolve();
        return remove(key);
      });
    });
    const release = store.holdRemove((key) => key === target);
    let settled = false;
    void (operation === 'recover' ? a.auth.recover() : a.auth.signIn(ALPHA, PASSWORD))
      .catch(() => undefined)
      .finally(() => (settled = true));
    await removing;
    void a.auth.closeSessionsOf('alpha').catch(() => undefined);
    await flush();
    if (crashPoint === 'afterFenceRemove') store.crashAfterRemove((key) => key === FENCE);
    else if (crashPoint === 'afterRecoveryRemove') store.crashAfterRemove((key) => key === RECOVERY);
    else store.crashAfterWrite(() => true);
    release();
    await vi.waitFor(() => expect(store.hasCrashed || settled).toBe(true));
    await flush();
    expect(userOf(a.auth.state)).toBeNull();
    expect(userOf(await reopen(store))).toBeNull();
  });

  it('tras la interrupción, un login nuevo de alpha (posterior al cambio) funciona y se restaura', async () => {
    const store = new ControlledStore();
    seedRecovery(store, 'alpha');
    const a = await app(store);
    const release = store.holdRemove((key) => key === RECOVERY);
    void a.auth.recover().catch(() => undefined);
    await vi.waitFor(() => expect(a.server.calls.length + store.getItemCalls.length).toBeGreaterThan(0));
    await flush();
    void a.auth.closeSessionsOf('alpha').catch(() => undefined);
    await flush();
    store.crashAfterRemove((key) => key === RECOVERY);
    release();
    await vi.waitFor(() => expect(store.hasCrashed).toBe(true));
    // Nueva instancia (otro proceso): el login con la contraseña nueva es legítimo
    const b = await app(new ControlledStore(new Map(store.disk)));
    expect(userOf(b.auth.state)).toBeNull();
    expect(userOf(await b.auth.signIn(ALPHA, PASSWORD))).toBe('alpha');
    expect(userOf(await reopen(b.store))).toBe('alpha');
  });

  it('si el cambio llega durante la escritura final, el login responde SESSION_EXPIRED', async () => {
    const a = await app();
    const started = deferred<void>();
    const finish = deferred<void>();
    const write = a.store.setItem.bind(a.store);
    vi.spyOn(a.store, 'setItem').mockImplementation(async (key, value) => {
      if (key === KEY && value.startsWith('{')) {
        started.resolve();
        await finish.promise;
      }
      await write(key, value);
    });

    const login = a.auth.signIn(ALPHA, PASSWORD);
    const outcome = expect(login).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await started.promise;
    const closing = a.auth.closeSessionsOf('alpha');
    await vi.waitFor(() => expect(a.store.disk.has(ALPHA_CHANGE)).toBe(true));
    finish.resolve();
    await outcome;
    await closing;
    expect((await reopen(a.store)).status).toBe('signedOut');
  });
});

describe('I5: identificación de la sesión guardada', () => {
  it('fallo transitorio al leer el valor guardado: la sesión de beta no se borra ni se revoca', async () => {
    const a = await app();
    await a.auth.signIn(BETA, PASSWORD);
    await flush();
    expect(userOf(a.auth.state)).toBe('beta');
    // Falla una sola vez la lectura del valor (getItem); la inspección (readItem) funciona
    const get = a.store.getItem.bind(a.store);
    let failures = 0;
    vi.spyOn(a.store, 'getItem').mockImplementation(async (key) => {
      if (key === KEY && failures === 0) {
        failures++;
        throw new AuthError('STORAGE');
      }
      return get(key);
    });
    await a.auth.closeSessionsOf('alpha');
    await flush();
    expect(userOf(a.auth.state)).toBe('beta');
    expect(logoutCalls(a.server)).toBe(0);
    expect(userOf(await reopen(a.store))).toBe('beta');
  });

  it('fallo al inspeccionar el almacenamiento: no se trata como ausencia; alpha no se restaura después', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('alpha')));
    store.failGet = (key) => key === KEY;
    const a = await app(store);
    expect(a.auth.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    await a.auth.closeSessionsOf('alpha');
    // Sin poder identificarla no se borra ni se revoca nada…
    expect(store.disk.has(KEY)).toBe(true);
    expect(logoutCalls(a.server)).toBe(0);
    // …pero la invalidación de la cuenta es persistente: al reabrir no se restaura
    store.failGet = null;
    expect(userOf(await reopen(store))).toBeNull();
  });

  it('con beta en el almacenamiento y la lectura fallando, el registro de alpha no afecta a beta al reabrir', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('beta')));
    store.failGet = (key) => key === KEY;
    const a = await app(store);
    await a.auth.closeSessionsOf('alpha');
    store.failGet = null;
    expect(userOf(await reopen(store))).toBe('beta');
  });

  it('si fallan el registro y la lectura, revalidar conserva el bloqueo en el mismo proceso', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('alpha')));
    store.failGet = (key) => key === KEY;
    store.failSet = (key) => key === ALPHA_CHANGE;
    const a = await app(store);
    await a.auth.closeSessionsOf('alpha');
    expect(store.disk.has(ALPHA_CHANGE)).toBe(false);

    store.failGet = null;
    expect((await a.auth.revalidate()).status).toBe('signedOut');
    expect(store.disk.has(KEY)).toBe(false);
    expect(userOf(await a.auth.signIn(ALPHA, PASSWORD))).toBe('alpha');
  });
});

describe('I5: registro dañado descartado por Android', () => {
  it.each([false, true])('una segunda lectura no restaura la sesión anterior (falla la reposición: %s)', async (fails) => {
    const plugin = new FakeSecurePlugin();
    plugin.disk.set(KEY, JSON.stringify(fakeSession('alpha')));
    plugin.disk.set(ALPHA_CHANGE, 'password-changed-v1');
    plugin.damage(ALPHA_CHANGE);
    if (fails) plugin.failSet = (key) => key === ALPHA_CHANGE;
    const { client, auth } = wireApp(new NativeSecureSessionStore(plugin));

    const { data } = await client.auth.getSession();
    expect(Boolean(data.session)).toBe(false);
    expect(plugin.disk.has(ALPHA_CHANGE)).toBe(!fails);
    expect((await auth.initialize()).status).toBe('signedOut');
    expect(plugin.disk.has(KEY)).toBe(false);
    expect(userOf(await auth.signIn(ALPHA, PASSWORD))).toBe('alpha');
    expect(plugin.disk.has(ALPHA_CHANGE)).toBe(false);
  });
});

describe('I5: identidad anterior y operaciones nuevas', () => {
  it('última identidad confirmada alpha y login pendiente de beta: beta entra y se restaura', async () => {
    const a = await app();
    await a.auth.signIn(ALPHA, PASSWORD);
    await flush();
    a.store.failGet = (key) => key === FENCE;
    await a.auth.revalidate().catch(() => undefined);
    expect(a.auth.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    a.store.failGet = null;
    const release = a.server.hold('password');
    const login = a.auth.signIn(BETA, PASSWORD).then((state) => userOf(state), (error: { code: string }) => error.code);
    await vi.waitFor(() => expect(a.server.calls.filter((call) => call === 'password')).toHaveLength(2));
    const closing = a.auth.closeSessionsOf('alpha');
    expect(a.auth.state.status).not.toBe('signingOut');
    release();
    expect(await login).toBe('beta');
    await closing;
    expect(userOf(a.auth.state)).toBe('beta');
    expect(userOf(await reopen(a.store))).toBe('beta');
  });

  it('sesión visible de alpha: se cierra en el acto (signingOut) y no se restaura', async () => {
    const a = await app();
    await a.auth.signIn(ALPHA, PASSWORD);
    await flush();
    const closing = a.auth.closeSessionsOf('alpha');
    expect(a.auth.state.status).toBe('signingOut');
    await closing;
    expect(a.auth.state.status).toBe('signedOut');
    expect((await reopen(a.store)).status).toBe('signedOut');
  });

  it('un login de alpha posterior al cambio funciona en el mismo proceso y se restaura', async () => {
    const a = await app();
    await a.auth.signIn(ALPHA, PASSWORD);
    await flush();
    await a.auth.closeSessionsOf('alpha');
    expect(userOf(await a.auth.signIn(ALPHA, PASSWORD))).toBe('alpha');
    expect(userOf(await reopen(a.store))).toBe('alpha');
  });
});

describe('revocación de la recuperación: la interfaz devuelve errores', () => {
  it('auth.admin.signOut del SDK instalado devuelve 401, 403 y 404 como error (el adaptador los descarta)', async () => {
    const server = createFakeAuthServer();
    const client = createRecoveryClientFactory(CONFIG, server.fetch)();
    disposals.push(() => client.auth.dispose());
    const { access_token: token } = fakeSession('alpha');
    for (const status of [401, 403, 404]) {
      server.failLogout(status);
      const result = await client.auth.admin.signOut(token, 'local');
      expect(result.error).not.toBeNull();
    }
  });
});
