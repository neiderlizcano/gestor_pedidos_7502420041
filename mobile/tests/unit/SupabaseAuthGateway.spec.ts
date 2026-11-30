import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { SupabaseAuthGateway, toDomainSession, type SupabaseAuthApi } from '../../src/adapters/supabase/SupabaseAuthGateway';
import { toAuthError } from '../../src/adapters/supabase/supabase-errors';
import { AuthError } from '../../src/domain/exceptions/AuthError';

const sdkSession = {
  access_token: 'jwt-secreto',
  refresh_token: 'refresh-secreto',
  expires_at: 1_700_000_000,
  user: { id: 'u1', email: 'u1@test.co' },
} as unknown as Session;

function fakeAuth(overrides: Partial<Record<keyof SupabaseAuthApi, unknown>> = {}) {
  let callback: ((event: string, session: Session | null) => void) | null = null;
  const unsubscribe = vi.fn();
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: sdkSession }, error: null })),
    refreshSession: vi.fn(async () => ({ data: { session: sdkSession, user: sdkSession.user }, error: null })),
    signInWithPassword: vi.fn(async () => ({ data: { session: sdkSession, user: sdkSession.user }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    onAuthStateChange: vi.fn((cb: typeof callback) => {
      callback = cb;
      return { data: { subscription: { unsubscribe } } };
    }),
    ...overrides,
  };
  return { auth: auth as unknown as SupabaseAuthApi, raw: auth, emit: (e: string, s: Session | null) => callback?.(e, s), unsubscribe };
}

const apiError = (status: number, code?: string, message = 'error') => new AuthApiError(message, status, code);

describe('SupabaseAuthGateway', () => {
  it('expone solo usuario y vencimiento, nunca los tokens', async () => {
    const { auth } = fakeAuth();
    const session = await new SupabaseAuthGateway(auth).currentSession();
    expect(session).toEqual({ user: { id: 'u1', email: 'u1@test.co' }, expiresAt: 1_700_000_000_000 });
    expect(JSON.stringify(session)).not.toContain('secreto');
  });

  it('trata un refresh token rechazado como sesión inexistente', async () => {
    const { auth } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: null }, error: apiError(400, 'refresh_token_not_found') })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession()).resolves.toBeNull();
  });

  it('propaga un fallo de red al recuperar la sesión', async () => {
    const { auth } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: null }, error: new AuthRetryableFetchError('offline', 0) })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession()).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('propaga errores del almacenamiento seguro sin envolverlos', async () => {
    const { auth } = fakeAuth({ getSession: vi.fn(async () => Promise.reject(new AuthError('STORAGE'))) });
    await expect(new SupabaseAuthGateway(auth).currentSession()).rejects.toMatchObject({ code: 'STORAGE' });
  });

  it('inicia sesión con correo y contraseña', async () => {
    const { auth, raw } = fakeAuth();
    const session = await new SupabaseAuthGateway(auth).signInWithPassword('u1@test.co', 'clave');
    expect(raw.signInWithPassword).toHaveBeenCalledWith({ email: 'u1@test.co', password: 'clave' });
    expect(session.user.id).toBe('u1');
  });

  it('error null del SDK no se toma como revocación confirmada', async () => {
    const { auth, raw } = fakeAuth();
    await expect(new SupabaseAuthGateway(auth).signOut()).resolves.toBe('unconfirmed');
    expect(raw.signOut).toHaveBeenCalledWith({ scope: 'local' });
    // Una sola petición de cierre: no se repite la revocación para averiguar el resultado
    expect(raw.signOut).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['sin red', new AuthRetryableFetchError('offline', 0)],
    ['HTTP 429', apiError(429, 'over_request_rate_limit')],
    ['HTTP 500', apiError(500, 'unexpected_failure')],
  ])('un error remoto (%s) es "no confirmado", no STORAGE', async (_name, error) => {
    const { auth } = fakeAuth({ signOut: vi.fn(async () => ({ error })) });
    await expect(new SupabaseAuthGateway(auth).signOut()).resolves.toBe('unconfirmed');
  });

  it('sin sesión previa no hay revocación que pedir', async () => {
    const { auth } = fakeAuth({ getSession: vi.fn(async () => ({ data: { session: null }, error: null })) });
    await expect(new SupabaseAuthGateway(auth).signOut()).resolves.toBe('notRequired');
  });

  it('los eventos solo avisan: no entregan la sesión e ignoran la inicial', () => {
    const { auth, emit, unsubscribe } = fakeAuth();
    const listener = vi.fn();
    const stop = new SupabaseAuthGateway(auth).onSessionChange(listener);
    emit('INITIAL_SESSION', sdkSession);
    emit('TOKEN_REFRESHED', sdkSession);
    emit('SIGNED_OUT', null);
    expect(listener.mock.calls).toEqual([[], []]);
    stop();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('propaga STORAGE cuando el SDK no pudo borrar la sesión', async () => {
    const { auth } = fakeAuth({ signOut: vi.fn(async () => Promise.reject(new AuthError('STORAGE'))) });
    await expect(new SupabaseAuthGateway(auth).signOut()).rejects.toMatchObject({ code: 'STORAGE' });
  });
});

describe('toAuthError', () => {
  it.each([
    [apiError(400, 'invalid_credentials'), 'INVALID_CREDENTIALS'],
    [apiError(400, undefined, 'Invalid login credentials'), 'INVALID_CREDENTIALS'],
    [apiError(400, 'email_not_confirmed'), 'EMAIL_NOT_CONFIRMED'],
    [apiError(429, 'over_request_rate_limit'), 'RATE_LIMITED'],
    [apiError(429), 'RATE_LIMITED'],
    [apiError(403, 'session_expired'), 'SESSION_EXPIRED'],
    [new AuthSessionMissingError(), 'SESSION_EXPIRED'],
    [Object.assign(new AuthSessionMissingError(), { name: 'AuthRefreshDiscardedError' }), 'SESSION_EXPIRED'],
    [new AuthRetryableFetchError('offline', 0), 'NETWORK'],
    [apiError(500, 'unexpected_failure'), 'UNKNOWN'],
    [new TypeError('x'), 'UNKNOWN'],
  ])('%s → %s', (error, code) => {
    expect(toAuthError(error).code).toBe(code);
  });

  it('no copia el mensaje original del servidor', () => {
    const mapped = toAuthError(apiError(400, 'invalid_credentials', 'detalle con usuario@correo.co'));
    expect(mapped.message).not.toContain('usuario@correo.co');
  });
});

describe('SupabaseAuthGateway: vencimiento de la sesión', () => {
  const withExpiry = (expires_at: unknown) => ({ ...sdkSession, expires_at }) as unknown as Session;

  it.each([
    ['ausente (null)', null],
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['texto', '1700000000'],
    ['cero', 0],
    ['desborda al pasar a ms', 1e306],
  ])('un vencimiento %s se trata como no verificable (null), nunca como permanente', (_name, value) => {
    expect(toDomainSession(withExpiry(value))?.expiresAt).toBeNull();
  });

  it('un vencimiento finito se convierte a milisegundos', () => {
    expect(toDomainSession(withExpiry(1_700_000_000))?.expiresAt).toBe(1_700_000_000_000);
  });

  it('un número negativo o pasado es comprobable y está vencido: lo renueva el SDK, no una renovación forzada', () => {
    expect(toDomainSession(withExpiry(-5))?.expiresAt).toBe(-5_000);
    expect(toDomainSession(withExpiry(1))?.expiresAt).toBe(1_000);
  });

  it('con vencimiento válido no pide renovaciones', async () => {
    const { auth, raw } = fakeAuth();
    await new SupabaseAuthGateway(auth).currentSession();
    expect(raw.refreshSession).not.toHaveBeenCalled();
  });

  it('sin permiso de quien llama no fuerza ninguna renovación (p. ej. tras un aviso del SDK)', async () => {
    const { auth, raw } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: withExpiry(null) }, error: null })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession()).resolves.toMatchObject({ expiresAt: null });
    expect(raw.refreshSession).not.toHaveBeenCalled();
  });

  it('sin vencimiento comprobable y con permiso pide una única renovación al SDK y devuelve la renovada', async () => {
    const renewed = withExpiry(1_800_000_000);
    const { auth, raw } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: withExpiry(null) }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: renewed, user: renewed.user }, error: null })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession({ forceRefreshIfUnverifiable: true })).resolves.toEqual({
      user: { id: 'u1', email: 'u1@test.co' },
      expiresAt: 1_800_000_000_000,
    });
    expect(raw.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('si la renovación falla por red, se informa NETWORK (el SDK conserva el refresh token)', async () => {
    const { auth, raw } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: withExpiry(Number.POSITIVE_INFINITY) }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: null, user: null }, error: new AuthRetryableFetchError('offline', 0) })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession({ forceRefreshIfUnverifiable: true })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(raw.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('si el servidor rechaza la renovación, no hay sesión', async () => {
    const { auth } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: withExpiry(null) }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: null, user: null }, error: apiError(400, 'refresh_token_not_found') })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession({ forceRefreshIfUnverifiable: true })).resolves.toBeNull();
  });

  it('si la renovada tampoco trae vencimiento válido, sigue sin ser verificable', async () => {
    const { auth } = fakeAuth({
      getSession: vi.fn(async () => ({ data: { session: withExpiry(null) }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: withExpiry(null), user: sdkSession.user }, error: null })),
    });
    await expect(new SupabaseAuthGateway(auth).currentSession({ forceRefreshIfUnverifiable: true })).resolves.toMatchObject({ expiresAt: null });
  });
});
