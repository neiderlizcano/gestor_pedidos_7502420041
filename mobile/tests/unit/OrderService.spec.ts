import { describe, expect, it, vi } from 'vitest';
import { OrderService } from '../../src/application/services/OrderService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import { OrderError } from '../../src/domain/exceptions/OrderError';
import type { SessionState } from '../../src/domain/model/AuthSession';
import type { Order, OrderData } from '../../src/domain/model/Order';
import type { AccessCredential } from '../../src/domain/ports/out/AccessTokenProvider';
import type { OrderGateway } from '../../src/domain/ports/out/OrderGateway';

const NOW = 1_800_000_000_000;
const U = '0f8fad5b-d9cb-469f-a165-70867728950e';
const V = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const signedIn = (id: string, expiresAt = NOW + 60_000): SessionState => ({
  status: 'signedIn',
  session: { user: { id, email: `${id.slice(0, 4)}@prueba.test` }, expiresAt },
});
const DATA: OrderData = {
  fecha: '2026-05-01',
  fechaEnvio: '2026-05-02',
  fechaEntrega: '2026-05-05',
  cliente: 'Cliente Prueba',
  proveedor: 'Proveedor Prueba',
  valor: '150000.50',
  estado: 'Pendiente',
  pais: 'Colombia',
  departamento: 'Cesar',
  ciudad: 'Valledupar',
  nomenclaturaVivienda: 'Calle 1 # 2-3',
  propina: '0.00',
};
const ORDER: Order = { id: 7, ...DATA };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(options: { state?: SessionState; credentials?: (AccessCredential | null)[] } = {}) {
  const auth = {
    state: options.state ?? signedIn(U),
    revalidate: vi.fn(async () => auth.state),
    signOut: vi.fn(),
  };
  const queue = options.credentials ?? [{ userId: U, accessToken: 't1' }];
  const tokens = { current: vi.fn(async () => (queue.length > 1 ? queue.shift() : queue[0]) ?? null) };
  const gateway: { [K in keyof OrderGateway]: ReturnType<typeof vi.fn> } = {
    list: vi.fn(async () => [ORDER]),
    get: vi.fn(async () => ORDER),
    create: vi.fn(async () => ORDER),
    update: vi.fn(async () => ORDER),
    delete: vi.fn(async () => undefined),
  };
  const service = new OrderService(gateway as unknown as OrderGateway, tokens, auth as never, () => NOW);
  return { auth, tokens, gateway, service };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof OrderError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};

describe('OrderService: casos de uso CRUD', () => {
  it('lista, consulta, crea, actualiza y elimina con el token de la sesión', async () => {
    const { service, gateway } = setup();
    await expect(service.list()).resolves.toEqual([ORDER]);
    await expect(service.get(7)).resolves.toEqual(ORDER);
    await expect(service.create(DATA)).resolves.toEqual(ORDER);
    await expect(service.update(7, DATA, 'Pendiente')).resolves.toEqual(ORDER);
    await expect(service.delete(7)).resolves.toBeUndefined();
    expect(gateway.list).toHaveBeenCalledWith('t1');
    expect(gateway.get).toHaveBeenCalledWith(7, 't1');
    expect(gateway.create).toHaveBeenCalledWith(DATA, 't1');
    expect(gateway.update).toHaveBeenCalledWith(7, DATA, 't1');
    expect(gateway.delete).toHaveBeenCalledWith(7, 't1');
  });

  it('envía los datos normalizados', async () => {
    const { service, gateway } = setup();
    await service.create({ ...DATA, cliente: '  Ana ', valor: '15', propina: '2.5' });
    expect(gateway.create).toHaveBeenCalledWith({ ...DATA, cliente: 'Ana', valor: '15.00', propina: '2.50' }, 't1');
  });

  it('datos inválidos: INVALID_DATA sin pedir token ni llamar a la API', async () => {
    const { service, gateway, tokens } = setup();
    expect(await codeOf(service.create({ ...DATA, valor: '0' }))).toBe('INVALID_DATA');
    expect(await codeOf(service.update(7, { ...DATA, fechaEnvio: '2026-04-01' }, null))).toBe('INVALID_DATA');
    expect(await codeOf(service.create({ ...DATA, estado: 'En reparto' }))).toBe('INVALID_DATA');
    expect(gateway.create).not.toHaveBeenCalled();
    expect(gateway.update).not.toHaveBeenCalled();
    expect(tokens.current).not.toHaveBeenCalled();
  });

  it('al editar admite el estado recibido aunque no sea del catálogo', async () => {
    const { service, gateway } = setup();
    await service.update(7, { ...DATA, estado: 'En reparto' }, 'En reparto');
    expect(gateway.update).toHaveBeenCalledWith(7, { ...DATA, estado: 'En reparto' }, 't1');
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('id %s: NOT_FOUND sin llamar a la API', async (id) => {
    const { service, gateway } = setup();
    expect(await codeOf(service.get(id))).toBe('NOT_FOUND');
    expect(await codeOf(service.update(id, DATA, null))).toBe('NOT_FOUND');
    expect(await codeOf(service.delete(id))).toBe('NOT_FOUND');
    expect(gateway.get).not.toHaveBeenCalled();
    expect(gateway.update).not.toHaveBeenCalled();
    expect(gateway.delete).not.toHaveBeenCalled();
  });

  it('propaga 400/403/404 de la API sin reintentar', async () => {
    const { service, gateway } = setup();
    gateway.get.mockRejectedValueOnce(new OrderError('NOT_FOUND'));
    gateway.create.mockRejectedValueOnce(new OrderError('INVALID_DATA'));
    gateway.delete.mockRejectedValueOnce(new OrderError('FORBIDDEN'));
    expect(await codeOf(service.get(8))).toBe('NOT_FOUND');
    expect(await codeOf(service.create(DATA))).toBe('INVALID_DATA');
    expect(await codeOf(service.delete(8))).toBe('FORBIDDEN');
    expect(gateway.get).toHaveBeenCalledTimes(1);
    expect(gateway.create).toHaveBeenCalledTimes(1);
    expect(gateway.delete).toHaveBeenCalledTimes(1);
  });
});

describe('OrderService: integración con la sesión', () => {
  it.each<[string, SessionState]>([
    ['sin sesión', { status: 'signedOut' }],
    ['inicializando', { status: 'initializing' }],
    ['renovando', { status: 'refreshing' }],
    ['cerrando sesión', { status: 'signingOut' }],
    ['token vencido', signedIn(U, NOW - 1)],
  ])('%s: SESSION_REQUIRED sin llamar a la API', async (_label, state) => {
    const { service, gateway, tokens } = setup({ state });
    expect(await codeOf(service.list())).toBe('SESSION_REQUIRED');
    expect(await codeOf(service.create(DATA))).toBe('SESSION_REQUIRED');
    expect(await codeOf(service.delete(7))).toBe('SESSION_REQUIRED');
    expect(gateway.list).not.toHaveBeenCalled();
    expect(gateway.create).not.toHaveBeenCalled();
    expect(gateway.delete).not.toHaveBeenCalled();
    expect(tokens.current).not.toHaveBeenCalled();
  });

  it('no usa un token de otra cuenta ni un token ausente', async () => {
    for (const credentials of [[{ userId: V, accessToken: 'tv' }], [null], [{ userId: U, accessToken: '' }]]) {
      const { service, gateway } = setup({ credentials });
      expect(await codeOf(service.list())).toBe('SESSION_REQUIRED');
      expect(gateway.list).not.toHaveBeenCalled();
    }
  });

  it('descarta el resultado si la sesión cambia durante la petición', async () => {
    const { service, gateway, auth } = setup();
    const pending = deferred<Order[]>();
    gateway.list.mockReturnValueOnce(pending.promise);
    const list = service.list();
    await vi.waitFor(() => expect(gateway.list).toHaveBeenCalled());
    auth.state = signedIn(V);
    pending.resolve([ORDER]);
    expect(await codeOf(list)).toBe('SESSION_CHANGED');
  });

  it('401 en una consulta: revalida y repite una vez con el token nuevo', async () => {
    const { service, gateway, auth } = setup({
      credentials: [{ userId: U, accessToken: 't1' }, { userId: U, accessToken: 't2' }],
    });
    gateway.get.mockRejectedValueOnce(new OrderError('SESSION_REQUIRED'));
    await expect(service.get(7)).resolves.toEqual(ORDER);
    expect(auth.revalidate).toHaveBeenCalledTimes(1);
    expect(gateway.get.mock.calls.map((call) => call[1])).toEqual(['t1', 't2']);
  });

  it('401 en una escritura: revalida pero no reenvía', async () => {
    for (const operation of ['create', 'update', 'delete'] as const) {
      const { service, gateway, auth } = setup({
        credentials: [{ userId: U, accessToken: 't1' }, { userId: U, accessToken: 't2' }],
      });
      gateway[operation].mockRejectedValueOnce(new OrderError('SESSION_REQUIRED'));
      const call =
        operation === 'create' ? service.create(DATA) : operation === 'update' ? service.update(7, DATA, null) : service.delete(7);
      expect(await codeOf(call)).toBe('SESSION_REQUIRED');
      expect(auth.revalidate).toHaveBeenCalledTimes(1);
      expect(gateway[operation]).toHaveBeenCalledTimes(1);
    }
  });

  it('un fallo de revalidate no oculta el 401', async () => {
    const { service, gateway, auth } = setup();
    gateway.list.mockRejectedValueOnce(new OrderError('SESSION_REQUIRED'));
    auth.revalidate.mockRejectedValueOnce(new AuthError('NETWORK', 'sin red'));
    expect(await codeOf(service.list())).toBe('SESSION_REQUIRED');
  });
});
