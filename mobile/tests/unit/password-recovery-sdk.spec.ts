import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuth } from '../../src/adapters/supabase/createSupabaseAuth';
import { authStorageKey } from '../../src/adapters/supabase/createSupabaseClient';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { closeRecoveredSession } from '../../src/application/services/close-recovered-session';
import { PasswordRecoveryService } from '../../src/application/services/PasswordRecoveryService';
import { decideNavigation, HOME_PATH } from '../../src/presentation/auth/navigation';
import { createFakeAuthServer, fakeSession, flush, subjectOf } from '../support/fake-supabase';
import { ControlledStore, type Disk } from '../support/test-stores';

/**
 * Recuperación de contraseña (C4-03D) con el SDK real, respuestas HTTP simuladas y el cableado de
 * la app (createSupabaseAuth). Comprueba el contrato de la Unidad 3 (POST /recover, POST /verify
 * con type=recovery, PUT /user con el token de recuperación) y que la sesión de recuperación nunca
 * llega al almacenamiento ni al estado de la sesión de la app, también tras reabrir.
 */
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const EMAIL = 'ana@prueba.test';
const CODE = '123456';
const NEW_PASSWORD = 'NuevaClave123';

const clients: SupabaseClient[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(store = new ControlledStore()) {
  const server = createFakeAuthServer();
  const { client, gateway, sessionBarrier, passwordRecovery } = createSupabaseAuth(CONFIG, store, { storageKey: KEY, fetch: server.fetch });
  clients.push(client);
  const auth = new AuthApplicationService(gateway, { operationTimeoutMs: 5_000, sessionBarrier });
  // El mismo cierre que usa el contenedor de la app
  const recovery = new PasswordRecoveryService(passwordRecovery, { closeLocalSession: closeRecoveredSession(auth) });
  const mainStates: string[] = [];
  auth.subscribe((state) => mainStates.push(state.status));
  return { server, store, auth, recovery, passwordRecovery, mainStates };
}

// Otra instancia de la app sobre una copia del disco (cierre del proceso en ese instante)
async function reopenOn(disk: Disk) {
  const ctx = setup(new ControlledStore(new Map(disk)));
  await ctx.auth.initialize().catch(() => undefined);
  return ctx;
}

const snapshot = (store: ControlledStore) => new Map(store.disk);
const count = (calls: string[], route: string) => calls.filter((call) => call === route).length;
const recordedFor = (ctx: ReturnType<typeof setup>, route: string) => ctx.server.recorded.filter((entry) => entry.route === route);
const privateRoute = { fullPath: HOME_PATH, query: {}, access: 'private' as const };

async function verified(ctx: ReturnType<typeof setup>, email = EMAIL) {
  expect(await ctx.recovery.requestCode(email)).toBe(true);
  expect(await ctx.recovery.verifyCode(CODE)).toBe(true);
  expect(ctx.recovery.state.step).toBe('password');
}

afterEach(() => {
  for (const client of clients.splice(0)) void client.auth.dispose().catch(() => undefined);
});

describe('contrato de Supabase Auth (Unidad 3) con el SDK real', () => {
  it('solicitud: POST /recover solo con el correo y sin PKCE; respuesta genérica; nada en la sesión de la app', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    const before = snapshot(ctx.store);
    expect(await ctx.recovery.requestCode(EMAIL)).toBe(true);
    expect(ctx.recovery.state).toMatchObject({ step: 'code', email: EMAIL, error: null });
    const [request] = recordedFor(ctx, 'recover');
    expect(request.body?.email).toBe(EMAIL);
    // Flujo implícito: sin code challenge (el OTP no lo necesita)
    expect(request.body?.code_challenge ?? null).toBeNull();
    expect(ctx.server.calls).toEqual(['recover']);
    expect(ctx.store.disk).toEqual(before);
    expect(ctx.auth.state.status).toBe('signedOut');
  });

  it('verificación: POST /verify con type=recovery; no concede acceso ni toca la sesión de la app, tampoco al reabrir', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    const before = snapshot(ctx.store);
    const statesBefore = ctx.mainStates.length;
    await verified(ctx);
    const [request] = recordedFor(ctx, 'verify');
    expect(request.body).toMatchObject({ email: EMAIL, token: CODE, type: 'recovery' });
    expect(ctx.store.disk).toEqual(before);
    // Ni el almacenamiento de la app ni sus avisos se usaron para la recuperación
    expect(ctx.store.getItemCalls.every((key) => key === KEY)).toBe(true);
    expect(ctx.mainStates.length).toBe(statesBefore);
    expect(ctx.auth.state.status).toBe('signedOut');
    expect(decideNavigation(privateRoute, ctx.auth.state)).toMatchObject({ path: '/login' });
    expect((await reopenOn(ctx.store.disk)).auth.state.status).toBe('signedOut');
  });

  it('código incorrecto o caducado: OTP_INVALID_OR_EXPIRED en el mismo paso; con otro código continúa', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await ctx.recovery.requestCode(EMAIL);
    ctx.server.setVerifyMode('expired');
    expect(await ctx.recovery.verifyCode('000000')).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'code', error: 'OTP_INVALID_OR_EXPIRED' });
    ctx.server.setVerifyMode('ok');
    expect(await ctx.recovery.verifyCode(CODE)).toBe(true);
    expect(ctx.recovery.state.step).toBe('password');
  });

  it('límite real del servicio (429) al pedir el código: RATE_LIMITED, independiente de la espera local', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    ctx.server.failRecover(429);
    expect(await ctx.recovery.requestCode(EMAIL)).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'email', error: 'RATE_LIMITED', resendAvailableAt: null });
  });

  it('cambio correcto: PUT /user con el token de recuperación, sin login automático; la recuperación se revoca y se descarta', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    const before = snapshot(ctx.store);
    await verified(ctx);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
    expect(ctx.recovery.state.step).toBe('done');
    const [update] = recordedFor(ctx, 'user');
    expect(subjectOf(update.authorization)).toBe('ana');
    const sent = Object.fromEntries(Object.entries(update.body ?? {}).filter(([, value]) => value !== null && value !== undefined));
    expect(sent).toEqual({ password: NEW_PASSWORD });
    await flush();
    // Revocación (sin confirmación posible) con el mismo token de recuperación
    const [logout] = recordedFor(ctx, 'logout');
    expect(logout.authorization).toBe(update.authorization);
    expect(ctx.server.calls).not.toContain('password');
    expect(ctx.auth.state.status).toBe('signedOut');
    expect(ctx.store.disk).toEqual(before);
    expect((await reopenOn(ctx.store.disk)).auth.state.status).toBe('signedOut');
  });

  it('con una sesión de la app guardada, el cambio la cierra: nada restaurable con la contraseña anterior', async () => {
    const store = new ControlledStore();
    store.disk.set(KEY, JSON.stringify(fakeSession('ana')));
    const ctx = setup(store);
    await ctx.auth.initialize();
    expect(ctx.auth.state.status).toBe('signedIn');
    await verified(ctx);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
    // El cierre se pide en el acto: deja de mostrarse la sesión y no espera a la cola
    expect(['signingOut', 'signedOut']).toContain(ctx.auth.state.status);
    await vi.waitFor(() => expect(ctx.auth.state.status).toBe('signedOut'));
    expect(store.disk.has(KEY)).toBe(false);
    expect((await reopenOn(store.disk)).auth.state.status).toBe('signedOut');
  });

  it('contraseña rechazada (débil o igual): se corrige con la misma recuperación, sin pedir otro código', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await verified(ctx);
    ctx.server.setUpdateMode('weak');
    expect(await ctx.recovery.updatePassword('debil')).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'password', error: 'WEAK_PASSWORD' });
    ctx.server.setUpdateMode('same');
    expect(await ctx.recovery.updatePassword('LaAnterior123')).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'password', error: 'SAME_PASSWORD' });
    ctx.server.setUpdateMode('ok');
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
    expect(count(ctx.server.calls, 'verify')).toBe(1);
    expect(count(ctx.server.calls, 'user')).toBe(3);
  });

  it.each([
    ['red', 'network', 'NETWORK'],
    // supabase-js trata un 5xx como error reintentable (sin cuerpo útil): llega como NETWORK
    ['error 500 del servidor', 'server', 'NETWORK'],
    ['respuesta de otro usuario', 'mismatch', 'UNKNOWN'],
  ] as const)('resultado incierto (%s): no se repite, se descarta y se puede empezar otra recuperación', async (_label, mode, code) => {
    const ctx = setup();
    await ctx.auth.initialize();
    await verified(ctx);
    ctx.server.setUpdateMode(mode);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'uncertain', error: code });
    // Ni otro intento automático ni otra oportunidad con la misma recuperación
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(false);
    await flush();
    expect(count(ctx.server.calls, 'user')).toBe(1);
    expect(recordedFor(ctx, 'logout')).toHaveLength(1);
    ctx.recovery.changeEmail();
    expect(ctx.recovery.state).toMatchObject({ step: 'email', email: EMAIL });
    ctx.server.setUpdateMode('ok');
    await verified(ctx);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
  });

  it('el servidor rechaza el token de recuperación: hay que pedir otro código', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await verified(ctx);
    ctx.server.setUpdateMode('badJwt');
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'email', email: EMAIL, error: 'OTP_INVALID_OR_EXPIRED' });
  });

  it('expiración no comprobable en la respuesta de /verify: no se acepta la recuperación', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await ctx.recovery.requestCode(EMAIL);
    ctx.server.setVerifyMode('unverifiable');
    expect(await ctx.recovery.verifyCode(CODE)).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'code', error: 'UNKNOWN' });
  });
});

describe('vencimiento efectivo de la sesión de recuperación (nunca se renueva)', () => {
  it('con menos tiempo del necesario no se envía el cambio ni se intenta renovar', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    ctx.server.setVerifyMode('ok', 3);
    await verified(ctx);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'email', error: 'OTP_INVALID_OR_EXPIRED' });
    await flush();
    expect(ctx.server.calls).not.toContain('user');
    expect(ctx.server.calls).not.toContain('refresh');
  });

  it('dentro del margen de renovación del SDK (60 s), el cambio usa la sesión vigente y no la renueva', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    ctx.server.setVerifyMode('ok', 60);
    await verified(ctx);
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
    await flush();
    expect(ctx.server.calls).not.toContain('refresh');
    expect(count(ctx.server.calls, 'user')).toBe(1);
  });

  it('descartar una recuperación ya vencida no la renueva ni envía nada', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    ctx.server.setVerifyMode('ok', 2);
    const ticket = await ctx.passwordRecovery.verifyCode(EMAIL, CODE);
    await sleep(2_100);
    await expect(ctx.passwordRecovery.updatePassword(ticket, NEW_PASSWORD)).rejects.toMatchObject({ code: 'OTP_INVALID_OR_EXPIRED' });
    await ctx.passwordRecovery.discard(ticket);
    expect(ctx.server.calls).not.toContain('refresh');
    expect(ctx.server.calls).not.toContain('user');
    expect(recordedFor(ctx, 'logout')).toHaveLength(0);
  });
});

describe('cancelación, respuestas tardías y reinicio', () => {
  it('un código verificado tarde (tras cambiar de correo) se descarta y no afecta a la recuperación posterior', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await ctx.recovery.requestCode(EMAIL);
    const release = ctx.server.hold('verify');
    const late = ctx.recovery.verifyCode(CODE);
    await flush();
    ctx.recovery.changeEmail();
    release();
    expect(await late).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'email', email: EMAIL });
    await flush();
    // La recuperación tardía (de ana) se revocó y descartó
    expect(recordedFor(ctx, 'logout').map((entry) => subjectOf(entry.authorization))).toEqual(['ana']);
    await verified(ctx, 'bea@prueba.test');
    expect(await ctx.recovery.updatePassword(NEW_PASSWORD)).toBe(true);
    expect(recordedFor(ctx, 'user').map((entry) => subjectOf(entry.authorization))).toEqual(['bea']);
  });

  it('cancelar durante la solicitud: la respuesta tardía no avanza', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    const release = ctx.server.hold('recover');
    const late = ctx.recovery.requestCode(EMAIL);
    await flush();
    ctx.recovery.cancel();
    release();
    expect(await late).toBe(false);
    expect(ctx.recovery.state).toMatchObject({ step: 'email', email: null, busy: false });
  });

  it('solicitudes simultáneas: mientras una está en curso no se acepta otra', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await ctx.recovery.requestCode(EMAIL);
    const release = ctx.server.hold('verify');
    const first = ctx.recovery.verifyCode(CODE);
    expect(await ctx.recovery.verifyCode(CODE)).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(count(ctx.server.calls, 'verify')).toBe(1);
  });

  it('reinicio del proceso durante la recuperación: no se restaura nada (ni recuperación ni sesión)', async () => {
    const ctx = setup();
    await ctx.auth.initialize();
    await verified(ctx);
    const reopened = await reopenOn(ctx.store.disk);
    expect(reopened.recovery.state).toMatchObject({ step: 'email', email: null });
    expect(reopened.auth.state.status).toBe('signedOut');
    expect([...ctx.store.disk.keys()].some((key) => key.includes('recovery') && !key.startsWith(KEY))).toBe(false);
  });
});
