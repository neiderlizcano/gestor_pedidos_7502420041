import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { createRecoveryClientFactory, type RecoveryClient } from '../../src/adapters/supabase/createRecoveryClient';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { SupabasePasswordRecoveryGateway } from '../../src/adapters/supabase/SupabasePasswordRecoveryGateway';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { closeRecoveredSession } from '../../src/application/services/close-recovered-session';
import { PasswordRecoveryService } from '../../src/application/services/PasswordRecoveryService';
import { useRecoveryForm } from '../../src/presentation/auth/recovery-form';
import { createFakeAuthServer, deferred, flush, subjectOf } from '../support/fake-supabase';
import { ControlledStore } from '../support/test-stores';

/**
 * Hallazgos residuales H1 y H2 de la revisión final de C4-03D (reproducciones de la revisión
 * independiente con el resultado correcto como expectativa) y los controles pedidos. SDK real con
 * respuestas HTTP simuladas; el servidor simulado identifica la cuenta por la parte local del
 * correo ('alpha', 'beta'). Cada escenario comprueba también lo que restaura una instancia nueva.
 */
const CONFIG = { url: 'https://fixture.invalid', publishableKey: 'sb_publishable_fixture', projectRef: 'fixture' };
const KEY = 'residual-main';
const ALPHA = 'alpha@fixture.invalid';
const BETA = 'beta@fixture.invalid';
const CODE = '123456';
const NEW_PASSWORD = 'synthetic-new-password';
const OLD_PASSWORD = 'synthetic-old-password';

const disposals: Array<() => Promise<unknown>> = [];

type FetchWrapper = (inner: typeof fetch) => typeof fetch;

async function app(store = new ControlledStore(), wrap?: FetchWrapper) {
  const server = createFakeAuthServer();
  const fetch = wrap?.(server.fetch) ?? server.fetch;
  const { client, gateway, sessionBarrier, passwordRecovery } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch });
  disposals.push(() => client.auth.dispose());
  const auth = new AuthApplicationService(gateway, { sessionBarrier });
  const recovery = new PasswordRecoveryService(passwordRecovery, { closeLocalSession: closeRecoveredSession(auth) });
  await auth.initialize();
  await client.auth.stopAutoRefresh();
  await flush();
  return { server, auth, recovery, store };
}

// Otra instancia de la app sobre una copia del disco: lo que se restauraría al reabrir
async function reopen(store: ControlledStore) {
  const again = await app(new ControlledStore(new Map(store.disk)));
  return again.auth.state;
}

function isolated(server = createFakeAuthServer()) {
  const clients: RecoveryClient[] = [];
  const factory = createRecoveryClientFactory(CONFIG, server.fetch);
  const gateway = new SupabasePasswordRecoveryGateway(() => {
    const client = factory();
    clients.push(client);
    disposals.push(() => client.auth.dispose());
    return client;
  });
  return { server, gateway, clients };
}

// Login cuya respuesta el proveedor ya aceptó, pero que aún no llega a la app
function heldAcceptedLogin(email: string) {
  const accepted = deferred<void>();
  const deliver = deferred<void>();
  const wrap: FetchWrapper = (next) => async (input, init) => {
    const response = await next(input, init);
    if (String(input).includes('grant_type=password') && String(init?.body ?? '').includes(email.split('@')[0])) {
      accepted.resolve();
      await deliver.promise;
    }
    return response;
  };
  return { wrap, accepted: accepted.promise, deliver: () => deliver.resolve() };
}

// Cambio de contraseña de alpha retenido en el servidor y recuperación abandonada (cancelar)
async function pendingAlphaUpdate(ctx: Awaited<ReturnType<typeof app>>) {
  expect(await ctx.recovery.requestCode(ALPHA)).toBe(true);
  expect(await ctx.recovery.verifyCode(CODE)).toBe(true);
  const release = ctx.server.hold('user');
  const update = ctx.recovery.updatePassword(NEW_PASSWORD);
  await vi.waitFor(() => expect(ctx.server.calls).toContain('user'));
  ctx.recovery.cancel();
  return { release, update };
}

const userOf = (state: { status: string; session?: { user: { id: string } } }) =>
  state.status === 'signedIn' ? state.session?.user.id : null;

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(disposals.splice(0).map((dispose) => dispose().catch(() => undefined)));
});

describe('H1: operaciones pendientes y estados transitorios frente al cambio de contraseña', () => {
  it('1. login pendiente de la misma cuenta (aceptado por el servidor): no concede acceso ni se restaura', async () => {
    const held = heldAcceptedLogin(ALPHA);
    const a = await app(new ControlledStore(), held.wrap);
    const { release, update } = await pendingAlphaUpdate(a);
    const login = a.auth.signIn(ALPHA, OLD_PASSWORD);
    const outcome = login.then(() => 'signedIn', (error: { code?: string }) => error.code);
    await held.accepted;
    release();
    expect(await update).toBe(true);
    held.deliver();
    expect(await outcome).toBe('SESSION_EXPIRED');
    await flush();
    expect(a.auth.state.status).toBe('signedOut');
    expect(a.store.disk.has(KEY)).toBe(false);
    expect((await reopen(a.store)).status).toBe('signedOut');
  });

  it('2. renovación pendiente de la misma cuenta: no vuelve a conceder acceso ni se restaura', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const a = await app();
    const { release, update } = await pendingAlphaUpdate(a);
    await a.auth.signIn(ALPHA, OLD_PASSWORD);
    await flush();
    vi.setSystemTime(Date.now() + 7_200_000);
    const releaseRefresh = a.server.hold('refresh');
    const revalidating = a.auth.revalidate();
    await vi.waitFor(() => expect(a.server.calls).toContain('refresh'));
    expect(a.auth.state.status).toBe('refreshing');
    release();
    expect(await update).toBe(true);
    // Mientras la renovación sigue pendiente, lo guardado ya no se restaura
    expect(userOf(await reopen(a.store))).toBeNull();
    const seen: string[] = [];
    const stop = a.auth.subscribe((state) => seen.push(state.status));
    releaseRefresh();
    await revalidating.catch(() => undefined);
    await vi.waitFor(() => expect(a.auth.state.status).toBe('signedOut'));
    stop();
    expect(seen).not.toContain('signedIn');
    // El cierre en cola borra la sesión (hasta entonces, el registro de I5 impide restaurarla)
    await vi.waitFor(() => expect(a.store.disk.has(KEY)).toBe(false));
    expect((await reopen(a.store)).status).toBe('signedOut');
  });

  it('3. login pendiente de otra cuenta: termina con su sesión y se restaura', async () => {
    const held = heldAcceptedLogin(BETA);
    const a = await app(new ControlledStore(), held.wrap);
    const { release, update } = await pendingAlphaUpdate(a);
    const login = a.auth.signIn(BETA, OLD_PASSWORD);
    await held.accepted;
    release();
    expect(await update).toBe(true);
    held.deliver();
    expect(userOf(await login)).toBe('beta');
    await flush();
    expect(userOf(a.auth.state)).toBe('beta');
    expect(userOf(await reopen(a.store))).toBe('beta');
  });

  it('control: renovación pendiente de otra cuenta: termina con su sesión y se restaura', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const a = await app();
    const { release, update } = await pendingAlphaUpdate(a);
    await a.auth.signIn(BETA, OLD_PASSWORD);
    await flush();
    vi.setSystemTime(Date.now() + 7_200_000);
    const releaseRefresh = a.server.hold('refresh');
    const revalidating = a.auth.revalidate();
    await vi.waitFor(() => expect(a.server.calls).toContain('refresh'));
    expect(a.auth.state.status).toBe('refreshing');
    release();
    expect(await update).toBe(true);
    releaseRefresh();
    expect(userOf(await revalidating)).toBe('beta');
    await flush();
    expect(userOf(a.auth.state)).toBe('beta');
    expect(userOf(await reopen(a.store))).toBe('beta');
    // Ningún cierre de la sesión de la app (solo la revocación de la recuperación al cancelar)
    expect(a.server.calls.filter((call) => call === 'logout')).toHaveLength(1);
  });

  it('4. sesión abierta de otra cuenta: no se toca y se restaura', async () => {
    const a = await app();
    const { release, update } = await pendingAlphaUpdate(a);
    await a.auth.signIn(BETA, OLD_PASSWORD);
    release();
    expect(await update).toBe(true);
    await flush();
    expect(userOf(a.auth.state)).toBe('beta');
    expect(userOf(await reopen(a.store))).toBe('beta');
  });

  it('control: sesión abierta y confirmada de la misma cuenta: se cierra y no se restaura', async () => {
    const a = await app();
    const { release, update } = await pendingAlphaUpdate(a);
    await a.auth.signIn(ALPHA, OLD_PASSWORD);
    release();
    expect(await update).toBe(true);
    await vi.waitFor(() => expect(a.auth.state.status).toBe('signedOut'));
    expect((await reopen(a.store)).status).toBe('signedOut');
  });

  it('5. un login legítimo posterior al cambio funciona y se restaura', async () => {
    const a = await app();
    const { release, update } = await pendingAlphaUpdate(a);
    release();
    expect(await update).toBe(true);
    await flush();
    expect(userOf(await a.auth.signIn(ALPHA, NEW_PASSWORD))).toBe('alpha');
    await flush();
    expect(userOf(a.auth.state)).toBe('alpha');
    expect(userOf(await reopen(a.store))).toBe('alpha');
  });

  it('5b. tras invalidar el login pendiente de la misma cuenta, un login nuevo funciona', async () => {
    const held = heldAcceptedLogin(ALPHA);
    const a = await app(new ControlledStore(), held.wrap);
    const { release, update } = await pendingAlphaUpdate(a);
    const login = a.auth.signIn(ALPHA, OLD_PASSWORD).catch(() => null);
    await held.accepted;
    release();
    expect(await update).toBe(true);
    held.deliver();
    await login;
    await flush();
    // El envoltorio solo retiene el primer login (su espera ya se resolvió)
    expect(userOf(await a.auth.signIn(ALPHA, NEW_PASSWORD))).toBe('alpha');
    expect(userOf(await reopen(a.store))).toBe('alpha');
  });
});

describe('H2: el descarte sella el almacenamiento en el acto', () => {
  it.each([
    ['logout correcto', null],
    ['logout 503', 503],
  ] as const)('7/8/9. cancelar con PUT pendiente (%s): nada se guarda durante ni después del descarte', async (_label, failure) => {
    const { server, gateway, clients } = isolated();
    server.failLogout(failure);
    const ticket = await gateway.verifyCode(ALPHA, CODE);
    const client = clients.at(-1)!;
    expect(client.storage.size).toBeGreaterThan(0);
    const disposed = vi.spyOn(client.auth, 'dispose');
    const releaseUpdate = server.hold('user');
    const releaseLogout = server.hold('logout');
    const update = gateway.updatePassword(ticket, NEW_PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    const discarding = gateway.discard(ticket);
    // Sellado en el acto: antes de que responda (o se envíe) la revocación remota
    expect(client.storage.size).toBe(0);
    await client.storage.setItem('probe-early', 'x');
    expect(await client.storage.getItem('probe-early')).toBeNull();
    await vi.waitFor(() => expect(server.calls).toContain('logout'));
    // La respuesta tardía del PUT llega con /logout aún pendiente: no se guarda
    releaseUpdate();
    await update.catch(() => undefined);
    await flush();
    expect(client.storage.size).toBe(0);
    expect(disposed).not.toHaveBeenCalled();
    releaseLogout();
    await discarding;
    // La revocación usó el token de la recuperación (alpha) aunque el almacenamiento ya estaba sellado
    const logout = server.recorded.filter((entry) => entry.route === 'logout');
    expect(logout.map((entry) => subjectOf(entry.authorization))).toEqual(['alpha']);
    await vi.waitFor(() => expect(disposed).toHaveBeenCalledOnce());
    expect(client.storage.size).toBe(0);
    await client.storage.setItem('probe-late', 'x');
    expect(await client.storage.getItem('probe-late')).toBeNull();
  });

  it('una recuperación vencida se descarta sin enviar nada y queda sellada', async () => {
    const { server, gateway, clients } = isolated();
    server.setVerifyMode('ok', 1);
    // Con 1 s de vigencia la verificación es válida; se descarta ya vencida
    const ticket = await gateway.verifyCode(ALPHA, CODE);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10_000);
    await gateway.discard(ticket);
    expect(server.calls.filter((call) => call === 'logout' || call === 'refresh')).toEqual([]);
    expect(clients.at(-1)!.storage.size).toBe(0);
  });
});

describe('10. H3 y H4 se conservan', () => {
  it('un cambio antiguo correcto no toca el formulario ni la carga de un segundo cambio en curso', async () => {
    const { server, gateway } = isolated();
    const scope = effectScope();
    try {
      const recovery = new PasswordRecoveryService(gateway);
      const form = scope.run(() => useRecoveryForm(recovery))!;
      form.email.value = ALPHA;
      expect(await form.submitEmail()).toBe(true);
      form.code.value = CODE;
      expect(await form.submitCode()).toBe(true);
      form.password.value = form.confirmation.value = NEW_PASSWORD;
      const releaseOld = server.hold('user');
      const first = form.submitPassword();
      await vi.waitFor(() => expect(server.calls.filter((call) => call === 'user')).toHaveLength(1));
      form.reset();
      form.email.value = BETA;
      expect(await form.submitEmail()).toBe(true);
      form.code.value = CODE;
      expect(await form.submitCode()).toBe(true);
      form.password.value = form.confirmation.value = `${NEW_PASSWORD}-2`;
      const releaseNew = server.hold('user');
      const second = form.submitPassword();
      await vi.waitFor(() => expect(server.calls.filter((call) => call === 'user')).toHaveLength(2));
      releaseOld();
      expect(await first).toBe(true);
      expect(form.step.value).toBe('password');
      expect(form.busy.value).toBe(true);
      expect(form.password.value).toBe(`${NEW_PASSWORD}-2`);
      expect(form.errorMessage.value).toBeNull();
      releaseNew();
      expect(await second).toBe(true);
      expect(form.step.value).toBe('done');
    } finally {
      scope.stop();
    }
  });
});
