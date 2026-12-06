import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import type { AuthUseCases, SessionStateListener } from '../../src/application/ports/in/auth-use-cases';
import { AuthError, type AuthErrorCode } from '../../src/domain/exceptions/AuthError';
import type { AuthSession, SessionState, SignOutResult, SignUpResult } from '../../src/domain/model/AuthSession';
import {
  authErrorMessage, SIGN_OUT_FAILED_MESSAGE, signOutNotice, unavailableNotice,
} from '../../src/presentation/auth/auth-messages';
import {
  PASSWORD_MAX_LENGTH, useLoginForm, useRegisterForm, useSignOut, validateConfirmation, validateEmail,
  validateNewPassword,
} from '../../src/presentation/auth/forms';
import { setNotice, takeNotice, useNoticeConsumer } from '../../src/presentation/auth/notices';
import { useSessionAccess, useSessionState, waitForSettled } from '../../src/presentation/auth/session-state';

// Vencimiento lejano: una sesión vigente (sin vencimiento comprobable no daría acceso)
const session: AuthSession = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt: 4_102_444_800_000 };

// Casos de uso falsos: estado controlable y operaciones espiables
function fakeAuth(initial: SessionState = { status: 'signedOut' }) {
  let state = initial;
  const listeners = new Set<SessionStateListener>();
  const emit = (next: SessionState) => {
    state = next;
    listeners.forEach((listener) => listener(next));
  };
  const auth = {
    get state() {
      return state;
    },
    initialize: vi.fn(async () => state),
    revalidate: vi.fn(async () => state),
    recover: vi.fn(async () => state),
    signIn: vi.fn(async (): Promise<SessionState> => {
      emit({ status: 'signedIn', session });
      return state;
    }),
    signUp: vi.fn(async (email: string): Promise<SignUpResult> => ({ status: 'confirmationRequired', email })),
    signOut: vi.fn(async (): Promise<SignOutResult> => ({ localSession: 'closedAndVerified', remoteSignOut: 'unconfirmed' })),
    closeSessionsOf: vi.fn(async (_userId: string): Promise<void> => undefined),
    subscribe(listener: SessionStateListener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  } satisfies AuthUseCases;
  return { auth, emit, listeners };
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
};

describe('validaciones', () => {
  it.each(['', '   ', 'sin-arroba', 'a@b', 'a b@c.co', `${'a'.repeat(250)}@x.co`])('rechaza el correo %j', (value) => {
    expect(validateEmail(value)).not.toBeNull();
  });

  it('acepta un correo válido con espacios alrededor', () => {
    expect(validateEmail('  nombre@dominio.co ')).toBeNull();
  });

  it('valida la contraseña nueva: longitud mínima, máxima y espacios', () => {
    expect(validateNewPassword('')).toMatch(/Escribe/);
    expect(validateNewPassword('1234567')).toMatch(/al menos 8/);
    expect(validateNewPassword('a'.repeat(PASSWORD_MAX_LENGTH + 1))).toMatch(/como máximo/);
    expect(validateNewPassword(' clave-segura')).toMatch(/espacios/);
    expect(validateNewPassword('clave-segura')).toBeNull();
  });

  it('valida la confirmación', () => {
    expect(validateConfirmation('clave-segura', '')).toMatch(/Repite/);
    expect(validateConfirmation('clave-segura', 'otra')).toMatch(/no coinciden/);
    expect(validateConfirmation('clave-segura', 'clave-segura')).toBeNull();
  });
});

describe('useLoginForm', () => {
  it('no envía con campos inválidos y muestra los errores al intentarlo', async () => {
    const { auth } = fakeAuth();
    const form = useLoginForm(auth);
    expect(form.visibleErrors.value.email).toBeNull();
    expect(await form.submit()).toBe(false);
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(form.visibleErrors.value.email).toMatch(/correo/);
    expect(form.visibleErrors.value.password).toMatch(/contraseña/);
  });

  it('muestra el error de un campo al salir de él', () => {
    const { auth } = fakeAuth();
    const form = useLoginForm(auth);
    form.touched.email = true;
    expect(form.visibleErrors.value.email).not.toBeNull();
    expect(form.visibleErrors.value.password).toBeNull();
  });

  it('envía el correo sin espacios, indica la carga y limpia la contraseña', async () => {
    const { auth } = fakeAuth();
    const pending = deferred<SessionState>();
    auth.signIn.mockReturnValueOnce(pending.promise);
    const form = useLoginForm(auth);
    form.email.value = '  u1@test.co ';
    form.password.value = 'secreta';

    const result = form.submit();
    expect(form.submitting.value).toBe(true);
    // Un segundo envío mientras carga se ignora
    expect(await form.submit()).toBe(false);
    pending.resolve({ status: 'signedIn', session });
    expect(await result).toBe(true);
    expect(auth.signIn).toHaveBeenCalledTimes(1);
    expect(auth.signIn).toHaveBeenCalledWith('u1@test.co', 'secreta');
    expect(form.submitting.value).toBe(false);
    expect(form.password.value).toBe('');
  });

  it.each<[AuthErrorCode, RegExp]>([
    ['INVALID_CREDENTIALS', /incorrectos/],
    ['EMAIL_NOT_CONFIRMED', /Confirma tu correo/],
    ['NETWORK', /conexión/],
    ['RATE_LIMITED', /Demasiados intentos/],
    ['MISCONFIGURED', /no está configurada/],
  ])('muestra un mensaje claro para %s', async (code, message) => {
    const { auth } = fakeAuth();
    auth.signIn.mockRejectedValueOnce(new AuthError(code));
    const form = useLoginForm(auth);
    form.email.value = 'u1@test.co';
    form.password.value = 'secreta';
    expect(await form.submit()).toBe(false);
    expect(form.errorMessage.value).toMatch(message);
    // Solo con credenciales incorrectas se limpia la contraseña
    expect(form.password.value).toBe(code === 'INVALID_CREDENTIALS' ? '' : 'secreta');
  });
});

describe('useRegisterForm', () => {
  function filled(auth: AuthUseCases) {
    const form = useRegisterForm(auth);
    form.email.value = 'nuevo@test.co';
    form.password.value = 'clave-segura';
    form.confirmation.value = 'clave-segura';
    return form;
  }

  it('exige contraseñas válidas y coincidentes antes de enviar', async () => {
    const { auth } = fakeAuth();
    const form = filled(auth);
    form.confirmation.value = 'otra-clave';
    expect(await form.submit()).toBe(false);
    expect(form.visibleErrors.value.confirmation).toMatch(/no coinciden/);
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('registro pendiente de confirmación: guarda el correo y limpia contraseñas', async () => {
    const { auth } = fakeAuth();
    const form = filled(auth);
    expect(await form.submit()).toBe(true);
    expect(form.pendingEmail.value).toBe('nuevo@test.co');
    expect(form.password.value).toBe('');
    expect(form.confirmation.value).toBe('');

    form.reset();
    expect(form.pendingEmail.value).toBeNull();
  });

  it('registro con sesión inmediata: no muestra el aviso de confirmación', async () => {
    const { auth } = fakeAuth();
    auth.signUp.mockResolvedValueOnce({ status: 'signedIn', session });
    const form = filled(auth);
    expect(await form.submit()).toBe(true);
    expect(form.pendingEmail.value).toBeNull();
  });

  it.each<[AuthErrorCode, RegExp]>([
    ['WEAK_PASSWORD', /débil/],
    ['TIMEOUT', /tardó demasiado/],
    ['SIGNUP_DISABLED', /no está disponible/],
    ['NETWORK', /conexión/],
  ])('muestra el error de registro %s', async (code, message) => {
    const { auth } = fakeAuth();
    auth.signUp.mockRejectedValueOnce(new AuthError(code));
    const form = filled(auth);
    expect(await form.submit()).toBe(false);
    expect(form.errorMessage.value).toMatch(message);
  });
});

describe('useSignOut', () => {
  it('con revocación remota no confirmada deja un aviso honesto para el login', async () => {
    const { auth } = fakeAuth({ status: 'signedIn', session });
    const { signOut, errorMessage } = useSignOut(auth);
    expect(await signOut()).toBe(true);
    expect(errorMessage.value).toBeNull();
    expect(takeNotice()).toMatch(/No se pudo confirmar el cierre en el servidor/);
    // El aviso se lee una sola vez
    expect(takeNotice()).toBeNull();
  });

  it('si falla el borrado local dice que el cierre no pudo confirmarse, también en el login', async () => {
    const { auth } = fakeAuth({ status: 'signedIn', session });
    auth.signOut.mockRejectedValueOnce(new AuthError('STORAGE'));
    const { signOut, errorMessage } = useSignOut(auth);
    expect(await signOut()).toBe(false);
    expect(errorMessage.value).toBe(SIGN_OUT_FAILED_MESSAGE);
    // Preciso: el cierre no se completó con seguridad; no afirma que algo se haya borrado
    expect(SIGN_OUT_FAILED_MESSAGE).toMatch(/no pudo completarse con seguridad.*Vuelve a intentarlo/);
    expect(SIGN_OUT_FAILED_MESSAGE).not.toMatch(/no se restaurará|eliminad|borrad/);
    // El estado pasa a no disponible y la vista irá al login: el aviso lo acompaña
    expect(takeNotice()).toBe(SIGN_OUT_FAILED_MESSAGE);
    expect(takeNotice()).toBeNull();
  });

  it('si el cierre agota el plazo, tampoco se presenta como cerrado', async () => {
    const { auth } = fakeAuth({ status: 'signedIn', session });
    auth.signOut.mockRejectedValueOnce(new AuthError('TIMEOUT'));
    const { signOut, errorMessage } = useSignOut(auth);
    expect(await signOut()).toBe(false);
    expect(errorMessage.value).toMatch(/no se pudo confirmar/);
    expect(takeNotice()).toMatch(/no se pudo confirmar/);
  });
});

describe('mensajes', () => {
  it('distingue cierre confirmado y no confirmado', () => {
    expect(signOutNotice('confirmed')).toBe('Cerraste sesión.');
    expect(signOutNotice('notRequired')).toBe('Cerraste sesión.');
    expect(signOutNotice('unconfirmed')).toMatch(/este dispositivo/);
  });

  it('ofrece reintentar salvo cuando falta configuración', () => {
    expect(unavailableNotice('NETWORK').canRetry).toBe(true);
    // Sin prometer que se borró nada: el cierre no pudo completarse y se puede reintentar
    expect(unavailableNotice('STORAGE').message).toMatch(/no pudo completarse con seguridad/);
    expect(unavailableNotice('STORAGE').message).not.toMatch(/no se restaurará|eliminad|borrad/);
    expect(unavailableNotice('STORAGE').canRetry).toBe(true);
    expect(unavailableNotice('MISCONFIGURED').canRetry).toBe(false);
  });

  it('un error desconocido tiene un mensaje genérico', () => {
    expect(authErrorMessage(new Error('detalle interno'))).toMatch(/inesperado/);
  });
});

describe('estado de sesión reactivo', () => {
  it('waitForSettled espera a que termine la inicialización', async () => {
    const { auth, emit, listeners } = fakeAuth({ status: 'initializing' });
    let settled: SessionState | null = null;
    void waitForSettled(auth).then((state) => (settled = state));
    await Promise.resolve();
    expect(settled).toBeNull();

    emit({ status: 'signedOut' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toEqual({ status: 'signedOut' });
    // Se desuscribe al terminar
    expect(listeners.size).toBe(0);
  });

  it('waitForSettled también espera a que termine un cierre de sesión', async () => {
    const { auth, emit } = fakeAuth({ status: 'signingOut' });
    let settled: SessionState | null = null;
    void waitForSettled(auth).then((state) => (settled = state));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBeNull();
    emit({ status: 'signedOut' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toEqual({ status: 'signedOut' });
  });

  it('waitForSettled responde al instante si ya terminó', async () => {
    const { auth } = fakeAuth({ status: 'signedIn', session });
    await expect(waitForSettled(auth)).resolves.toMatchObject({ status: 'signedIn' });
  });

  it('useSessionState sigue los cambios y se desuscribe al cerrar el ámbito', () => {
    const { auth, emit, listeners } = fakeAuth();
    const scope = effectScope();
    const state = scope.run(() => useSessionState(auth))!;
    emit({ status: 'signedIn', session });
    expect(state.value.status).toBe('signedIn');
    scope.stop();
    expect(listeners.size).toBe(0);
  });
});

describe('acceso a contenido privado según el reloj', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('al vencer el token deja de ser utilizable aunque el servicio aún no haya cambiado', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    const expiring: AuthSession = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt: now + 500 };
    const { auth } = fakeAuth({ status: 'signedIn', session: expiring });
    const scope = effectScope();
    const access = scope.run(() => useSessionAccess(auth))!;
    expect(access.usable.value).toBe(true);
    expect(access.pending.value).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    expect(access.usable.value).toBe(false);
    expect(access.pending.value).toBe(true);
    scope.stop();
  });

  it('al empezar el cierre de sesión el contenido privado se oculta en el acto', () => {
    const { auth, emit } = fakeAuth({ status: 'signedIn', session });
    const scope = effectScope();
    const access = scope.run(() => useSessionAccess(auth))!;
    expect(access.usable.value).toBe(true);
    emit({ status: 'signingOut' });
    expect(access.usable.value).toBe(false);
    expect(access.pending.value).toBe(true);
    expect(access.signingOut.value).toBe(true);
    scope.stop();
  });

  it.each([
    ['null', null],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('una sesión con vencimiento %s no da acceso ni programa temporizadores', (_name, expiresAt) => {
    vi.useFakeTimers();
    const odd: AuthSession = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt };
    const { auth } = fakeAuth({ status: 'signedIn', session: odd });
    const scope = effectScope();
    const access = scope.run(() => useSessionAccess(auth))!;
    expect(access.usable.value).toBe(false);
    expect(access.pending.value).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    scope.stop();
  });

  it('durante la renovación no hay acceso y se indica espera', () => {
    const { auth } = fakeAuth({ status: 'refreshing' });
    const scope = effectScope();
    const access = scope.run(() => useSessionAccess(auth))!;
    expect(access.usable.value).toBe(false);
    expect(access.pending.value).toBe(true);
    scope.stop();
  });
});

describe('consumidor de avisos (vistas reutilizadas)', () => {
  it('muestra el aviso que llega con la vista activa y lo descarta al salir', () => {
    const scope = effectScope();
    const consumer = scope.run(() => useNoticeConsumer())!;
    consumer.enter();
    setNotice('Cerraste sesión.');
    expect(consumer.notice.value).toBe('Cerraste sesión.');
    expect(consumer.tone.value).toBe('info');
    consumer.leave();
    expect(consumer.notice.value).toBeNull();

    // Con la vista inactiva el aviso espera a la próxima entrada
    setNotice('Otro aviso', 'warning');
    expect(consumer.notice.value).toBeNull();
    consumer.enter();
    expect(consumer.notice.value).toBe('Otro aviso');
    expect(consumer.tone.value).toBe('warning');
    scope.stop();
  });
});
