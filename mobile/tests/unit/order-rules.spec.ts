import { describe, expect, it } from 'vitest';
import { ORDER_STATES, isCatalogState, type OrderData } from '../../src/domain/model/Order';
import {
  canonicalAmount, hasIssues, isIsoDate, normalizeOrderData, validateOrderData,
} from '../../src/domain/model/order-rules';
import {
  FIELD_LABELS, formatDate, formatMoney, issueMessage, orderErrorMessage, todayIso,
} from '../../src/presentation/orders/order-messages';
import { OrderError } from '../../src/domain/exceptions/OrderError';

const VALID: OrderData = {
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
  propina: '0',
};
const withData = (patch: Partial<OrderData>): OrderData => ({ ...VALID, ...patch });

describe('reglas del pedido (mismas que la API)', () => {
  it('un pedido completo y ordenado no tiene problemas', () => {
    expect(validateOrderData(VALID)).toEqual({});
    expect(hasIssues(validateOrderData(VALID))).toBe(false);
  });

  it('todos los campos son obligatorios; los espacios no cuentan', () => {
    const empty = Object.fromEntries(Object.keys(VALID).map((k) => [k, '  '])) as unknown as OrderData;
    const issues = validateOrderData(empty);
    expect(issues.cliente).toBe('REQUIRED');
    expect(issues.fecha).toBe('REQUIRED');
    expect(issues.valor).toBe('REQUIRED');
    expect(issues.estado).toBe('STATE_INVALID');
    expect(Object.keys(issues)).toHaveLength(12);
  });

  it('fechas: calendario real en AAAA-MM-DD', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    for (const bad of ['2023-02-29', '2026-13-01', '2026-5-1', '01/05/2026', '2026-05-01T00:00']) {
      expect(isIsoDate(bad)).toBe(false);
    }
    expect(validateOrderData(withData({ fecha: '2026-02-30' })).fecha).toBe('DATE_FORMAT');
  });

  it('fecha ≤ envío ≤ entrega; las fechas iguales se admiten', () => {
    expect(validateOrderData(withData({ fechaEnvio: '2026-04-30' })).fechaEnvio).toBe('SHIPPING_BEFORE_ORDER');
    expect(validateOrderData(withData({ fechaEntrega: '2026-05-01' })).fechaEntrega).toBe('DELIVERY_BEFORE_SHIPPING');
    expect(validateOrderData(withData({ fechaEnvio: '2026-05-01', fechaEntrega: '2026-05-01' }))).toEqual({});
  });

  it('importes NUMERIC(12,2): formato, decimales y dígitos enteros', () => {
    expect(validateOrderData(withData({ valor: '1.234,50' })).valor).toBe('DECIMAL_FORMAT');
    expect(validateOrderData(withData({ valor: '1e3' })).valor).toBe('DECIMAL_FORMAT');
    expect(validateOrderData(withData({ valor: '10.123' })).valor).toBe('MAX_DECIMALS');
    expect(validateOrderData(withData({ valor: '10.120' }))).toEqual({});
    expect(validateOrderData(withData({ valor: '12345678901' })).valor).toBe('MAX_INTEGER_DIGITS');
    expect(validateOrderData(withData({ valor: '9999999999.99' }))).toEqual({});
  });

  it('valor > 0 y propina ≥ 0', () => {
    expect(validateOrderData(withData({ valor: '0.00' })).valor).toBe('VALUE_NOT_POSITIVE');
    expect(validateOrderData(withData({ valor: '-5' })).valor).toBe('VALUE_NOT_POSITIVE');
    expect(validateOrderData(withData({ valor: '0.01' }))).toEqual({});
    expect(validateOrderData(withData({ propina: '-1' })).propina).toBe('TIP_NEGATIVE');
    expect(validateOrderData(withData({ propina: '-0' }))).toEqual({});
  });

  it('estado: catálogo de la Unidad 3 o, al editar, el recibido del servidor', () => {
    expect(ORDER_STATES).toEqual(['Pendiente', 'En preparación', 'Enviado', 'Entregado', 'Cancelado']);
    expect(isCatalogState('Enviado')).toBe(true);
    expect(validateOrderData(withData({ estado: 'En reparto' })).estado).toBe('STATE_INVALID');
    expect(validateOrderData(withData({ estado: 'En reparto' }), 'En reparto')).toEqual({});
    expect(validateOrderData(withData({ estado: 'Otro' }), 'En reparto').estado).toBe('STATE_INVALID');
    // El estado se compara literal (no se recorta)
    expect(validateOrderData(withData({ estado: ' Pendiente' })).estado).toBe('STATE_INVALID');
  });

  it('normaliza: textos recortados, importes canónicos y estado literal', () => {
    const normalized = normalizeOrderData(
      withData({ cliente: '  Ana  ', ciudad: ' Valledupar ', valor: '0150.5', propina: '-0', estado: 'En reparto' }),
    );
    expect(normalized).toMatchObject({ cliente: 'Ana', ciudad: 'Valledupar', valor: '150.50', propina: '0.00', estado: 'En reparto' });
    expect(canonicalAmount('7')).toBe('7.00');
    expect(canonicalAmount('7.100')).toBe('7.10');
    expect(canonicalAmount('0.5')).toBe('0.50');
  });
});

describe('mensajes y formatos de pedidos', () => {
  it('cada problema tiene un mensaje específico en español', () => {
    expect(issueMessage('cliente', 'REQUIRED')).toBe('Escribe cliente.');
    expect(issueMessage('fechaEnvio', 'REQUIRED')).toBe('Selecciona una fecha.');
    expect(issueMessage('propina', 'TIP_NEGATIVE')).toMatch(/negativa/);
    expect(issueMessage('estado', 'STATE_INVALID')).toMatch(/estado/);
    expect(FIELD_LABELS.nomenclaturaVivienda).toBe('Nomenclatura de vivienda');
  });

  it('los errores dependen de la operación cuando hace falta', () => {
    expect(orderErrorMessage(new OrderError('NOT_FOUND'), 'load')).toMatch(/no existe o no pertenece/);
    expect(orderErrorMessage(new OrderError('NOT_FOUND'), 'update')).toMatch(/no se guardaron/);
    expect(orderErrorMessage(new OrderError('INVALID_DATA'), 'create')).toMatch(/Revisa los campos/);
    expect(orderErrorMessage(new OrderError('NETWORK'), 'list')).toMatch(/conexión/);
    expect(orderErrorMessage(new Error('x'), 'list')).toMatch(/inesperado/);
  });

  it('formatea importes y fechas sin desplazamientos de zona horaria', () => {
    expect(formatMoney('1234.50')).toMatch(/^\$ 1\.234,50$/);
    expect(formatDate('2026-05-01')).toMatch(/1/);
    expect(formatDate('2026-05-01')).toMatch(/2026/);
    expect(todayIso(new Date(2026, 0, 9, 23, 59))).toBe('2026-01-09');
  });
});
