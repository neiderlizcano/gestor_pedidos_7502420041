import { describe, expect, it } from 'vitest';
import type { Order } from '../../src/domain/model/Order';
import {
  distinctValues, groupOrders, locationIssue, pageIssue, profileEmailIssue, profileNameIssue, stateDatesIssue,
  summarizeOrders, toCents,
} from '../../src/domain/model/report-rules';
import { countLabel, formatCents, isoDaysAgo, isoMonthStart, reportErrorMessage } from '../../src/presentation/reports/report-messages';
import { ReportError } from '../../src/domain/exceptions/ReportError';

const order = (id: number, patch: Partial<Order> = {}): Order => ({
  id, fecha: '2026-05-01', fechaEnvio: '2026-05-02', fechaEntrega: '2026-05-05', cliente: `Cliente ${id}`,
  proveedor: 'Proveedor', valor: '100.00', estado: 'Pendiente', pais: 'Colombia', departamento: 'Bolívar',
  ciudad: 'Cartagena', nomenclaturaVivienda: 'Calle 1', propina: '0.00', ...patch,
});

describe('reglas de los filtros (mismas que la API)', () => {
  it('estado y fechas: todo opcional, rango inclusivo y ordenado', () => {
    expect(stateDatesIssue({ estado: null, desde: null, hasta: null, fechaBase: 'fecha' })).toBeNull();
    expect(stateDatesIssue({ estado: 'Pendiente', desde: '2026-01-01', hasta: '2026-01-01', fechaBase: 'fecha_envio' })).toBeNull();
    expect(stateDatesIssue({ estado: ' ', desde: null, hasta: null, fechaBase: 'fecha' })).toBe('STATE_EMPTY');
    expect(stateDatesIssue({ estado: null, desde: '2026-02-30', hasta: null, fechaBase: 'fecha' })).toBe('DATE_FORMAT');
    expect(stateDatesIssue({ estado: null, desde: '2026-03-02', hasta: '2026-03-01', fechaBase: 'fecha' })).toBe('RANGE_INVERTED');
    expect(stateDatesIssue({ estado: null, desde: null, hasta: null, fechaBase: 'otra' as never })).toBe('DATE_BASE_INVALID');
  });

  it('ubicación: al menos un nivel y ninguno vacío', () => {
    expect(locationIssue({ pais: null, departamento: null, ciudad: null })).toBe('LOCATION_REQUIRED');
    expect(locationIssue({ pais: 'Colombia', departamento: '', ciudad: null })).toBe('LOCATION_EMPTY');
    expect(locationIssue({ pais: null, departamento: null, ciudad: 'Cartagena' })).toBeNull();
  });

  it('perfil por nombre: término no vacío de hasta 200 caracteres, sin recortar', () => {
    expect(profileNameIssue({ campo: 'nombre', termino: '  ', coincidencia: 'prefijo' })).toBe('TERM_REQUIRED');
    expect(profileNameIssue({ campo: 'nombre', termino: 'a'.repeat(201), coincidencia: 'exacta' })).toBe('TERM_TOO_LONG');
    expect(profileNameIssue({ campo: 'username', termino: 'Ana%_!\\', coincidencia: 'prefijo' })).toBeNull();
  });

  it('perfil por correo: obligatorio, con formato y hasta 254 caracteres', () => {
    expect(profileEmailIssue({ correo: '' })).toBe('EMAIL_REQUIRED');
    expect(profileEmailIssue({ correo: 'sin-arroba' })).toBe('EMAIL_FORMAT');
    expect(profileEmailIssue({ correo: `${'a'.repeat(250)}@x.co` })).toBe('EMAIL_TOO_LONG');
    expect(profileEmailIssue({ correo: 'persona@example.invalid' })).toBeNull();
  });

  it('paginación: página ≥ 0 y tamaño entre 1 y 100', () => {
    expect(pageIssue({ pagina: 0, tamano: 100 })).toBeNull();
    for (const page of [{ pagina: -1, tamano: 10 }, { pagina: 0, tamano: 0 }, { pagina: 0, tamano: 101 }, { pagina: 1.5, tamano: 10 }]) {
      expect(pageIssue(page)).toBe('PAGE_INVALID');
    }
  });
});

describe('indicadores sobre los pedidos cargados', () => {
  it('suma en centavos exactos, sin errores de coma flotante', () => {
    expect(toCents('0.10') + toCents('0.20')).toBe(30n);
    expect(toCents('1234.5')).toBe(123450n);
    const summary = summarizeOrders([order(1, { valor: '0.10', propina: '1.00' }), order(2, { valor: '0.20', propina: '0.05' })]);
    expect(summary).toEqual({ count: 2, valueCents: 30n, tipCents: 105n, averageCents: 15n });
  });

  it('promedio redondeado al centavo y nulo sin pedidos', () => {
    expect(summarizeOrders([order(1, { valor: '0.01' }), order(2, { valor: '0.02' })]).averageCents).toBe(2n);
    expect(summarizeOrders([]).averageCents).toBeNull();
  });

  it('agrupa por campo, con más pedidos primero', () => {
    const groups = groupOrders(
      [order(1, { estado: 'Enviado', valor: '10.00' }), order(2), order(3, { valor: '5.50' })],
      (o) => o.estado,
    );
    expect(groups).toEqual([
      { key: 'Pendiente', count: 2, valueCents: 10550n },
      { key: 'Enviado', count: 1, valueCents: 1000n },
    ]);
  });

  it('valores distintos ordenados para los selectores', () => {
    expect(distinctValues([order(1, { ciudad: 'Bogotá' }), order(2), order(3, { ciudad: 'Bogotá' })], (o) => o.ciudad)).toEqual(['Bogotá', 'Cartagena']);
  });
});

describe('formatos de reportes', () => {
  it('importes en pesos colombianos desde centavos', () => {
    expect(formatCents(123456789n)).toBe('$ 1.234.567,89');
    expect(formatCents(5n)).toBe('$ 0,05');
    expect(formatCents(0n)).toBe('$ 0,00');
  });

  it('cantidades y fechas relativas', () => {
    expect(countLabel(1)).toBe('1 pedido');
    expect(countLabel(1200)).toBe('1.200 pedidos');
    const now = new Date(2026, 2, 3);
    expect(isoDaysAgo(0, now)).toBe('2026-03-03');
    expect(isoDaysAgo(6, now)).toBe('2026-02-25');
    expect(isoMonthStart(now)).toBe('2026-03-01');
  });

  it('mensajes de error específicos', () => {
    expect(reportErrorMessage(new ReportError('INVALID_DATA'))).toMatch(/filtros/);
    expect(reportErrorMessage(new ReportError('NETWORK'))).toMatch(/conexión/);
    expect(reportErrorMessage(new Error('x'))).toMatch(/inesperado/);
  });
});
