import { describe, expect, it, vi } from 'vitest';
import { PasswordRecoveryService, RESEND_COOLDOWN_MS } from '../../src/application/services/PasswordRecoveryService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import type { PasswordRecoveryGateway, RecoveryTicket } from '../../src/domain/ports/out/PasswordRecoveryGateway';
import { deferred, flush } from '../support/fake-supabase';

/** Máquina de pasos de la recuperación con una pasarela simulada y un reloj controlado. */
const T0 = 1_800_000_000_000;
const EMAIL = 'ana@prueba.test';

function fakeGateway() {
  let next = 0;
  const gateway = {
    requestCode: vi.fn(async (_email: string): Promise<void> => undefined),
    verifyCode: vi.fn(async (): Promise<RecoveryTicket> => ({ id: `t${++next}`, userId: 'ana', expiresAt: T0 + 3_600_000 })),
    updatePassword: vi.fn(async (_ticket: RecoveryTicket, _password: string): Promise<void> => undefined),
    discard: vi.fn(async (_ticket: RecoveryTicket): Promise<void> => undefined),
  } satisfies PasswordRecoveryGateway;
  return gateway;
}

function setup() {
  let now = T0;
  const gateway = fakeGateway();
  const closeLocalSession = vi.fn(async (_userId: string) => undefined);
  const service = new PasswordRecoveryService(gateway, { now: () => now, closeLocalSession });
  return { gateway, service, closeLocalSession, advance: (ms: number) => (now += ms) };
}

async function atPassword(ctx: ReturnType<typeof setup>) {
  await ctx.service.requestCode(EMAIL);
  await ctx.service.verifyCode('123456');
  expect(ctx.service.state.step).toBe('password');
}

describe('PasswordRecoveryService: pasos, reenvío y cambio de correo', () => {
  it('pedir el código pasa al paso del código con la espera local de 60 s', async () => {
    const ctx = setup();
    expect(await ctx.service.requestCode(EMAIL)).toBe(true);
    expect(ctx.service.state).toEqual({
      step: 'code', email: EMAIL, busy: false, error: null, codeSentAt: T0, resendAvailableAt: T0 + RESEND_COOLDOWN_MS,
    });
  });

  it('el reenvío solo se permite tras la espera local y la reinicia', async () => {
    const ctx = setup();
    await ctx.service.requestCode(EMAIL);
    ctx.advance(RESEND_COOLDOWN_MS - 1);
    expect(await ctx.service.resendCode()).toBe(false);
    expect(ctx.gateway.requestCode).toHaveBeenCalledTimes(1);
    ctx.advance(1);
    expect(await ctx.service.resendCode()).toBe(true);
    expect(ctx.gateway.requestCode).toHaveBeenCalledTimes(2);
    expect(ctx.service.state.resendAvailableAt).toBe(T0 + 2 * RESEND_COOLDOWN_MS);
  });

  it('un 429 al reenviar se informa en el paso del código, sin reiniciar la espera', async () => {
    const ctx = setup();
    await ctx.service.requestCode(EMAIL);
    ctx.advance(RESEND_COOLDOWN_MS);
    ctx.gateway.requestCode.mockRejectedValueOnce(new AuthError('RATE_LIMITED'));
    expect(await ctx.service.resendCode()).toBe(false);
    expect(ctx.service.state).toMatchObject({ step: 'code', error: 'RATE_LIMITED', resendAvailableAt: T0 + RESEND_COOLDOWN_MS });
  });

  it('cambiar de correo vuelve al primer paso con el correo anterior y descarta lo verificado', async () => {
    const ctx = setup();
    await atPassword(ctx);
    ctx.service.changeEmail();
    expect(ctx.service.state).toMatchObject({ step: 'email', email: EMAIL, error: null, resendAvailableAt: null });
    expect(ctx.gateway.discard).toHaveBeenCalledWith({ id: 't1', userId: 'ana', expiresAt: T0 + 3_600_000 });
    // Con otro correo no hay que esperar: la espera local es por envío
    expect(await ctx.service.requestCode('bea@prueba.test')).toBe(true);
  });
});

describe('PasswordRecoveryService: concurrencia y respuestas tardías', () => {
  it('mientras una verificación está en curso no se acepta otra', async () => {
    const ctx = setup();
    await ctx.service.requestCode(EMAIL);
    const pending = deferred<RecoveryTicket>();
    ctx.gateway.verifyCode.mockReturnValueOnce(pending.promise);
    const first = ctx.service.verifyCode('123456');
    expect(await ctx.service.verifyCode('123456')).toBe(false);
    pending.resolve({ id: 'x', userId: 'ana', expiresAt: T0 + 60_000 });
    expect(await first).toBe(true);
    expect(ctx.gateway.verifyCode).toHaveBeenCalledTimes(1);
  });

  it('una verificación que llega después de cancelar se descarta y no cambia el estado', async () => {
    const ctx = setup();
    await ctx.service.requestCode(EMAIL);
    const pending = deferred<RecoveryTicket>();
    ctx.gateway.verifyCode.mockReturnValueOnce(pending.promise);
    const late = ctx.service.verifyCode('123456');
    ctx.service.cancel();
    pending.resolve({ id: 'tarde', userId: 'ana', expiresAt: T0 + 60_000 });
    expect(await late).toBe(false);
    expect(ctx.service.state).toMatchObject({ step: 'email', email: null, busy: false });
    expect(ctx.gateway.discard).toHaveBeenCalledWith({ id: 'tarde', userId: 'ana', expiresAt: T0 + 60_000 });
  });

  it('un error de una solicitud anterior no aparece en la recuperación posterior', async () => {
    const ctx = setup();
    const pending = deferred<void>();
    ctx.gateway.requestCode.mockReturnValueOnce(pending.promise.then(() => Promise.reject(new AuthError('NETWORK'))));
    const old = ctx.service.requestCode(EMAIL);
    ctx.service.cancel();
    expect(await ctx.service.requestCode('bea@prueba.test')).toBe(true);
    pending.resolve();
    expect(await old).toBe(false);
    expect(ctx.service.state).toMatchObject({ step: 'code', email: 'bea@prueba.test', error: null });
  });
});

describe('PasswordRecoveryService: cambio de contraseña', () => {
  it('correcto: cierra la sesión local, descarta la recuperación y termina sin iniciar sesión', async () => {
    const ctx = setup();
    await atPassword(ctx);
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(true);
    expect(ctx.service.state).toMatchObject({ step: 'done', email: null });
    // Solo la sesión de la cuenta recuperada (la del código verificado)
    expect(ctx.closeLocalSession).toHaveBeenCalledExactlyOnceWith('ana');
    expect(ctx.gateway.discard).toHaveBeenCalledTimes(1);
  });

  it('rechazos confirmados (débil, igual, 429): se corrige con la misma recuperación', async () => {
    const ctx = setup();
    await atPassword(ctx);
    for (const code of ['WEAK_PASSWORD', 'SAME_PASSWORD', 'RATE_LIMITED'] as const) {
      ctx.gateway.updatePassword.mockRejectedValueOnce(new AuthError(code));
      expect(await ctx.service.updatePassword('x')).toBe(false);
      expect(ctx.service.state).toMatchObject({ step: 'password', error: code });
    }
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(true);
    const tickets = ctx.gateway.updatePassword.mock.calls.map(([ticket]) => ticket.id);
    expect(new Set(tickets)).toEqual(new Set(['t1']));
    expect(ctx.gateway.discard).toHaveBeenCalledTimes(1);
  });

  it.each(['NETWORK', 'TIMEOUT', 'UNKNOWN'] as const)('incierto (%s): no se repite y se descarta la recuperación', async (code) => {
    const ctx = setup();
    await atPassword(ctx);
    ctx.gateway.updatePassword.mockRejectedValueOnce(new AuthError(code));
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(false);
    expect(ctx.service.state).toMatchObject({ step: 'uncertain', email: EMAIL, error: code });
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(false);
    expect(ctx.gateway.updatePassword).toHaveBeenCalledTimes(1);
    expect(ctx.gateway.discard).toHaveBeenCalledTimes(1);
    expect(ctx.closeLocalSession).not.toHaveBeenCalled();
  });

  it('recuperación caducada según su vencimiento efectivo: no se envía y se pide otro código', async () => {
    const ctx = setup();
    await ctx.service.requestCode(EMAIL);
    ctx.gateway.verifyCode.mockResolvedValueOnce({ id: 'corta', userId: 'ana', expiresAt: T0 + 90_000 });
    await ctx.service.verifyCode('123456');
    ctx.advance(90_000);
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(false);
    expect(ctx.gateway.updatePassword).not.toHaveBeenCalled();
    expect(ctx.service.state).toMatchObject({ step: 'email', email: EMAIL, error: 'OTP_INVALID_OR_EXPIRED' });
    expect(ctx.gateway.discard).toHaveBeenCalledWith({ id: 'corta', userId: 'ana', expiresAt: T0 + 90_000 });
  });

  it('salir mientras se guarda y el cambio se aplica: igualmente se cierra la sesión local', async () => {
    const ctx = setup();
    await atPassword(ctx);
    const pending = deferred<void>();
    ctx.gateway.updatePassword.mockReturnValueOnce(pending.promise);
    const update = ctx.service.updatePassword('NuevaClave123');
    ctx.service.cancel();
    pending.resolve();
    expect(await update).toBe(true);
    await flush();
    expect(ctx.closeLocalSession).toHaveBeenCalledTimes(1);
    // El estado ya era el inicial (salió del flujo): no se muestra "done" en otra recuperación
    expect(ctx.service.state.step).toBe('email');
  });

  it('si cerrar la sesión local falla, el cambio sigue informándose como hecho', async () => {
    const ctx = setup();
    ctx.closeLocalSession.mockRejectedValueOnce(new AuthError('STORAGE'));
    await atPassword(ctx);
    expect(await ctx.service.updatePassword('NuevaClave123')).toBe(true);
    expect(ctx.service.state.step).toBe('done');
  });
});
