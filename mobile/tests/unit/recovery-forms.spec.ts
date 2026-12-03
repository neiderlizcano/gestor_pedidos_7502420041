import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { PasswordRecoveryService } from '../../src/application/services/PasswordRecoveryService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import type { PasswordRecoveryGateway, RecoveryTicket } from '../../src/domain/ports/out/PasswordRecoveryGateway';
import {
  authErrorMessage, PASSWORD_UPDATED_NOTICE, RECOVERY_CODE_SENT_MESSAGE, recoveryErrorMessage,
} from '../../src/presentation/auth/auth-messages';
import { normalizeRecoveryCode, validateRecoveryCode } from '../../src/presentation/auth/forms';
import { decideNavigation, LOGIN_PATH, RECOVER_PATH, safeRedirect } from '../../src/presentation/auth/navigation';
import { useRecoveryForm } from '../../src/presentation/auth/recovery-form';

const session = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt: 4_102_444_800_000 };
const recoverRoute = { fullPath: RECOVER_PATH, query: {}, access: 'guest' as const };

describe('validación del código de recuperación', () => {
  it.each([
    ['', 'Escribe el código que recibiste por correo.'],
    ['12a456', 'El código solo tiene números.'],
    ['12345', 'Escribe el código completo (entre 6 y 10 dígitos).'],
    ['12345678901', 'Escribe el código completo (entre 6 y 10 dígitos).'],
  ])('«%s» no es válido', (value, message) => {
    expect(validateRecoveryCode(value)).toBe(message);
  });

  it.each(['123456', '1234567890', '123 456', '123-456'])('«%s» es válido (sin espacios ni guiones)', (value) => {
    expect(validateRecoveryCode(value)).toBeNull();
    expect(normalizeRecoveryCode(value)).toMatch(/^\d+$/);
  });
});

describe('ruta /recuperar', () => {
  it('es solo para quien no tiene sesión, y no sirve como destino tras entrar', () => {
    expect(decideNavigation(recoverRoute, { status: 'signedOut' })).toBe(true);
    expect(decideNavigation(recoverRoute, { status: 'unavailable', reason: 'TIMEOUT' })).toBe(true);
    expect(decideNavigation(recoverRoute, { status: 'signedIn', session })).toEqual({ path: '/inicio' });
    expect(safeRedirect(RECOVER_PATH)).toBeNull();
    expect(LOGIN_PATH).toBe('/login');
  });
});

describe('mensajes de la recuperación', () => {
  it('la respuesta al pedir el código no revela si la cuenta existe', () => {
    expect(RECOVERY_CODE_SENT_MESSAGE).toMatch(/^Si el correo corresponde a una cuenta/);
  });

  it('los rechazos dicen que la contraseña no cambió; el resto usa los mensajes de la app', () => {
    expect(recoveryErrorMessage('WEAK_PASSWORD')).toMatch(/no cambió/);
    expect(recoveryErrorMessage('SAME_PASSWORD')).toMatch(/no cambió/);
    expect(recoveryErrorMessage('RATE_LIMITED')).toMatch(/Espera unos minutos/);
    expect(recoveryErrorMessage('OTP_INVALID_OR_EXPIRED')).toBe(authErrorMessage(new AuthError('OTP_INVALID_OR_EXPIRED')));
    expect(recoveryErrorMessage('NETWORK')).toBe(authErrorMessage(new AuthError('NETWORK')));
    expect(PASSWORD_UPDATED_NOTICE).toMatch(/Inicia sesión con la nueva contraseña/);
  });
});

function setup() {
  let now = 1_800_000_000_000;
  const ticks: Array<() => void> = [];
  const gateway = {
    requestCode: vi.fn(async (): Promise<void> => undefined),
    verifyCode: vi.fn(async (): Promise<RecoveryTicket> => ({ id: 't', userId: 'ana', expiresAt: now + 3_600_000 })),
    updatePassword: vi.fn(async (): Promise<void> => undefined),
    discard: vi.fn(async (): Promise<void> => undefined),
  } satisfies PasswordRecoveryGateway;
  const service = new PasswordRecoveryService(gateway, { now: () => now });
  const scope = effectScope();
  const form = scope.run(() =>
    useRecoveryForm(service, {
      now: () => now,
      every: (task) => {
        ticks.push(task);
        return () => ticks.splice(ticks.indexOf(task), 1);
      },
    }),
  )!;
  const advance = async (ms: number) => {
    now += ms;
    ticks.forEach((task) => task());
    await nextTick();
  };
  return { gateway, service, form, scope, advance, ticks };
}

describe('useRecoveryForm', () => {
  it('un correo o un código inválidos no llaman al servicio', async () => {
    const { form, gateway } = setup();
    form.email.value = 'no-es-correo';
    expect(await form.submitEmail()).toBe(false);
    expect(form.visibleErrors.value.email).not.toBeNull();
    form.email.value = 'ana@prueba.test';
    expect(await form.submitEmail()).toBe(true);
    form.code.value = '12';
    expect(await form.submitCode()).toBe(false);
    expect(gateway.verifyCode).not.toHaveBeenCalled();
  });

  it('cuenta atrás del reenvío: botón bloqueado 60 s, luego reenvía y vuelve a empezar', async () => {
    const { form, gateway, advance } = setup();
    form.email.value = 'ana@prueba.test';
    await form.submitEmail();
    await nextTick();
    expect(form.resendInSeconds.value).toBe(60);
    await advance(30_000);
    expect(form.resendInSeconds.value).toBe(30);
    expect(await form.resend()).toBe(false);
    await advance(30_000);
    expect(form.resendInSeconds.value).toBe(0);
    expect(await form.resend()).toBe(true);
    expect(gateway.requestCode).toHaveBeenCalledTimes(2);
    expect(form.resendInSeconds.value).toBe(60);
  });

  it('código con espacios: se envía normalizado', async () => {
    const { form, gateway } = setup();
    form.email.value = 'ana@prueba.test';
    await form.submitEmail();
    form.code.value = ' 123 456 ';
    expect(await form.submitCode()).toBe(true);
    expect(gateway.verifyCode).toHaveBeenCalledWith('ana@prueba.test', '123456');
  });

  it('contraseña rechazada: se conserva para corregirla; incierta o correcta: se borra de los campos', async () => {
    const { form, gateway, service } = setup();
    form.email.value = 'ana@prueba.test';
    await form.submitEmail();
    form.code.value = '123456';
    await form.submitCode();
    form.password.value = 'Distinta123';
    form.confirmation.value = 'Otra123456';
    expect(await form.submitPassword()).toBe(false);
    expect(gateway.updatePassword).not.toHaveBeenCalled();
    form.confirmation.value = 'Distinta123';
    gateway.updatePassword.mockRejectedValueOnce(new AuthError('WEAK_PASSWORD'));
    expect(await form.submitPassword()).toBe(false);
    expect(form.password.value).toBe('Distinta123');
    expect(form.errorMessage.value).toMatch(/no cambió/);
    gateway.updatePassword.mockRejectedValueOnce(new AuthError('NETWORK'));
    expect(await form.submitPassword()).toBe(false);
    expect(service.state.step).toBe('uncertain');
    expect(form.password.value).toBe('');
    expect(form.confirmation.value).toBe('');
    // En el estado incierto el mensaje es el propio de la vista, no un error genérico
    expect(form.errorMessage.value).toBeNull();
  });

  it('cambiar de correo conserva el correo para editarlo y limpia el código', async () => {
    const { form, service } = setup();
    form.email.value = 'ana@prueba.test';
    await form.submitEmail();
    form.code.value = '123';
    form.changeEmail();
    expect(service.state.step).toBe('email');
    expect(form.email.value).toBe('ana@prueba.test');
    expect(form.code.value).toBe('');
  });

  it('salir de la vista (reset) cancela la recuperación, limpia todo y para la cuenta atrás', async () => {
    const { form, service, ticks } = setup();
    form.email.value = 'ana@prueba.test';
    await form.submitEmail();
    await nextTick();
    expect(ticks).toHaveLength(1);
    form.code.value = '123456';
    form.reset();
    await nextTick();
    expect(service.state).toMatchObject({ step: 'email', email: null });
    expect(form.email.value).toBe('');
    expect(form.code.value).toBe('');
    expect(ticks).toHaveLength(0);
  });
});
