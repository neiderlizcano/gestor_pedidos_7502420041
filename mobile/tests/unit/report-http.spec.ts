import { describe, expect, it } from 'vitest';
import { HttpClient, type FetchFn } from '../../src/adapters/http/HttpClient';
import { MisconfiguredReportGateway } from '../../src/adapters/http/MisconfiguredReportGateway';
import { ReportHttpAdapter } from '../../src/adapters/http/ReportHttpAdapter';
import { toOrderReportPage, toProfileMatch } from '../../src/adapters/http/report-dto';
import { ReportError } from '../../src/domain/exceptions/ReportError';

const BASE = 'https://api.fixture.invalid';
const TOKEN = 'token-de-prueba';
const ORDER = {
  id: 7, fecha: '2026-01-10', fechaEnvio: '2026-01-11', fechaEntrega: '2026-01-12', cliente: 'Cliente ficticio',
  proveedor: 'Proveedor ficticio', valor: 100.5, estado: 'Pendiente', pais: 'Colombia', departamento: 'Santander',
  ciudad: 'Bucaramanga', nomenclaturaVivienda: 'Direccion ficticia', propina: 2,
};
const PAGE = { contenido: [ORDER], pagina: 0, tamano: 50, haySiguiente: false };
const PROFILE = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', username: 'usuario_demo', nombre: 'Persona ficticia', email: 'persona@example.invalid' };

function fakeServer(status: number, body?: unknown) {
  const requests: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const fetchFn: FetchFn = async (url, init = {}) => {
    requests.push({ url, method: init.method ?? 'GET', headers: { ...(init.headers as Record<string, string>) }, body: init.body });
    return new Response(body === undefined ? '' : JSON.stringify(body), { status });
  };
  return { requests, adapter: new ReportHttpAdapter(new HttpClient(BASE, fetchFn)) };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof ReportError ? error.code : 'OTHER';
  }
  return 'NO_ERROR';
};
const query = (url: string) => Object.fromEntries(new URL(url).searchParams.entries());

describe('contrato HTTP de los reportes de pedidos', () => {
  it('estado y fechas: solo los parámetros presentes, con el token y sin cuerpo', async () => {
    const { requests, adapter } = fakeServer(200, PAGE);
    const page = await adapter.ordersByStateAndDates(
      { estado: 'En preparación', desde: '2026-01-01', hasta: null, fechaBase: 'fecha_envio' }, { pagina: 0, tamano: 50 }, TOKEN,
    );
    expect(page.items[0]).toMatchObject({ id: 7, valor: '100.50', propina: '2.00' });
    expect(page.haySiguiente).toBe(false);
    const [request] = requests;
    expect(new URL(request.url).pathname).toBe('/api/v1/reportes/pedidos/estado-fechas');
    expect(query(request.url)).toEqual({ estado: 'En preparación', desde: '2026-01-01', fechaBase: 'fecha_envio', pagina: '0', tamano: '50' });
    expect(request.headers).toEqual({ Accept: 'application/json', Authorization: `Bearer ${TOKEN}` });
    expect(request.body).toBeUndefined();
  });

  it('sin filtros solo envía la fecha base y la página', async () => {
    const { requests, adapter } = fakeServer(200, PAGE);
    await adapter.ordersByStateAndDates({ estado: null, desde: null, hasta: null, fechaBase: 'fecha' }, { pagina: 0, tamano: 50 }, TOKEN);
    expect(query(requests[0].url)).toEqual({ fechaBase: 'fecha', pagina: '0', tamano: '50' });
  });

  it('ubicación: niveles presentes codificados, sin propietario', async () => {
    const { requests, adapter } = fakeServer(200, { ...PAGE, pagina: 2, tamano: 10, contenido: [] });
    await adapter.ordersByLocation({ pais: 'Colombia', departamento: null, ciudad: 'San José & Co' }, { pagina: 2, tamano: 10 }, TOKEN);
    expect(new URL(requests[0].url).pathname).toBe('/api/v1/reportes/pedidos/ubicacion');
    expect(query(requests[0].url)).toEqual({ pais: 'Colombia', ciudad: 'San José & Co', pagina: '2', tamano: '10' });
    expect(requests[0].url).not.toMatch(/usuario/i);
  });

  it.each([
    [400, 'INVALID_DATA'],
    [401, 'SESSION_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [503, 'UNAVAILABLE'],
    [504, 'TIMEOUT'],
  ])('%i → %s', async (status, code) => {
    const { adapter } = fakeServer(status, { status, detail: 'detalle' });
    expect(await codeOf(adapter.ordersByLocation({ pais: 'Colombia', departamento: null, ciudad: null }, { pagina: 0, tamano: 50 }, TOKEN))).toBe(code);
    expect(await codeOf(adapter.profileByEmail({ correo: 'a@b.co' }, TOKEN))).toBe(code);
  });

  it('sin conexión → NETWORK; sin API configurada → MISCONFIGURED', async () => {
    const offline = new ReportHttpAdapter(new HttpClient(BASE, () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await codeOf(offline.profileByEmail({ correo: 'a@b.co' }, TOKEN))).toBe('NETWORK');
    const gateway = new MisconfiguredReportGateway();
    expect(await codeOf(gateway.ordersByStateAndDates())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.ordersByLocation())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.profileByNameOrUsername())).toBe('MISCONFIGURED');
    expect(await codeOf(gateway.profileByEmail())).toBe('MISCONFIGURED');
  });
});

describe('contrato HTTP de los reportes de perfil', () => {
  it('nombre o usuario: los tres parámetros, con el término literal', async () => {
    const { requests, adapter } = fakeServer(200, [PROFILE]);
    const term = 'Ana%_!\\';
    await expect(adapter.profileByNameOrUsername({ campo: 'nombre', termino: term, coincidencia: 'prefijo' }, TOKEN)).resolves.toEqual(PROFILE);
    expect(new URL(requests[0].url).pathname).toBe('/api/v1/reportes/usuarios/nombre-username');
    expect(query(requests[0].url)).toEqual({ campo: 'nombre', termino: term, coincidencia: 'prefijo' });
  });

  it('correo: cero coincidencias es null', async () => {
    const { requests, adapter } = fakeServer(200, []);
    await expect(adapter.profileByEmail({ correo: 'persona@example.invalid' }, TOKEN)).resolves.toBeNull();
    expect(query(requests[0].url)).toEqual({ correo: 'persona@example.invalid' });
  });
});

describe('mapeadores de los reportes', () => {
  it('rechaza páginas que no corresponden a la solicitada o fuera de contrato', () => {
    const request = { pagina: 0, tamano: 1 };
    const bad = [
      undefined, [], { ...PAGE, pagina: 1, tamano: 1 }, { ...PAGE, tamano: 2 }, { ...PAGE, tamano: 1, haySiguiente: 'no' },
      { ...PAGE, tamano: 1, contenido: [ORDER, { ...ORDER, id: 8 }] }, { ...PAGE, tamano: 1, contenido: [{ ...ORDER, valor: 'x' }] },
    ];
    for (const body of bad) expect(() => toOrderReportPage(body, request)).toThrowError(ReportError);
  });

  it('exige orden ascendente por id', () => {
    const body = { contenido: [{ ...ORDER, id: 9 }, ORDER], pagina: 0, tamano: 5, haySiguiente: false };
    expect(() => toOrderReportPage(body, { pagina: 0, tamano: 5 })).toThrowError(ReportError);
  });

  it('perfil: arreglo con cero o un perfil válido', () => {
    expect(toProfileMatch([])).toBeNull();
    expect(toProfileMatch([{ ...PROFILE, extra: true }])).toEqual(PROFILE);
    for (const body of [undefined, {}, [PROFILE, PROFILE], [{ ...PROFILE, id: 'x' }]]) {
      expect(() => toProfileMatch(body)).toThrowError(ReportError);
    }
  });
});
