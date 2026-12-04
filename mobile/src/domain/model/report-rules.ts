import type { Order } from './Order';
import { isIsoDate } from './order-rules';
import {
  PROFILE_EMAIL_MAX, PROFILE_TERM_MAX, REPORT_DATE_BASES, REPORT_MAX_PAGE_SIZE,
  type LocationFilter, type ProfileEmailFilter, type ProfileNameFilter, type ReportPageRequest, type StateDatesFilter,
} from './Report';

/**
 * Reglas de los filtros, las mismas que aplica la API (FiltroEstadoFechas, FiltroUbicacion,
 * FiltroNombreUsername, FiltroCorreo y PaginacionReporte). Un filtro inválido no se envía.
 */
export type ReportFilterIssue =
  | 'STATE_EMPTY'
  | 'DATE_FORMAT'
  | 'RANGE_INVERTED'
  | 'DATE_BASE_INVALID'
  | 'LOCATION_REQUIRED'
  | 'LOCATION_EMPTY'
  | 'TERM_REQUIRED'
  | 'TERM_TOO_LONG'
  | 'EMAIL_REQUIRED'
  | 'EMAIL_FORMAT'
  | 'EMAIL_TOO_LONG'
  | 'PAGE_INVALID';

const blank = (value: string): boolean => value.trim() === '';

export function stateDatesIssue(filter: StateDatesFilter): ReportFilterIssue | null {
  if (filter.estado !== null && blank(filter.estado)) return 'STATE_EMPTY';
  if (!REPORT_DATE_BASES.includes(filter.fechaBase)) return 'DATE_BASE_INVALID';
  if ((filter.desde !== null && !isIsoDate(filter.desde)) || (filter.hasta !== null && !isIsoDate(filter.hasta))) {
    return 'DATE_FORMAT';
  }
  if (filter.desde !== null && filter.hasta !== null && filter.desde > filter.hasta) return 'RANGE_INVERTED';
  return null;
}

export function locationIssue(filter: LocationFilter): ReportFilterIssue | null {
  const values = [filter.pais, filter.departamento, filter.ciudad];
  if (values.every((value) => value === null)) return 'LOCATION_REQUIRED';
  if (values.some((value) => value !== null && blank(value))) return 'LOCATION_EMPTY';
  return null;
}

export function profileNameIssue(filter: ProfileNameFilter): ReportFilterIssue | null {
  // El término se envía literal (la API no lo recorta), pero no puede estar en blanco
  if (blank(filter.termino)) return 'TERM_REQUIRED';
  if (filter.termino.length > PROFILE_TERM_MAX) return 'TERM_TOO_LONG';
  return null;
}

// Formato práctico de correo: parte local, @ y dominio con punto, sin espacios
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function profileEmailIssue(filter: ProfileEmailFilter): ReportFilterIssue | null {
  if (blank(filter.correo)) return 'EMAIL_REQUIRED';
  if (filter.correo.length > PROFILE_EMAIL_MAX) return 'EMAIL_TOO_LONG';
  if (!EMAIL.test(filter.correo)) return 'EMAIL_FORMAT';
  return null;
}

export function pageIssue(page: ReportPageRequest): ReportFilterIssue | null {
  const valid = Number.isSafeInteger(page.pagina) && page.pagina >= 0
    && Number.isSafeInteger(page.tamano) && page.tamano >= 1 && page.tamano <= REPORT_MAX_PAGE_SIZE;
  return valid ? null : 'PAGE_INVALID';
}

/**
 * Indicadores calculados sobre los pedidos cargados (nunca sobre totales que la API no da).
 * Los importes se suman en centavos enteros: los textos tienen siempre dos decimales.
 */
export interface OrderGroup {
  readonly key: string;
  readonly count: number;
  readonly valueCents: bigint;
}

export interface OrderSummary {
  readonly count: number;
  readonly valueCents: bigint;
  readonly tipCents: bigint;
  // Promedio de valor por pedido, redondeado al centavo (null sin pedidos)
  readonly averageCents: bigint | null;
}

export function toCents(amount: string): bigint {
  const negative = amount.startsWith('-');
  const [integer, fraction = ''] = amount.replace('-', '').split('.');
  const cents = BigInt(integer || '0') * 100n + BigInt((fraction + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function summarizeOrders(orders: readonly Order[]): OrderSummary {
  let valueCents = 0n;
  let tipCents = 0n;
  for (const order of orders) {
    valueCents += toCents(order.valor);
    tipCents += toCents(order.propina);
  }
  const count = orders.length;
  // Redondeo a la mitad hacia arriba (importes positivos)
  const averageCents = count === 0 ? null : (valueCents * 2n + BigInt(count)) / (2n * BigInt(count));
  return { count, valueCents, tipCents, averageCents };
}

// Agrupa por un campo de texto; orden: más pedidos primero y, a igualdad, alfabético
export function groupOrders(orders: readonly Order[], key: (order: Order) => string): OrderGroup[] {
  const groups = new Map<string, { count: number; valueCents: bigint }>();
  for (const order of orders) {
    const name = key(order);
    const group = groups.get(name) ?? { count: 0, valueCents: 0n };
    group.count += 1;
    group.valueCents += toCents(order.valor);
    groups.set(name, group);
  }
  return [...groups.entries()]
    .map(([name, group]) => ({ key: name, ...group }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, 'es'));
}

// Valores distintos de un campo en los pedidos propios, ordenados para un selector
export function distinctValues(orders: readonly Order[], key: (order: Order) => string): string[] {
  return [...new Set(orders.map(key))].sort((a, b) => a.localeCompare(b, 'es'));
}
