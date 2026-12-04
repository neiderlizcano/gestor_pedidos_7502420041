import { describe, expect, it } from 'vitest';
import { HttpClient, type FetchFn } from '../../src/adapters/http/HttpClient';
import { MisconfiguredOrderGateway } from '../../src/adapters/http/MisconfiguredOrderGateway';
import { OrderHttpAdapter } from '../../src/adapters/http/OrderHttpAdapter';
import { toOrder, toOrderList, toPedidoSolicitud } from '../../src/adapters/http/order-dto';
import { OrderError } from '../../src/domain/exceptions/OrderError';
import type { Order, OrderData } from '../../src/domain/model/Order';

const BASE = 'https://api.fixture.invalid';
const TOKEN = 'token-de-prueba';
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
// Así responde la API: importes como número JSON
const RESPONSE = { ...DATA, id: 7, valor: 150000.5, propina: 0 };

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
  return { requests, adapter: new OrderHttpAdapter(new HttpClient(BASE, fetchFn)) };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof OrderError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};

const AUTH_HEADERS = { Accept: 'application/json', Authorization: `Bearer ${TOKEN}` };

describe('contrato HTTP de pedidos propios', () => {
  it('GET /api/v1/pedidos con el token, sin cuerpo ni propietario, y mapea la lista', async () => {
    const { requests, adapter } = fakeServer(200, [RESPONSE, { ...RESPONSE, id: 9 }]);
    await expect(adapter.list(TOKEN)).resolves.toEqual([ORDER, { ...ORDER, id: 9 }]);
    expect(requests).toEqual([{ url: `${BASE}/api/v1/pedidos`, method: 'GET', headers: AUTH_HEADERS, body: undefined }]);
  });

  it('la lista vacía es válida', async () => {
    await expect(fakeServer(200, []).adapter.list(TOKEN)).resolves.toEqual([]);
  });

  it('GET /api/v1/pedidos/{id} devuelve el pedido pedido', async () => {
    const { requests, adapter } = fakeServer(200, RESPONSE);
    await expect(adapter.get(7, TOKEN)).resolves.toEqual(ORDER);
    expect(requests[0]).toEqual({ url: `${BASE}/api/v1/pedidos/7`, method: 'GET', headers: AUTH_HEADERS, body: undefined });
  });

  it('una respuesta de otro pedido es INVALID_RESPONSE', async () => {
    expect(await codeOf(fakeServer(200, { ...RESPONSE, id: 8 }).adapter.get(7, TOKEN))).toBe('INVALID_RESPONSE');
    expect(await codeOf(fakeServer(200, { ...RESPONSE, id: 8 }).adapter.update(7, DATA, TOKEN))).toBe('INVALID_RESPONSE');
  });

  it('POST /api/v1/pedidos envía solo los 12 campos editables, importes numéricos, y espera 201', async () => {
    const { requests, adapter } = fakeServer(201, RESPONSE);
    await expect(adapter.create(DATA, TOKEN)).resolves.toEqual(ORDER);
    expect(requests[0]).toMatchObject({ url: `${BASE}/api/v1/pedidos`, method: 'POST' });
    expect(requests[0].headers['Content-Type']).toBe('application/json');
    expect(requests[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    const sent = JSON.parse(requests[0].body as string);
    expect(sent).toEqual({ ...DATA, valor: 150000.5, propina: 0 });
    expect(sent).not.toHaveProperty('id');
    expect(sent).not.toHaveProperty('usuarioId');
    expect(sent).not.toHaveProperty('usuario_id');
  });

  it('PUT /api/v1/pedidos/{id} reemplaza el pedido y espera 200', async () => {
    const { requests, adapter } = fakeServer(200, { ...RESPONSE, estado: 'Enviado' });
    await expect(adapter.update(7, { ...DATA, estado: 'Enviado' }, TOKEN)).resolves.toMatchObject({ id: 7, estado: 'Enviado' });
    expect(requests[0]).toMatchObject({ url: `${BASE}/api/v1/pedidos/7`, method: 'PUT' });
    expect(Object.keys(JSON.parse(requests[0].body as string))).toHaveLength(12);
  });

  it('DELETE /api/v1/pedidos/{id} no envía cuerpo ni Content-Type, y espera 204', async () => {
    const { requests, adapter } = fakeServer(204);
    await expect(adapter.delete(7, TOKEN)).resolves.toBeUndefined();
    expect(requests[0]).toEqual({ url: `${BASE}/api/v1/pedidos/7`, method: 'DELETE', headers: AUTH_HEADERS, body: undefined });
  });

  it('un 2xx distinto del contrato es una respuesta no válida', async () => {
    expect(await codeOf(fakeServer(200, RESPONSE).adapter.create(DATA, TOKEN))).toBe('INVALID_RESPONSE');
    expect(await codeOf(fakeServer(200, {}).adapter.delete(7, TOKEN))).toBe('INVALID_RESPONSE');
    expect(await codeOf(fakeServer(204).adapter.list(TOKEN))).toBe('INVALID_RESPONSE');
  });
});

describe('errores HTTP de pedidos', () => {
  const problem = (status: number) => ({ type: 'about:blank', status, detail: 'detalle' });

  it.each([
    [400, 'INVALID_DATA'],
    [401, 'SESSION_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [500, 'SERVER'],
    [503, 'UNAVAILABLE'],
    [504, 'TIMEOUT'],
  ])('%i → %s en cada operación', async (status, code) => {
    expect(await codeOf(fakeServer(status, problem(status)).adapter.list(TOKEN))).toBe(code);
    expect(await codeOf(fakeServer(status, problem(status)).adapter.get(7, TOKEN))).toBe(code);
    expect(await codeOf(fakeServer(status, problem(status)).adapter.create(DATA, TOKEN))).toBe(code);
    expect(await codeOf(fakeServer(status, problem(status)).adapter.update(7, DATA, TOKEN))).toBe(code);
    expect(await codeOf(fakeServer(status, problem(status)).adapter.delete(7, TOKEN))).toBe(code);
  });

  it('sin conexión → NETWORK; plazo agotado → TIMEOUT', async () => {
    const offline = new OrderHttpAdapter(new HttpClient(BASE, () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await codeOf(offline.list(TOKEN))).toBe('NETWORK');
    const hanging = new OrderHttpAdapter(new HttpClient(BASE, () => new Promise<Response>(() => undefined), 20));
    expect(await codeOf(hanging.create(DATA, TOKEN))).toBe('TIMEOUT');
  });

  it('sin API configurada todas las operaciones fallan como MISCONFIGURED', async () => {
    const gateway = new MisconfiguredOrderGateway();
    expect(await codeOf(gateway.list())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.get())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.create())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.update())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.delete())).toBe('MISCONFIGURED');
  });
});

describe('mapeadores de pedidos', () => {
  it('la solicitud lleva los campos editables con importes numéricos exactos', () => {
    const dto = toPedidoSolicitud({ ...DATA, id: 99, usuarioId: 'x' } as never);
    expect(dto).toEqual({ ...DATA, valor: 150000.5, propina: 0 });
    expect(toPedidoSolicitud({ ...DATA, valor: '9999999999.99' }).valor).toBe(9999999999.99);
  });

  it('la respuesta se copia sin campos adicionales e importes con dos decimales', () => {
    expect(toOrder({ ...RESPONSE, usuarioId: 'otra-cuenta', extra: true })).toEqual(ORDER);
    expect(toOrder({ ...RESPONSE, valor: '12.5', propina: 3 })).toMatchObject({ valor: '12.50', propina: '3.00' });
    // El estado fuera del catálogo se conserva tal cual
    expect(toOrder({ ...RESPONSE, estado: 'En reparto' }).estado).toBe('En reparto');
  });

  it.each([
    ['sin cuerpo', undefined],
    ['un array', [RESPONSE]],
    ['texto', 'pedido'],
    ['sin id', { ...RESPONSE, id: undefined }],
    ['id cero', { ...RESPONSE, id: 0 }],
    ['id decimal', { ...RESPONSE, id: 1.5 }],
    ['id texto', { ...RESPONSE, id: '7' }],
    ['fecha no ISO', { ...RESPONSE, fecha: '01/05/2026' }],
    ['fecha imposible', { ...RESPONSE, fechaEntrega: '2026-02-30' }],
    ['cliente vacío', { ...RESPONSE, cliente: ' ' }],
    ['estado ausente', { ...RESPONSE, estado: null }],
    ['valor con 3 decimales', { ...RESPONSE, valor: 1.234 }],
    ['valor no numérico', { ...RESPONSE, valor: 'mil' }],
    ['propina infinita', { ...RESPONSE, propina: Number.POSITIVE_INFINITY }],
  ])('rechaza %s', (_label, body) => {
    expect(() => toOrder(body)).toThrowError(OrderError);
  });

  it('la lista debe ser un arreglo de pedidos válidos', () => {
    expect(() => toOrderList({ items: [] })).toThrowError(OrderError);
    expect(() => toOrderList([RESPONSE, { ...RESPONSE, id: -1 }])).toThrowError(OrderError);
  });
});
