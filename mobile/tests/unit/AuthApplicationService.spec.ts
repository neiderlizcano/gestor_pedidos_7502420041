import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import type { AuthSession, RemoteSignOut, SessionState } from '../../src/domain/model/AuthSession';
import type { AuthGateway, SessionChangeListener } from '../../src/domain/ports/out/AuthGateway';

// Vencimiento lejano por defecto: las sesiones de estas pruebas siguen vigentes
const FUTURE = 4_102_444_800_000;
const session = (id: string, expiresAt = FUTURE): AuthSession => ({ user: { id, email: `${id}@test.co` }, expiresAt });

// Pasarela falsa cuyo "almacenamiento" es la propiedad stored
class FakeGateway implements AuthGateway {
  stored: AuthSession | null = null;
  listener: SessionChangeListener | null = null;
  currentSession = vi.fn(async (): Promise<AuthSession | null> => this.stored);
  signInWithPassword = vi.fn(async (email: string): Promise<AuthSession> => {
    this.stored = session(email.split('@')[0]);
    return this.stored;
  });
  // Por defecto el proyecto exige confirmar el correo: sin sesión
  signUp = vi.fn(async (): Promise<AuthSession | null> => null);
  signOut = vi.fn(async (): Promise<RemoteSignOut> => {
    this.stored = null;
    return 'confirmed';
  });
  onSessionChange(listener: SessionChangeListener) {
    this.listener = listener;
    return () => {
      this.listener = null;
    };
  }
}

describe('AuthApplicationService: registro', () => {
  it('registro con confirmación por correo: no abre sesión', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signUp('nuevo@test.co', 'clave-segura')).resolves.toEqual({
      status: 'confirmationRequired',
      email: 'nuevo@test.co',
    });
    expect(service.state.status).toBe('signedOut');
  });

  it('registro con sesión inmediata: confirma lo guardado y abre sesión', async () => {
    const gateway = new FakeGateway();
    gateway.signUp.mockImplementation(async () => {
      gateway.stored = session('nuevo');
      return gateway.stored;
    });
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signUp('nuevo@test.co', 'clave-segura')).resolves.toEqual({
      status: 'signedIn',
      session: session('nuevo'),
    });
    expect(service.state).toEqual({ status: 'signedIn', session: session('nuevo') });
  });

  it('registro con sesión que no quedó guardada: STORAGE y bloqueo', async () => {
    const gateway = new FakeGateway();
    gateway.signUp.mockResolvedValue(session('nuevo'));
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signUp('nuevo@test.co', 'clave-segura')).rejects.toMatchObject({ code: 'STORAGE' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
  });

  it('no permite registrarse con una sesión abierta', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    await expect(service.signUp('b@test.co', 'clave-segura')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(gateway.signUp).not.toHaveBeenCalled();
  });

  it('propaga los errores de registro del proveedor', async () => {
    const gateway = new FakeGateway();
    gateway.signUp.mockRejectedValue(new AuthError('WEAK_PASSWORD'));
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signUp('a@test.co', 'corta123')).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    expect(service.state.status).toBe('signedOut');
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
};

describe('AuthApplicationService', () => {
  it('arranca en initializing y recupera la sesión guardada', async () => {
    const gateway = new FakeGateway();
    gateway.stored = session('a');
    const service = new AuthApplicationService(gateway);
    expect(service.state.status).toBe('initializing');
    expect(await service.initialize()).toEqual({ status: 'signedIn', session: session('a') });
  });

  it('sin red queda no disponible y permite reintentar', async () => {
    const gateway = new FakeGateway();
    gateway.currentSession.mockRejectedValueOnce(new AuthError('NETWORK'));
    const service = new AuthApplicationService(gateway);
    await expect(service.initialize()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'NETWORK' });
    gateway.stored = session('a');
    await expect(service.initialize()).resolves.toMatchObject({ status: 'signedIn' });
  });

  it('sin configuración queda no disponible con MISCONFIGURED', async () => {
    const gateway = new FakeGateway();
    gateway.currentSession.mockRejectedValue(new AuthError('MISCONFIGURED'));
    const service = new AuthApplicationService(gateway);
    await expect(service.initialize()).rejects.toMatchObject({ code: 'MISCONFIGURED' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'MISCONFIGURED' });
  });

  it('inicia y cierra sesión notificando a los suscriptores', async () => {
    const service = new AuthApplicationService(new FakeGateway());
    const seen: SessionState['status'][] = [];
    service.subscribe((state) => seen.push(state.status));
    await service.initialize();
    await service.signIn('a@test.co', 'secreta');
    await service.signOut();
    expect(seen).toEqual(['initializing', 'signedOut', 'signedIn', 'signingOut', 'signedOut']);
  });

  it('ejecuta las operaciones de una en una', async () => {
    const gateway = new FakeGateway();
    let active = 0;
    let maxActive = 0;
    gateway.signInWithPassword.mockImplementation(async (email: string) => {
      maxActive = Math.max(maxActive, ++active);
      await settle();
      active -= 1;
      gateway.stored = session(email.split('@')[0]);
      return gateway.stored;
    });
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await Promise.allSettled([service.signIn('a@test.co', 'x'), service.signOut(), service.signIn('b@test.co', 'x')]);
    expect(maxActive).toBe(1);
    expect(service.state).toEqual({ status: 'signedIn', session: session('b') });
  });

  it('rechaza entrar con otra cuenta sin cerrar la actual', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    await expect(service.signIn('b@test.co', 'x')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(gateway.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it('propaga credenciales inválidas sin cambiar el estado', async () => {
    const gateway = new FakeGateway();
    gateway.signInWithPassword.mockRejectedValue(new AuthError('INVALID_CREDENTIALS'));
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signIn('a@test.co', 'mala')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(service.state.status).toBe('signedOut');
  });

  it('no confirma el login si lo guardado no coincide', async () => {
    const gateway = new FakeGateway();
    gateway.signInWithPassword.mockResolvedValue(session('a'));
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signIn('a@test.co', 'x')).rejects.toMatchObject({ code: 'STORAGE' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
  });

  it('no confirma el logout si la sesión sigue guardada', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    // La pasarela dice que cerró, pero la sesión sigue guardada
    gateway.signOut.mockResolvedValueOnce('confirmed');
    await expect(service.signOut()).rejects.toMatchObject({ code: 'STORAGE' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
  });

  it('tras un logout fallido, inicializar reintenta la invalidación en vez de restaurar', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    gateway.signOut.mockRejectedValueOnce(new AuthError('STORAGE'));
    await expect(service.signOut()).rejects.toMatchObject({ code: 'STORAGE' });

    gateway.signOut.mockRejectedValueOnce(new AuthError('STORAGE'));
    await service.initialize();
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });

    await service.initialize();
    expect(service.state.status).toBe('signedOut');
  });

  it('los avisos del proveedor se resuelven leyendo lo guardado', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    gateway.stored = session('a', FUTURE + 2000);
    gateway.listener?.();
    await settle();
    expect(service.state).toEqual({ status: 'signedIn', session: session('a', FUTURE + 2000) });
    gateway.stored = null;
    gateway.listener?.();
    await settle();
    expect(service.state.status).toBe('signedOut');
  });

  it('no repite notificaciones si el estado no cambia y permite desuscribirse', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);
    await service.initialize();
    gateway.listener?.();
    await settle();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    gateway.stored = session('a');
    gateway.listener?.();
    await settle();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('AuthApplicationService: resultado del cierre', () => {
  it('devuelve "sesión local cerrada; revocación remota no confirmada" sin bloquear', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    gateway.signOut.mockImplementationOnce(async () => {
      gateway.stored = null;
      return 'unconfirmed';
    });
    await expect(service.signOut()).resolves.toEqual({ localSession: 'closedAndVerified', remoteSignOut: 'unconfirmed' });
    expect(service.state.status).toBe('signedOut');
  });
});

describe('AuthApplicationService: vencimiento y plazos (temporizadores simulados)', () => {
  const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);

  afterEach(() => {
    vi.useRealTimers();
  });

  it('al vencer el token revalida sola, oculta lo privado mientras tanto y aplica la renovación', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const gateway = new FakeGateway();
    gateway.signInWithPassword.mockImplementation(async () => {
      gateway.stored = session('a', NOW + 1_000);
      return gateway.stored;
    });
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');

    const renewed = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(renewed.promise);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(service.state.status).toBe('refreshing');

    renewed.resolve(session('a', NOW + 3_601_000));
    await vi.advanceTimersByTimeAsync(0);
    expect(service.state).toEqual({ status: 'signedIn', session: session('a', NOW + 3_601_000) });
  });

  it('una sesión guardada aún vencida no se presenta como vigente ni se borra', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const gateway = new FakeGateway();
    gateway.stored = session('a', NOW - 1);
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    expect(service.state).toEqual({ status: 'unavailable', reason: 'SESSION_EXPIRED' });
    expect(gateway.signOut).not.toHaveBeenCalled();
  });

  it('una operación que no termina: TIMEOUT recuperable para quien llama, sin reintentos', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const hung = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(hung.promise);
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });

    const start = service.initialize();
    const outcome = start.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toMatchObject({ code: 'TIMEOUT' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(gateway.currentSession).toHaveBeenCalledTimes(1);

    // El resultado tardío de una operación vencida no concede acceso ni se repite solo
    gateway.stored = session('a');
    hung.resolve(gateway.stored);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(gateway.currentSession).toHaveBeenCalledTimes(1);

    // Una revalidación automática (volver al primer plano) no restablece el acceso
    await service.revalidate();
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    // Recuperación: el «Reintentar» explícito lee lo guardado (la sesión no se perdió)
    await expect(service.recover()).resolves.toEqual({ status: 'signedIn', session: session('a') });
  });

  it('tras un TIMEOUT la cola espera a la operación real: un login no se cruza con ella', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const hung = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(hung.promise);
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });

    void service.initialize().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    const login = service.signIn('a@test.co', 'x');
    await vi.advanceTimersByTimeAsync(10);
    expect(gateway.signInWithPassword).not.toHaveBeenCalled();

    hung.resolve(null);
    await vi.advanceTimersByTimeAsync(0);
    await expect(login).resolves.toMatchObject({ status: 'signedIn' });
    expect(gateway.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it('un cierre que agota el plazo no deja restaurar la sesión anterior', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });
    await service.initialize();
    await service.signIn('a@test.co', 'x');

    const hung = deferred<RemoteSignOut>();
    gateway.signOut.mockReturnValueOnce(hung.promise);
    const outcome = service.signOut().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toMatchObject({ code: 'TIMEOUT' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
  });
  it('una operación que vence en espera se cancela: nunca se ejecuta aunque la cola se libere', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const hung = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(hung.promise);
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });

    const start = service.initialize().catch((error: unknown) => error);
    const login = service.signIn('a@test.co', 'x').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    // La que estaba en curso se abandona; la que esperaba se cancela (mensajes distintos)
    expect(await start).toMatchObject({ code: 'TIMEOUT', message: expect.not.stringMatching(/no se ejecutó/) });
    expect(await login).toMatchObject({ code: 'TIMEOUT', message: expect.stringMatching(/no se ejecutó/) });

    hung.resolve(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(gateway.signInWithPassword).not.toHaveBeenCalled();

    // Recuperación: un login nuevo sí se ejecuta
    await expect(service.signIn('a@test.co', 'x')).resolves.toMatchObject({ status: 'signedIn' });
    expect(gateway.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it('un login en curso que vence: la sesión que llega tarde se descarta y nunca se publica', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });
    await service.initialize();
    const late = deferred<AuthSession>();
    gateway.signInWithPassword.mockImplementationOnce(async () => {
      gateway.stored = await late.promise;
      return gateway.stored;
    });
    const seen: SessionState['status'][] = [];
    service.subscribe((state) => seen.push(state.status));

    const login = service.signIn('a@test.co', 'x').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await login).toMatchObject({ code: 'TIMEOUT' });

    // La respuesta llega después del plazo y el SDK la guarda: se borra en lugar de adoptarla
    late.resolve(session('a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(gateway.signOut).toHaveBeenCalledTimes(1);
    expect(gateway.stored).toBeNull();
    expect(seen).not.toContain('signedIn');
    expect(service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
  });

  it('si la sesión tardía no se puede borrar, queda bloqueada hasta invalidarla', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });
    await service.initialize();
    const late = deferred<AuthSession>();
    gateway.signInWithPassword.mockImplementationOnce(async () => {
      gateway.stored = await late.promise;
      return gateway.stored;
    });
    gateway.signOut.mockRejectedValueOnce(new AuthError('STORAGE'));

    const login = service.signIn('a@test.co', 'x').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await login).toMatchObject({ code: 'TIMEOUT' });
    late.resolve(session('a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });

    // Reintentar invalida; no restaura la sesión que llegó tarde
    await service.revalidate();
    expect(service.state.status).toBe('signedOut');
    expect(gateway.stored).toBeNull();
  });

  it('un cierre que vence en espera conserva la intención: al reintentar se invalida, no se restaura', async () => {
    vi.useFakeTimers();
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway, { operationTimeoutMs: 1_000 });
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    const seen: SessionState['status'][] = [];
    service.subscribe((state) => seen.push(state.status));

    const hung = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(hung.promise);
    void service.revalidate().catch(() => undefined);
    // Precondición: la revalidación ya está leyendo (retenida) cuando se pide el cierre
    await vi.advanceTimersByTimeAsync(0);
    const closing = service.signOut().catch((error: unknown) => error);
    expect(service.state.status).toBe('signingOut');

    await vi.advanceTimersByTimeAsync(1_000);
    expect(await closing).toMatchObject({ code: 'TIMEOUT' });
    // La lectura retenida termina tarde con la sesión: no vuelve a mostrarse
    hung.resolve(session('a'));
    await vi.advanceTimersByTimeAsync(0);
    expect(gateway.signOut).not.toHaveBeenCalled();
    expect(seen.slice(seen.indexOf('signingOut'))).not.toContain('signedIn');

    await service.revalidate();
    expect(gateway.signOut).toHaveBeenCalledTimes(1);
    expect(service.state.status).toBe('signedOut');
  });
});

describe('AuthApplicationService: barrera de cierre de sesión', () => {
  it('oculta lo privado en el acto y ninguna respuesta tardía lo vuelve a mostrar', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    const seen: SessionState['status'][] = [];
    service.subscribe((state) => seen.push(state.status));

    // Una lectura en curso (p. ej. tras un aviso del SDK) devolverá la sesión tarde
    const late = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(late.promise);
    const reading = service.revalidate();
    // Precondición: la revalidación ya está leyendo (retenida) cuando se pide el cierre
    await settle();
    const remote = deferred<RemoteSignOut>();
    gateway.signOut.mockImplementationOnce(async () => {
      gateway.stored = null;
      return remote.promise;
    });
    const closing = service.signOut();
    expect(service.state.status).toBe('signingOut');

    late.resolve(session('a'));
    await reading;
    await settle();
    // /logout sigue pendiente: el bloqueo se mantiene
    expect(service.state.status).toBe('signingOut');

    remote.resolve('unconfirmed');
    await expect(closing).resolves.toEqual({ localSession: 'closedAndVerified', remoteSignOut: 'unconfirmed' });
    expect(seen).toEqual(['signedIn', 'signingOut', 'signedOut']);
  });

  it('distingue revocación remota no confirmada (cierre válido) de fallo local (STORAGE)', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    gateway.signOut.mockRejectedValueOnce(new AuthError('STORAGE'));
    await expect(service.signOut()).rejects.toMatchObject({ code: 'STORAGE' });
    expect(service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
  });

  it('un login pedido antes que el cierre no reemplaza a la cuenta que se está cerrando', async () => {
    const gateway = new FakeGateway();
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await service.signIn('a@test.co', 'x');
    // Hay una lectura en curso; detrás quedan el login de b y, después, el cierre de a
    const hung = deferred<AuthSession | null>();
    gateway.currentSession.mockReturnValueOnce(hung.promise);
    const reading = service.revalidate();
    const otherLogin = service.signIn('b@test.co', 'x').catch((error: unknown) => error);
    const closing = service.signOut();
    hung.resolve(session('a'));
    await reading;
    // Con el cierre ya pedido y la sesión de a guardada, b no la reemplaza en silencio
    expect(await otherLogin).toMatchObject({ code: 'CONFLICT' });
    expect(gateway.signInWithPassword).toHaveBeenCalledTimes(1);
    await closing;
    expect(service.state.status).toBe('signedOut');
    // Terminado el cierre, b ya puede entrar
    await expect(service.signIn('b@test.co', 'x')).resolves.toMatchObject({ status: 'signedIn' });
  });
});

describe('AuthApplicationService: vencimiento no verificable', () => {
  it.each([
    ['null', null],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['vencido', 1_000],
  ])('una sesión guardada con vencimiento %s no se publica como vigente ni se borra', async (_name, expiresAt) => {
    const gateway = new FakeGateway();
    gateway.stored = { user: { id: 'a', email: 'a@test.co' }, expiresAt };
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    expect(service.state).toEqual({ status: 'unavailable', reason: 'SESSION_EXPIRED' });
    expect(gateway.signOut).not.toHaveBeenCalled();
  });

  it('un login que devuelve una sesión sin vencimiento válido no abre sesión', async () => {
    const gateway = new FakeGateway();
    gateway.signInWithPassword.mockImplementationOnce(async () => {
      gateway.stored = { user: { id: 'a', email: 'a@test.co' }, expiresAt: null };
      return gateway.stored;
    });
    const service = new AuthApplicationService(gateway);
    await service.initialize();
    await expect(service.signIn('a@test.co', 'x')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(service.state.status).not.toBe('signedIn');
  });

  it('una sesión vigente sí se publica', async () => {
    const gateway = new FakeGateway();
    gateway.stored = session('a', Date.now() + 60_000);
    const service = new AuthApplicationService(gateway);
    await expect(service.initialize()).resolves.toMatchObject({ status: 'signedIn' });
  });
});
