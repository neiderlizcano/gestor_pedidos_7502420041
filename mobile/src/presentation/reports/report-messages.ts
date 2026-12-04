import type { ApiErrorCode } from '../../domain/exceptions/ApiError';
import { isReportError } from '../../domain/exceptions/ReportError';
import type { ReportDateBase } from '../../domain/model/Report';
import type { ReportFilterIssue } from '../../domain/model/report-rules';

const MESSAGES: Record<ApiErrorCode, string> = {
  SESSION_REQUIRED: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.',
  SESSION_CHANGED: 'La sesión cambió durante la consulta. Vuelve a consultar.',
  FORBIDDEN: 'El servidor no permitió la consulta.',
  NOT_FOUND: 'El servidor no reconoce este reporte. Verifica que la API esté actualizada.',
  CONFLICT: 'El servidor rechazó la consulta por un conflicto. Inténtalo de nuevo.',
  INVALID_DATA: 'El servidor rechazó los filtros. Revísalos e inténtalo de nuevo.',
  UNAVAILABLE: 'El servidor no está disponible en este momento. Inténtalo de nuevo en unos minutos.',
  TIMEOUT: 'El servidor tardó demasiado en responder. Si estaba inactivo puede tardar cerca de un minuto en iniciarse; inténtalo de nuevo.',
  NETWORK: 'No se pudo conectar con el servidor. Revisa tu conexión.',
  INVALID_RESPONSE: 'El servidor respondió de forma inesperada.',
  SERVER: 'El servidor no pudo completar la consulta.',
  MISCONFIGURED: 'La aplicación no está configurada para conectarse con el servidor.',
};

export function reportErrorMessage(error: unknown): string {
  return isReportError(error) ? MESSAGES[error.code] : 'Ocurrió un error inesperado. Inténtalo de nuevo.';
}

export const FILTER_MESSAGES: Record<ReportFilterIssue, string> = {
  STATE_EMPTY: 'Elige un estado de la lista.',
  DATE_FORMAT: 'Selecciona una fecha válida.',
  RANGE_INVERTED: 'La fecha inicial no puede ser posterior a la final.',
  DATE_BASE_INVALID: 'Elige la fecha de referencia.',
  LOCATION_REQUIRED: 'Elige al menos un país, departamento o ciudad.',
  LOCATION_EMPTY: 'Elige un valor de la lista.',
  TERM_REQUIRED: 'Escribe el texto a buscar.',
  TERM_TOO_LONG: 'Admite como máximo 200 caracteres.',
  EMAIL_REQUIRED: 'Escribe un correo.',
  EMAIL_FORMAT: 'Escribe un correo válido, por ejemplo nombre@dominio.com.',
  EMAIL_TOO_LONG: 'Admite como máximo 254 caracteres.',
  PAGE_INVALID: 'Página no válida.',
};

export const DATE_BASE_LABELS: Record<ReportDateBase, string> = {
  fecha: 'Pedido',
  fecha_envio: 'Envío',
  fecha_entrega: 'Entrega',
};

// Centavos enteros a «$ 1.234,50» sin pasar por números de coma flotante en la suma
export function formatCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const integer = abs / 100n;
  const fraction = Number(abs % 100n);
  const grouped = integer.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const text = `${grouped},${String(fraction).padStart(2, '0')}`;
  return `${negative ? '-' : ''}$ ${text}`;
}

// Número de pedidos en texto
const INTEGER = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
export const countLabel = (count: number): string => (count === 1 ? '1 pedido' : `${INTEGER.format(count)} pedidos`);

// Fecha de hoy y desplazamientos en días, en el calendario local, en formato ISO
export function isoDaysAgo(days: number, now: Date = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isoMonthStart(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
}
