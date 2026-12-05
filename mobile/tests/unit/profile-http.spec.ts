import { describe, expect, it } from 'vitest';
import { HttpClient, type FetchFn } from '../../src/adapters/http/HttpClient';
import { MisconfiguredProfileGateway } from '../../src/adapters/http/MisconfiguredProfileGateway';
import { ProfileHttpAdapter, profileErrorFor } from '../../src/adapters/http/ProfileHttpAdapter';
import { toPerfilSolicitud, toUserProfile } from '../../src/adapters/http/profile-dto';
import { ProfileError } from '../../src/domain/exceptions/ProfileError';
import { profileErrorMessage } from '../../src/presentation/profile/profile-messages';

const BASE = 'https://api.fixture.invalid';
const TOKEN = 'token-de-prueba';
const PROFILE = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  username: 'ana',
  nombre: 'Ana Prueba',
  email: 'ana@prueba.test',
};

interface Recorded {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

function fakeServer(status: number, body?: unknown) {
  const requests: Recorded[] = [];
  const fetchFn: FetchFn = async (url, init = {}) => {
    requests.push({
      url,
      method: init.method ?? 'GET',
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body as string | undefined,
    });
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(status === 204 ? null : text, { status });
  };
  return { requests, adapter: new ProfileHttpAdapter(new HttpClient(BASE, fetchFn)) };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof ProfileError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};

describe('contrato HTTP del perfil propio', () => {
  it('GET /api/v1/usuarios/me con el token y sin cuerpo ni Content-Type', async () => {
    const { requests, adapter } = fakeServer(200, PROFILE);
    await expect(adapter.findOwn(TOKEN)).resolves.toEqual(PROFILE);
    expect(requests).toEqual([
      {
        url: `${BASE}/api/v1/usuarios/me`,
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: undefined,
      },
    ]);
  });

  it('GET devuelve null cuando la cuenta no tiene perfil (404)', async () => {
    const { adapter } = fakeServer(404, { status: 404, detail: 'Perfil no encontrado.' });
    await expect(adapter.findOwn(TOKEN)).resolves.toBeNull();
  });

  it('POST /api/v1/usuarios envía solo username y nombre, y espera 201', async () => {
    const { requests, adapter } = fakeServer(201, PROFILE);
    await expect(adapter.create({ username: 'ana', nombre: 'Ana Prueba' }, TOKEN)).resolves.toEqual(PROFILE);
    expect(requests[0].url).toBe(`${BASE}/api/v1/usuarios`);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(requests[0].body as string)).toEqual({ username: 'ana', nombre: 'Ana Prueba' });
  });

  it('PUT /api/v1/usuarios/me envía solo username y nombre, y espera 200', async () => {
    const { requests, adapter } = fakeServer(200, { ...PROFILE, nombre: 'Ana B' });
    await expect(adapter.update({ username: 'ana', nombre: 'Ana B' }, TOKEN)).resolves.toMatchObject({ nombre: 'Ana B' });
    expect(requests[0]).toMatchObject({ url: `${BASE}/api/v1/usuarios/me`, method: 'PUT' });
    expect(Object.keys(JSON.parse(requests[0].body as string))).toEqual(['username', 'nombre']);
  });

  it('DELETE /api/v1/usuarios/me no envía cuerpo, parámetros ni Content-Type, y espera 204', async () => {
    const { requests, adapter } = fakeServer(204);
    await expect(adapter.deleteAccount(TOKEN)).resolves.toBeUndefined();
    expect(requests[0].url).toBe(`${BASE}/api/v1/usuarios/me`);
    expect(requests[0].method).toBe('DELETE');
    expect(requests[0].body).toBeUndefined();
    expect(requests[0].headers).toEqual({ Accept: 'application/json', Authorization: `Bearer ${TOKEN}` });
  });

  it('un 2xx distinto del contrato es una respuesta no válida', async () => {
    expect(await codeOf(fakeServer(200, PROFILE).adapter.create({ username: 'a', nombre: 'b' }, TOKEN))).toBe('INVALID_RESPONSE');
    expect(await codeOf(fakeServer(200, {}).adapter.deleteAccount(TOKEN))).toBe('INVALID_RESPONSE');
  });
});

describe('errores HTTP del perfil', () => {
  it.each([
    [400, 'INVALID_DATA'],
    [401, 'SESSION_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [429, 'UNAVAILABLE'],
    [500, 'SERVER'],
    [502, 'UNAVAILABLE'],
    [503, 'UNAVAILABLE'],
    [504, 'TIMEOUT'],
    [418, 'SERVER'],
  ])('%i → %s', (status, code) => {
    expect(profileErrorFor(status)).toBe(code);
  });

  it('cada operación traduce el código de la API', async () => {
    expect(await codeOf(fakeServer(401).adapter.findOwn(TOKEN))).toBe('SESSION_REQUIRED');
    expect(await codeOf(fakeServer(409).adapter.create({ username: 'a', nombre: 'b' }, TOKEN))).toBe('CONFLICT');
    expect(await codeOf(fakeServer(404).adapter.update({ username: 'a', nombre: 'b' }, TOKEN))).toBe('NOT_FOUND');
    expect(await codeOf(fakeServer(409, { detail: 'x' }).adapter.deleteAccount(TOKEN))).toBe('CONFLICT');
    expect(await codeOf(fakeServer(503).adapter.deleteAccount(TOKEN))).toBe('UNAVAILABLE');
  });

  it('un 400 de DELETE se presenta como rechazo de la eliminación y no como un error de campos', async () => {
    const { requests, adapter } = fakeServer(400, { detail: 'Rechazo de prueba' });
    const message = await adapter.deleteAccount(TOKEN).catch((error: unknown) => profileErrorMessage(error, 'delete'));
    expect(message).toBe('El servidor rechazó la solicitud de eliminar tu cuenta.');
    expect(requests[0]).toMatchObject({ method: 'DELETE', body: undefined });
  });

  it('sin conexión → NETWORK; plazo agotado → TIMEOUT', async () => {
    const offline = new ProfileHttpAdapter(new HttpClient(BASE, () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await codeOf(offline.findOwn(TOKEN))).toBe('NETWORK');
    const hanging = new ProfileHttpAdapter(new HttpClient(BASE, () => new Promise<Response>(() => undefined), 20));
    expect(await codeOf(hanging.update({ username: 'a', nombre: 'b' }, TOKEN))).toBe('TIMEOUT');
  });

  it('sin API configurada todas las operaciones fallan como MISCONFIGURED', async () => {
    const gateway = new MisconfiguredProfileGateway();
    expect(await codeOf(gateway.findOwn())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.create())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.update())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.deleteAccount())).toBe('MISCONFIGURED');
  });
});

describe('mapeadores del perfil', () => {
  it('la solicitud solo lleva los campos editables', () => {
    const data = { username: 'ana', nombre: 'Ana', email: 'otra@prueba.test', id: 'x' } as never;
    expect(toPerfilSolicitud(data)).toEqual({ username: 'ana', nombre: 'Ana' });
  });

  it('la respuesta válida se copia sin campos adicionales', () => {
    expect(toUserProfile({ ...PROFILE, role: 'admin' })).toEqual(PROFILE);
  });

  it.each([
    ['sin cuerpo', undefined],
    ['un array', [PROFILE]],
    ['texto', 'perfil'],
    ['sin id', { ...PROFILE, id: undefined }],
    ['id no canónico', { ...PROFILE, id: PROFILE.id.toUpperCase() }],
    ['id no UUID', { ...PROFILE, id: '123' }],
    ['username vacío', { ...PROFILE, username: '  ' }],
    ['nombre numérico', { ...PROFILE, nombre: 7 }],
    ['sin correo', { ...PROFILE, email: null }],
  ])('rechaza %s', (_label, body) => {
    expect(() => toUserProfile(body)).toThrowError(ProfileError);
  });
});
