import { ORDER_FIELDS, isCatalogState, type OrderData, type OrderField } from './Order';

/**
 * Reglas de un pedido, las mismas que aplica la API (Pedido.java y PedidoSolicitud) y la base de
 * datos: todos los campos obligatorios, fechas ISO ordenadas, importes NUMERIC(12,2) sin redondeo,
 * valor > 0 y propina ≥ 0. El estado debe ser del catálogo o, al editar, el recibido del servidor.
 */
export type OrderIssue =
  | 'REQUIRED'
  | 'DATE_FORMAT'
  | 'DECIMAL_FORMAT'
  | 'MAX_DECIMALS'
  | 'MAX_INTEGER_DIGITS'
  | 'VALUE_NOT_POSITIVE'
  | 'TIP_NEGATIVE'
  | 'SHIPPING_BEFORE_ORDER'
  | 'DELIVERY_BEFORE_SHIPPING'
  | 'STATE_INVALID';

export type OrderIssues = Partial<Record<OrderField, OrderIssue>>;

const DATE_FIELDS: readonly OrderField[] = ['fecha', 'fechaEnvio', 'fechaEntrega'];
const AMOUNT_FIELDS: readonly OrderField[] = ['valor', 'propina'];
// NUMERIC(12,2): como máximo 10 dígitos enteros
const MAX_INTEGER_DIGITS = 10;

// Fecha de calendario real en formato AAAA-MM-DD
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;

function amountIssue(field: OrderField, value: string): OrderIssue | null {
  if (!DECIMAL.test(value)) return 'DECIMAL_FORMAT';
  const negative = value.startsWith('-');
  const [integerPart, fraction = ''] = value.replace('-', '').split('.');
  // Los ceros finales no son decimales significativos (12.500 = 12.50); no se redondea nada más
  if (fraction.replace(/0+$/, '').length > 2) return 'MAX_DECIMALS';
  if (integerPart.replace(/^0+/, '').length > MAX_INTEGER_DIGITS) return 'MAX_INTEGER_DIGITS';
  const isZero = /^0*$/.test(integerPart) && /^0*$/.test(fraction);
  if (field === 'valor' && (negative || isZero)) return 'VALUE_NOT_POSITIVE';
  if (field === 'propina' && negative && !isZero) return 'TIP_NEGATIVE';
  return null;
}

/**
 * Problemas de cada campo. `originalState` es el estado recibido al editar: se admite aunque no
 * esté en el catálogo. Los textos se juzgan sin espacios al inicio ni al final.
 */
export function validateOrderData(data: OrderData, originalState: string | null = null): OrderIssues {
  const issues: OrderIssues = {};
  for (const field of ORDER_FIELDS) {
    const value = data[field].trim();
    if (field === 'estado') {
      if (!data.estado || (!isCatalogState(data.estado) && data.estado !== originalState)) issues.estado = 'STATE_INVALID';
    } else if (!value) {
      issues[field] = 'REQUIRED';
    } else if (DATE_FIELDS.includes(field)) {
      if (!isIsoDate(value)) issues[field] = 'DATE_FORMAT';
    } else if (AMOUNT_FIELDS.includes(field)) {
      const issue = amountIssue(field, value);
      if (issue) issues[field] = issue;
    }
  }
  // Las fechas ISO válidas se comparan como texto
  const { fecha, fechaEnvio, fechaEntrega } = data;
  if (!issues.fecha && !issues.fechaEnvio && fechaEnvio < fecha) issues.fechaEnvio = 'SHIPPING_BEFORE_ORDER';
  if (!issues.fechaEnvio && !issues.fechaEntrega && fechaEntrega < fechaEnvio) issues.fechaEntrega = 'DELIVERY_BEFORE_SHIPPING';
  return issues;
}

export const hasIssues = (issues: OrderIssues): boolean => Object.keys(issues).length > 0;

// Importe válido en su forma canónica de dos decimales, sin pasar por números de coma flotante
export function canonicalAmount(value: string): string {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const [integerPart, fraction = ''] = trimmed.replace('-', '').split('.');
  const integer = integerPart.replace(/^0+(?=\d)/, '');
  const cents = fraction.replace(/0+$/, '').padEnd(2, '0');
  const result = `${integer}.${cents}`;
  return negative && !/^0\.00$/.test(result) ? `-${result}` : result;
}

/**
 * Datos listos para enviar: textos sin espacios al inicio ni al final (los reportes filtran por
 * igualdad exacta) e importes en forma canónica. El estado se envía literal: debe coincidir con el
 * catálogo o con el valor original del servidor.
 */
export function normalizeOrderData(data: OrderData): OrderData {
  return {
    fecha: data.fecha.trim(),
    fechaEnvio: data.fechaEnvio.trim(),
    fechaEntrega: data.fechaEntrega.trim(),
    cliente: data.cliente.trim(),
    proveedor: data.proveedor.trim(),
    valor: canonicalAmount(data.valor),
    estado: data.estado,
    pais: data.pais.trim(),
    departamento: data.departamento.trim(),
    ciudad: data.ciudad.trim(),
    nomenclaturaVivienda: data.nomenclaturaVivienda.trim(),
    propina: canonicalAmount(data.propina),
  };
}
