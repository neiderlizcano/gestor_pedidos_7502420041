import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { createRecoveryClientFactory, type RecoveryClient } from '../../src/adapters/supabase/createRecoveryClient';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { SupabasePasswordRecoveryGateway } from '../../src/adapters/supabase/SupabasePasswordRecoveryGateway';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { closeRecoveredSession } from '../../src/application/services/close-recovered-session';
import { PasswordRecoveryService } from '../../src/application/services/PasswordRecoveryService';
import { useRecoveryForm } from '../../src/presentation/auth/recovery-form';
import { createFakeAuthServer, flush, subjectOf } from '../support/fake-supabase';
import { ControlledStore } from '../support/test-stores';

/**
 * Hallazgos H1–H4 de la auditoría de C4-03D (reproducciones de la revisión independiente, con el
 * resultado correcto como expectativa) y controles del comportamiento normal. Usan el SDK real con
 * respuestas HTTP simuladas: el servidor simulado identifica a cada cuenta por la parte local del
 * correo ('alpha', 'beta').
 */
const CONFIG = { url: 'https://fixture.invalid', publishableKey: 'sb_publishable_fixture', projectRef: 'fixture' };
const MAIN_KEY = 'main-audit';
const ALPHA = 'alpha@fixture.invalid';
const BETA = 'beta@fixture.invalid';
const CODE = '123456';
const PASSWORD = 'fixture-password';

const clients: RecoveryClient[] = [];
const cleanups: Array<() => Promise<unknown>> = [];

function recoveryGateway(server = createFakeAuthServer()) {
  const factory = createRecoveryClientFactory(CONFIG, server.fetch);
  const gateway = new SupabasePasswordRecoveryGateway(() => {
    const client = factory();
    clients.push(client);
    return client;
  });
  return gateway;
}

// La app completa: sesión principal (C4-03C) y recuperación con el cierre del contenedor
function appSetup() {
  const server = createFakeAuthServer();
  const store = new ControlledStore();
  const { client, gateway, sessionBarrier, passwordRecovery } = createSupabaseAuth(CONFIG, store, { storageKey: MAIN_KEY, fetch: server.fetch });
  cleanups.push(() => client.auth.dispose());
  const auth = new AuthApplicationService(gateway, { sessionBarrier });
  const recovery = new PasswordRecoveryService(passwordRecovery, { closeLocalSession: closeRecoveredSession(auth) });
  return { server, store, auth, recovery };
}

const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;
const sessionUser = (state: { status: string; session?: { user: { id: string } } }) =>
  state.status === 'signedIn' ? state.session?.user.id : null;

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.auth.dispose().catch(() => undefined)));
  for (const cleanup of cleanups.splice(0)) await cleanup().catch(() => undefined);
  vi.unstubAllGlobals();
});

describe('H1: el cambio de contraseña solo cierra la sesión de la cuenta recuperada', () => {
  it('un cambio pendiente de A que termina tras cancelar y entrar con B no cierra la sesión de B', async () => {
    const { server, store, auth, recovery } = appSetup();
    await auth.initialize();
    await recovery.requestCode(ALPHA);
    expect(await recovery.verifyCode(CODE)).toBe(true);
    const releaseOld = server.hold('user');
    const pending = recovery.updatePassword(PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    recovery.cancel();
    await auth.signIn(BETA, PASSWORD);
    expect(sessionUser(auth.state)).toBe('beta');
    releaseOld();
    // La contraseña de A cambió: el resultado se informa igual
    expect(await pending).toBe(true);
    await flush();
    expect(sessionUser(auth.state)).toBe('beta');
    expect(store.disk.has(MAIN_KEY)).toBe(true);
    // Solo la revocación de la recuperación descartada al cancelar; ningún cierre de la app
    expect(count(server.calls, 'logout')).toBe(1);
  });

  it('el cambio de A termina mientras entra B (login en curso): B queda con su sesión', async () => {
    const { server, store, auth, recovery } = appSetup();
    await auth.initialize();
    await recovery.requestCode(ALPHA);
    await recovery.verifyCode(CODE);
    const releaseUpdate = server.hold('user');
    const pending = recovery.updatePassword(PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    recovery.cancel();
    const releaseLogin = server.hold('password');
    const login = auth.signIn(BETA, PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('password'));
    releaseUpdate();
    expect(await pending).toBe(true);
    releaseLogin();
    await login;
    await flush();
    expect(sessionUser(auth.state)).toBe('beta');
    expect(store.disk.has(MAIN_KEY)).toBe(true);
  });

  it('control: si tras cancelar entra la misma cuenta A, su sesión se cierra al confirmarse el cambio', async () => {
    const { server, store, auth, recovery } = appSetup();
    await auth.initialize();
    await recovery.requestCode(ALPHA);
    await recovery.verifyCode(CODE);
    const releaseOld = server.hold('user');
    const pending = recovery.updatePassword(PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    recovery.cancel();
    await auth.signIn(ALPHA, PASSWORD);
    expect(sessionUser(auth.state)).toBe('alpha');
    releaseOld();
    expect(await pending).toBe(true);
    await vi.waitFor(() => expect(auth.state.status).toBe('signedOut'));
    expect(store.disk.has(MAIN_KEY)).toBe(false);
  });

  it('control: cambio normal sin sesión en la app: termina en "done", sin login ni cierre de la app', async () => {
    const { server, store, auth, recovery } = appSetup();
    await auth.initialize();
    await recovery.requestCode(ALPHA);
    await recovery.verifyCode(CODE);
    expect(await recovery.updatePassword(PASSWORD)).toBe(true);
    expect(recovery.state.step).toBe('done');
    expect(auth.state.status).toBe('signedOut');
    expect(store.disk.has(MAIN_KEY)).toBe(false);
    expect(count(server.calls, 'password')).toBe(0);
  });
});

describe('H2: un cliente de recuperación descartado no vuelve a guardar la sesión', () => {
  it.each([
    ['falla la revocación remota (503)', 503],
    ['la revocación remota responde bien', null],
  ] as const)('cancelar con el cambio en curso (%s): la respuesta tardía no repuebla el almacenamiento', async (_label, failure) => {
    const server = createFakeAuthServer();
    server.failLogout(failure);
    const recovery = new PasswordRecoveryService(recoveryGateway(server));
    await recovery.requestCode(ALPHA);
    expect(await recovery.verifyCode(CODE)).toBe(true);
    const store = clients.at(-1)!.storage;
    expect(store.size).toBeGreaterThan(0);
    const releaseOld = server.hold('user');
    const first = recovery.updatePassword(PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    recovery.cancel();
    await vi.waitFor(() => {
      expect(server.calls).toContain('logout');
      expect(store.size).toBe(0);
    });
    await flush();
    releaseOld();
    expect(await first).toBe(true);
    await flush();
    expect(recovery.state.step).toBe('email');
    expect(store.size).toBe(0);
    expect(count(server.calls, 'logout')).toBe(1);
  });

  it('una verificación que llega tras cancelar deja su cliente vacío; una recuperación nueva es independiente', async () => {
    const server = createFakeAuthServer();
    const recovery = new PasswordRecoveryService(recoveryGateway(server));
    await recovery.requestCode(ALPHA);
    const releaseVerify = server.hold('verify');
    const late = recovery.verifyCode(CODE);
    await vi.waitFor(() => expect(server.calls).toContain('verify'));
    recovery.cancel();
    releaseVerify();
    expect(await late).toBe(false);
    await flush();
    const lateStore = clients.at(-1)!.storage;
    expect(lateStore.size).toBe(0);

    await recovery.requestCode(BETA);
    expect(await recovery.verifyCode(CODE)).toBe(true);
    const fresh = clients.at(-1)!.storage;
    expect(fresh).not.toBe(lateStore);
    expect(fresh.size).toBeGreaterThan(0);
    expect(await recovery.updatePassword(PASSWORD)).toBe(true);
    // El cambio usó el token de la recuperación nueva (beta), y el cliente viejo siguió vacío
    const updates = server.recorded.filter((entry) => entry.route === 'user');
    expect(updates.map((entry) => subjectOf(entry.authorization))).toEqual(['beta']);
    await flush();
    expect(lateStore.size).toBe(0);
    expect(fresh.size).toBe(0);
  });
});

describe('H3: cada cliente de recuperación libera sus recursos del SDK', () => {
  function browserStubs() {
    const browserWindow = Object.assign(new EventTarget(), { location: new URL('https://localhost/recuperar') });
    const add = vi.spyOn(browserWindow, 'addEventListener');
    const remove = vi.spyOn(browserWindow, 'removeEventListener');
    const channels = { open: 0 };
    class BrowserChannel extends EventTarget {
      constructor() {
        super();
        channels.open++;
      }
      close() {
        channels.open--;
      }
      postMessage() {}
    }
    vi.stubGlobal('window', browserWindow);
    vi.stubGlobal('document', { visibilityState: 'visible' });
    vi.stubGlobal('BroadcastChannel', BrowserChannel);
    const visibility = (spy: typeof add) => spy.mock.calls.filter(([name]) => name === 'visibilitychange').length;
    return { added: () => visibility(add), removed: () => visibility(remove), channels };
  }

  it('al pedir el código, al descartar y al fallar la verificación no quedan canales ni oyentes', async () => {
    const stubs = browserStubs();
    const server = createFakeAuthServer();
    const gateway = recoveryGateway(server);
    await gateway.requestCode(ALPHA);
    const ticket = await gateway.verifyCode(ALPHA, CODE);
    await gateway.discard(ticket);
    server.setVerifyMode('expired');
    await expect(gateway.verifyCode(ALPHA, CODE)).rejects.toMatchObject({ code: 'OTP_INVALID_OR_EXPIRED' });
    server.failRecover('network');
    await expect(gateway.requestCode(ALPHA)).rejects.toMatchObject({ code: 'NETWORK' });
    await flush();
    expect(stubs.added()).toBe(4);
    expect(stubs.removed()).toBe(4);
    expect(stubs.channels.open).toBe(0);
  });

  it('descartar con el cambio en curso no lo interrumpe; el cliente se libera cuando termina', async () => {
    const stubs = browserStubs();
    const server = createFakeAuthServer();
    const gateway = recoveryGateway(server);
    const ticket = await gateway.verifyCode(ALPHA, CODE);
    const release = server.hold('user');
    const update = gateway.updatePassword(ticket, PASSWORD);
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    await gateway.discard(ticket);
    // Mientras el cambio sigue en curso, el cliente sigue activo
    expect(stubs.channels.open).toBe(1);
    release();
    await expect(update).resolves.toBeUndefined();
    await flush();
    expect(stubs.removed()).toBe(1);
    expect(stubs.channels.open).toBe(0);
  });

  it('control: el cliente principal de la app conserva su canal y su oyente', async () => {
    const stubs = browserStubs();
    const { server, auth, recovery } = appSetup();
    await auth.initialize();
    await recovery.requestCode(ALPHA);
    await recovery.verifyCode(CODE);
    expect(await recovery.updatePassword(PASSWORD)).toBe(true);
    await flush();
    expect(count(server.calls, 'user')).toBe(1);
    // Principal + 2 de recuperación creados; solo los 2 de recuperación se liberaron
    expect(stubs.added()).toBe(3);
    expect(stubs.removed()).toBe(2);
    expect(stubs.channels.open).toBe(1);
  });
});

describe('H4: una operación antigua no modifica el formulario de una recuperación posterior', () => {
  async function formAtPassword(server: ReturnType<typeof createFakeAuthServer>, email: string) {
    const recovery = new PasswordRecoveryService(recoveryGateway(server));
    const scope = effectScope();
    cleanups.push(async () => scope.stop());
    const form = scope.run(() => useRecoveryForm(recovery))!;
    form.email.value = email;
    expect(await form.submitEmail()).toBe(true);
    form.code.value = CODE;
    expect(await form.submitCode()).toBe(true);
    form.password.value = PASSWORD;
    form.confirmation.value = PASSWORD;
    return { recovery, form };
  }

  it('un cambio antiguo que termina bien no borra la contraseña escrita en la recuperación nueva', async () => {
    const server = createFakeAuthServer();
    const { form } = await formAtPassword(server, ALPHA);
    const releaseOld = server.hold('user');
    const first = form.submitPassword();
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    form.reset();
    form.email.value = BETA;
    expect(await form.submitEmail()).toBe(true);
    form.code.value = CODE;
    expect(await form.submitCode()).toBe(true);
    form.password.value = `${PASSWORD}-new`;
    form.confirmation.value = `${PASSWORD}-new`;
    releaseOld();
    expect(await first).toBe(true);
    expect(form.step.value).toBe('password');
    expect(form.password.value).toBe(`${PASSWORD}-new`);
    expect(form.confirmation.value).toBe(`${PASSWORD}-new`);
    expect(form.busy.value).toBe(false);
    expect(form.errorMessage.value).toBeNull();
  });

  it('un cambio antiguo con resultado incierto no borra campos ni muestra errores en la recuperación nueva', async () => {
    const server = createFakeAuthServer();
    const { form } = await formAtPassword(server, ALPHA);
    server.setUpdateMode('network');
    const releaseOld = server.hold('user');
    const first = form.submitPassword();
    await vi.waitFor(() => expect(server.calls).toContain('user'));
    form.changeEmail();
    form.email.value = BETA;
    expect(await form.submitEmail()).toBe(true);
    form.code.value = CODE;
    expect(await form.submitCode()).toBe(true);
    form.password.value = `${PASSWORD}-new`;
    form.confirmation.value = `${PASSWORD}-new`;
    releaseOld();
    expect(await first).toBe(false);
    expect(form.step.value).toBe('password');
    expect(form.password.value).toBe(`${PASSWORD}-new`);
    expect(form.errorMessage.value).toBeNull();
  });

  it('control: el cambio del flujo vigente termina en "done" y borra los campos', async () => {
    const server = createFakeAuthServer();
    const { form } = await formAtPassword(server, ALPHA);
    expect(await form.submitPassword()).toBe(true);
    expect(form.step.value).toBe('done');
    expect(form.password.value).toBe('');
    expect(form.confirmation.value).toBe('');
  });
});
