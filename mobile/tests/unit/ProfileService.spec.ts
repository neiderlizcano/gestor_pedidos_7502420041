import { describe, expect, it, vi } from 'vitest';
import { SupabaseAccessTokenProvider } from '../../src/adapters/supabase/SupabaseAccessTokenProvider';
import { ProfileService, normalizeProfileData } from '../../src/application/services/ProfileService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import { ProfileError, isUncertainOutcome } from '../../src/domain/exceptions/ProfileError';
import type { SessionState } from '../../src/domain/model/AuthSession';
import type { UserProfile } from '../../src/domain/model/UserProfile';
import type { AccessCredential, ProfileGateway } from '../../src/domain/ports/out/ProfileGateway';

const NOW = 1_800_000_000_000;
const U = '0f8fad5b-d9cb-469f-a165-70867728950e';
const V = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const signedIn = (id: string, expiresAt = NOW + 60_000): SessionState => ({
  status: 'signedIn',
  session: { user: { id, email: `${id.slice(0, 4)}@prueba.test` }, expiresAt },
});
const PROFILE: UserProfile = { id: U, username: 'ana', nombre: 'Ana', email: 'ana@prueba.test' };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(options: { state?: SessionState; credentials?: (AccessCredential | null)[] } = {}) {
  const auth = {
    state: options.state ?? signedIn(U),
    revalidate: vi.fn(async () => auth.state),
    signOut: vi.fn(async () => {
      auth.state = { status: 'signedOut' };
      return { localSession: 'closedAndVerified' as const, remoteSignOut: 'unconfirmed' as const };
    }),
  };
  const queue = options.credentials ?? [{ userId: U, accessToken: 't1' }];
  const tokens = { current: vi.fn(async () => (queue.length > 1 ? queue.shift() : queue[0]) ?? null) };
  const gateway: { [K in keyof ProfileGateway]: ReturnType<typeof vi.fn> } = {
    findOwn: vi.fn(async () => PROFILE),
    create: vi.fn(async () => PROFILE),
    update: vi.fn(async () => PROFILE),
    deleteAccount: vi.fn(async () => undefined),
  };
  const service = new ProfileService(gateway as unknown as ProfileGateway, tokens, auth, () => NOW);
  return { auth, tokens, gateway, service };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof ProfileError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};

describe('ProfileService: casos de uso', () => {
  it('consulta, crea y actualiza con el token de la sesión', async () => {
    const { service, gateway } = setup();
    await expect(service.load()).resolves.toEqual(PROFILE);
    await service.create({ username: 'ana', nombre: 'Ana' });
    await service.update({ username: 'ana', nombre: 'Ana' });
    expect(gateway.findOwn).toHaveBeenCalledWith('t1');
    expect(gateway.create).toHaveBeenCalledWith({ username: 'ana', nombre: 'Ana' }, 't1');
    expect(gateway.update).toHaveBeenCalledWith({ username: 'ana', nombre: 'Ana' }, 't1');
  });

  it('envía los campos sin espacios al inicio ni al final', async () => {
    const { service, gateway } = setup();
    await service.update({ username: '  ana ', nombre: ' Ana  Prueba ' });
    expect(gateway.update).toHaveBeenCalledWith({ username: 'ana', nombre: 'Ana  Prueba' }, 't1');
    expect(normalizeProfileData({ username: ' a ', nombre: 'b ' })).toEqual({ username: 'a', nombre: 'b' });
  });

  it('una cuenta sin perfil devuelve null', async () => {
    const { service, gateway } = setup();
    gateway.findOwn.mockResolvedValueOnce(null);
    await expect(service.load()).resolves.toBeNull();
  });

  it('propaga los errores de la API sin reintentar', async () => {
    const { service, gateway } = setup();
    gateway.create.mockRejectedValueOnce(new ProfileError('CONFLICT'));
    expect(await codeOf(service.create({ username: 'a', nombre: 'b' }))).toBe('CONFLICT');
    expect(gateway.create).toHaveBeenCalledTimes(1);
  });
});

describe('ProfileService: integración con la sesión', () => {
  it.each<[string, SessionState]>([
    ['sin sesión', { status: 'signedOut' }],
    ['inicializando', { status: 'initializing' }],
    ['renovando', { status: 'refreshing' }],
    ['cerrando sesión', { status: 'signingOut' }],
    ['no disponible', { status: 'unavailable', reason: 'TIMEOUT' }],
    ['token vencido', signedIn(U, NOW - 1)],
    ['sin vencimiento comprobable', signedIn(U, null as never)],
  ])('%s: SESSION_REQUIRED sin llamar a la API', async (_label, state) => {
    const { service, gateway, tokens } = setup({ state });
    expect(await codeOf(service.load())).toBe('SESSION_REQUIRED');
    expect(await codeOf(service.deleteAccount())).toBe('SESSION_REQUIRED');
    expect(gateway.findOwn).not.toHaveBeenCalled();
    expect(gateway.deleteAccount).not.toHaveBeenCalled();
    expect(tokens.current).not.toHaveBeenCalled();
  });

  it('no usa un token de otra cuenta ni un token ausente o que falla', async () => {
    for (const credentials of [[{ userId: V, accessToken: 'tv' }], [null], [{ userId: U, accessToken: '' }]]) {
      const { service, gateway } = setup({ credentials });
      expect(await codeOf(service.update({ username: 'a', nombre: 'b' }))).toBe('SESSION_REQUIRED');
      expect(gateway.update).not.toHaveBeenCalled();
    }
    const failing = setup();
    failing.tokens.current.mockRejectedValueOnce(new Error('almacenamiento'));
    expect(await codeOf(failing.service.load())).toBe('SESSION_REQUIRED');
  });

  it('descarta el resultado si la sesión cambia durante la petición', async () => {
    const { service, gateway, auth } = setup();
    const pending = deferred<UserProfile>();
    gateway.findOwn.mockReturnValueOnce(pending.promise);
    const load = service.load();
    await vi.waitFor(() => expect(gateway.findOwn).toHaveBeenCalled());
    auth.state = signedIn(V);
    pending.resolve(PROFILE);
    expect(await codeOf(load)).toBe('SESSION_CHANGED');
    expect(isUncertainOutcome('SESSION_CHANGED')).toBe(true);
  });

  it('401 en una consulta: revalida y repite una vez con el token nuevo de la misma cuenta', async () => {
    const { service, gateway, auth } = setup({
      credentials: [{ userId: U, accessToken: 't1' }, { userId: U, accessToken: 't2' }],
    });
    gateway.findOwn.mockRejectedValueOnce(new ProfileError('SESSION_REQUIRED'));
    await expect(service.load()).resolves.toEqual(PROFILE);
    expect(auth.revalidate).toHaveBeenCalledTimes(1);
    expect(gateway.findOwn.mock.calls.map((call) => call[0])).toEqual(['t1', 't2']);
  });

  it('401 en una consulta sin token nuevo: no repite', async () => {
    const { service, gateway, auth } = setup();
    gateway.findOwn.mockRejectedValue(new ProfileError('SESSION_REQUIRED'));
    expect(await codeOf(service.load())).toBe('SESSION_REQUIRED');
    expect(auth.revalidate).toHaveBeenCalledTimes(1);
    expect(gateway.findOwn).toHaveBeenCalledTimes(1);
  });

  it('401 en una consulta tras la que la sesión se cerró: no repite', async () => {
    const { service, gateway, auth } = setup({
      credentials: [{ userId: U, accessToken: 't1' }, { userId: U, accessToken: 't2' }],
    });
    gateway.findOwn.mockRejectedValueOnce(new ProfileError('SESSION_REQUIRED'));
    auth.revalidate.mockImplementationOnce(async () => (auth.state = { status: 'signedOut' }));
    expect(await codeOf(service.load())).toBe('SESSION_REQUIRED');
    expect(gateway.findOwn).toHaveBeenCalledTimes(1);
  });

  it('401 en una escritura: revalida pero no reenvía', async () => {
    const { service, gateway, auth } = setup({
      credentials: [{ userId: U, accessToken: 't1' }, { userId: U, accessToken: 't2' }],
    });
    gateway.update.mockRejectedValueOnce(new ProfileError('SESSION_REQUIRED'));
    expect(await codeOf(service.update({ username: 'a', nombre: 'b' }))).toBe('SESSION_REQUIRED');
    expect(auth.revalidate).toHaveBeenCalledTimes(1);
    expect(gateway.update).toHaveBeenCalledTimes(1);
  });

  it('un fallo de revalidate no oculta el 401', async () => {
    const { service, gateway, auth } = setup();
    gateway.create.mockRejectedValueOnce(new ProfileError('SESSION_REQUIRED'));
    auth.revalidate.mockRejectedValueOnce(new AuthError('NETWORK', 'sin red'));
    expect(await codeOf(service.create({ username: 'a', nombre: 'b' }))).toBe('SESSION_REQUIRED');
  });
});

describe('ProfileService: eliminación de la cuenta', () => {
  it('tras 204 cierra la sesión local', async () => {
    const { service, gateway, auth } = setup();
    await expect(service.deleteAccount()).resolves.toEqual({ localSessionClosed: true });
    expect(gateway.deleteAccount).toHaveBeenCalledWith('t1');
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('informa si no se pudo confirmar el cierre local', async () => {
    const { service, auth } = setup();
    auth.signOut.mockRejectedValueOnce(new AuthError('STORAGE', 'no se pudo borrar'));
    await expect(service.deleteAccount()).resolves.toEqual({ localSessionClosed: false });
  });

  it('si la eliminación falla no cierra la sesión', async () => {
    const { service, gateway, auth } = setup();
    gateway.deleteAccount.mockRejectedValueOnce(new ProfileError('UNAVAILABLE'));
    expect(await codeOf(service.deleteAccount())).toBe('UNAVAILABLE');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('no cierra la sesión de otra cuenta abierta mientras tanto', async () => {
    const { service, gateway, auth } = setup();
    const pending = deferred<void>();
    gateway.deleteAccount.mockReturnValueOnce(pending.promise);
    const deletion = service.deleteAccount();
    await vi.waitFor(() => expect(gateway.deleteAccount).toHaveBeenCalled());
    auth.state = signedIn(V);
    pending.resolve();
    await expect(deletion).resolves.toEqual({ localSessionClosed: true });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('SupabaseAccessTokenProvider', () => {
  const session = (overrides: Record<string, unknown> = {}) => ({
    data: { session: { access_token: 'tok', user: { id: U }, ...overrides } },
    error: null,
  });

  it('devuelve el token y la cuenta de la sesión guardada', async () => {
    const provider = new SupabaseAccessTokenProvider({ getSession: async () => session() } as never);
    await expect(provider.current()).resolves.toEqual({ userId: U, accessToken: 'tok' });
  });

  it.each([
    ['sin sesión', { data: { session: null }, error: null }],
    ['con error', { data: { session: null }, error: new Error('x') }],
    ['token vacío', session({ access_token: '' })],
    ['sin usuario', session({ user: null })],
  ])('%s → null', async (_label, result) => {
    const provider = new SupabaseAccessTokenProvider({ getSession: async () => result } as never);
    await expect(provider.current()).resolves.toBeNull();
  });

  it('un fallo del SDK se trata como sin sesión', async () => {
    const provider = new SupabaseAccessTokenProvider({ getSession: () => Promise.reject(new Error('x')) } as never);
    await expect(provider.current()).resolves.toBeNull();
  });
});
