import { describe, expect, it, vi } from 'vitest';
import { ReportService } from '../../src/application/services/ReportService';
import { ReportError } from '../../src/domain/exceptions/ReportError';
import type { SessionState } from '../../src/domain/model/AuthSession';
import type { ReportGateway } from '../../src/domain/ports/out/ReportGateway';

const NOW = 1_800_000_000_000;
const U = '0f8fad5b-d9cb-469f-a165-70867728950e';
const V = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const signedIn = (id: string): SessionState => ({
  status: 'signedIn',
  session: { user: { id, email: 'cuenta@prueba.test' }, expiresAt: NOW + 60_000 },
});
const PAGE = { items: [], pagina: 0, tamano: 50, haySiguiente: false };
const PROFILE = { id: U, username: 'ana', nombre: 'Ana', email: 'ana@prueba.test' };
const ALL = { estado: null, desde: null, hasta: null, fechaBase: 'fecha' } as const;
const FIRST = { pagina: 0, tamano: 50 };

function setup(state: SessionState = signedIn(U), tokens: string[] = ['t1']) {
  const auth = { state, revalidate: vi.fn(async () => auth.state), signOut: vi.fn() };
  const queue = [...tokens];
  const provider = { current: vi.fn(async () => ({ userId: U, accessToken: (queue.length > 1 ? queue.shift() : queue[0]) as string })) };
  const gateway: { [K in keyof ReportGateway]: ReturnType<typeof vi.fn> } = {
    ordersByStateAndDates: vi.fn(async () => PAGE),
    ordersByLocation: vi.fn(async () => PAGE),
    profileByNameOrUsername: vi.fn(async () => PROFILE),
    profileByEmail: vi.fn(async () => null),
  };
  const service = new ReportService(gateway as unknown as ReportGateway, provider, auth as never, () => NOW);
  return { service, gateway, auth, provider };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof ReportError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};

describe('ReportService', () => {
  it('consulta los cuatro reportes con el token de la sesión', async () => {
    const { service, gateway } = setup();
    await expect(service.ordersByStateAndDates(ALL, FIRST)).resolves.toEqual(PAGE);
    await service.ordersByLocation({ pais: 'Colombia', departamento: null, ciudad: null }, FIRST);
    await expect(service.profileByNameOrUsername({ campo: 'nombre', termino: 'An', coincidencia: 'prefijo' })).resolves.toEqual(PROFILE);
    await expect(service.profileByEmail({ correo: 'ana@prueba.test' })).resolves.toBeNull();
    expect(gateway.ordersByStateAndDates).toHaveBeenCalledWith(ALL, FIRST, 't1');
    expect(gateway.profileByEmail).toHaveBeenCalledWith({ correo: 'ana@prueba.test' }, 't1');
  });

  it('filtros inválidos: INVALID_DATA sin pedir token ni llamar a la API', async () => {
    const { service, gateway, provider } = setup();
    expect(await codeOf(service.ordersByStateAndDates({ ...ALL, desde: '2026-02-02', hasta: '2026-02-01' }, FIRST))).toBe('INVALID_DATA');
    expect(await codeOf(service.ordersByStateAndDates(ALL, { pagina: 0, tamano: 101 }))).toBe('INVALID_DATA');
    expect(await codeOf(service.ordersByLocation({ pais: null, departamento: null, ciudad: null }, FIRST))).toBe('INVALID_DATA');
    expect(await codeOf(service.profileByNameOrUsername({ campo: 'nombre', termino: ' ', coincidencia: 'exacta' }))).toBe('INVALID_DATA');
    expect(await codeOf(service.profileByEmail({ correo: 'no-es-correo' }))).toBe('INVALID_DATA');
    expect(provider.current).not.toHaveBeenCalled();
    expect(Object.values(gateway).every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it('sin sesión: SESSION_REQUIRED sin llamar a la API', async () => {
    const { service, gateway } = setup({ status: 'signedOut' });
    expect(await codeOf(service.ordersByStateAndDates(ALL, FIRST))).toBe('SESSION_REQUIRED');
    expect(gateway.ordersByStateAndDates).not.toHaveBeenCalled();
  });

  it('401: revalida y repite una vez la consulta con el token nuevo', async () => {
    const { service, gateway, auth } = setup(signedIn(U), ['t1', 't2']);
    gateway.ordersByLocation.mockRejectedValueOnce(new ReportError('SESSION_REQUIRED'));
    await service.ordersByLocation({ pais: null, departamento: null, ciudad: 'Cartagena' }, FIRST);
    expect(auth.revalidate).toHaveBeenCalledTimes(1);
    expect(gateway.ordersByLocation.mock.calls.map((call) => call[2])).toEqual(['t1', 't2']);
  });

  it('rechaza un perfil que no es el de la sesión (falla cerrada)', async () => {
    const { service, gateway } = setup();
    gateway.profileByNameOrUsername.mockResolvedValueOnce({ ...PROFILE, id: V });
    expect(await codeOf(service.profileByNameOrUsername({ campo: 'username', termino: 'ana', coincidencia: 'exacta' }))).toBe('INVALID_RESPONSE');
  });
});
