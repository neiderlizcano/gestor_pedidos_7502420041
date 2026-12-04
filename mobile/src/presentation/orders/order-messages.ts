import type { ApiErrorCode } from '../../domain/exceptions/ApiError';
import { isOrderError } from '../../domain/exceptions/OrderError';
import type { OrderField } from '../../domain/model/Order';
import type { OrderIssue } from '../../domain/model/order-rules';

export type OrderOperation = 'list' | 'load' | 'create' | 'update' | 'delete';

const COMMON: Record<ApiErrorCode, string> = {
  SESSION_REQUIRED: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.',
  SESSION_CHANGED: 'La sesión cambió mientras se completaba la operación. Actualiza para ver el estado real.',
  FORBIDDEN: 'El servidor no permitió la operación.',
  NOT_FOUND: 'Este pedido no existe o no pertenece a tu cuenta.',
  CONFLICT: 'El servidor rechazó la operación por un conflicto. Actualiza e inténtalo de nuevo.',
  INVALID_DATA: 'El servidor rechazó la solicitud. Actualiza e inténtalo de nuevo.',
  UNAVAILABLE: 'El servidor no está disponible en este momento. Inténtalo de nuevo en unos minutos.',
  TIMEOUT: 'El servidor tardó demasiado en responder. Si estaba inactivo puede tardar cerca de un minuto en iniciarse; inténtalo de nuevo.',
  NETWORK: 'No se pudo conectar con el servidor. Revisa tu conexión.',
  INVALID_RESPONSE: 'El servidor respondió de forma inesperada.',
  SERVER: 'El servidor no pudo completar la operación.',
  MISCONFIGURED: 'La aplicación no está configurada para conectarse con el servidor.',
};

// Mensajes que dependen de la operación (el resto son comunes)
const BY_OPERATION: Partial<Record<OrderOperation, Partial<Record<ApiErrorCode, string>>>> = {
  create: { INVALID_DATA: 'El servidor rechazó los datos del pedido. Revisa los campos e inténtalo de nuevo.' },
  update: {
    INVALID_DATA: 'El servidor rechazó los datos del pedido. Revisa los campos e inténtalo de nuevo.',
    NOT_FOUND: 'Este pedido ya no existe o no pertenece a tu cuenta; no se guardaron los cambios.',
  },
  delete: { NOT_FOUND: 'Este pedido ya no existe o no pertenece a tu cuenta.' },
};

export function orderErrorMessage(error: unknown, operation: OrderOperation): string {
  if (!isOrderError(error)) return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  return BY_OPERATION[operation]?.[error.code] ?? COMMON[error.code];
}

// La escritura pudo aplicarse aunque no llegara la confirmación
export const UNCERTAIN_CREATE_MESSAGE =
  'No se pudo confirmar si el pedido se creó. Revisa «Mis pedidos» antes de volver a intentarlo.';
export const UNCERTAIN_UPDATE_MESSAGE =
  'No se pudo confirmar si los cambios se guardaron. Recarga el pedido antes de volver a intentarlo (se perderán los cambios sin guardar).';
export const UNCERTAIN_DELETE_MESSAGE =
  'No se pudo confirmar si el pedido se eliminó. Actualiza antes de volver a intentarlo.';

export const ORDER_CREATED_MESSAGE = 'Pedido creado.';
export const ORDER_UPDATED_MESSAGE = 'Cambios guardados.';
export const ORDER_DELETED_MESSAGE = 'Pedido eliminado.';

export const FIELD_LABELS: Record<OrderField, string> = {
  fecha: 'Fecha del pedido',
  fechaEnvio: 'Fecha de envío',
  fechaEntrega: 'Fecha de entrega',
  cliente: 'Cliente',
  proveedor: 'Proveedor',
  valor: 'Valor',
  estado: 'Estado',
  pais: 'País',
  departamento: 'Departamento',
  ciudad: 'Ciudad',
  nomenclaturaVivienda: 'Nomenclatura de vivienda',
  propina: 'Propina',
};

export function issueMessage(field: OrderField, issue: OrderIssue): string {
  switch (issue) {
    case 'REQUIRED':
      return field === 'fecha' || field === 'fechaEnvio' || field === 'fechaEntrega'
        ? 'Selecciona una fecha.'
        : `Escribe ${FIELD_LABELS[field].toLowerCase()}.`;
    case 'DATE_FORMAT':
      return 'Selecciona una fecha válida.';
    case 'DECIMAL_FORMAT':
      return 'Escribe un número con punto decimal, sin separadores de miles (por ejemplo, 15000.50).';
    case 'MAX_DECIMALS':
      return 'Admite como máximo 2 decimales.';
    case 'MAX_INTEGER_DIGITS':
      return 'Admite como máximo 10 dígitos enteros.';
    case 'VALUE_NOT_POSITIVE':
      return 'El valor debe ser mayor que cero.';
    case 'TIP_NEGATIVE':
      return 'La propina no puede ser negativa.';
    case 'SHIPPING_BEFORE_ORDER':
      return 'La fecha de envío no puede ser anterior a la fecha del pedido.';
    case 'DELIVERY_BEFORE_SHIPPING':
      return 'La fecha de entrega no puede ser anterior a la fecha de envío.';
    case 'STATE_INVALID':
      return 'Elige un estado de la lista.';
  }
}

const MONEY = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DATE = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'UTC' });

// Importe para mostrar («$ 1.234,50»); el valor exacto sigue siendo el texto recibido
export const formatMoney = (amount: string): string => `$ ${MONEY.format(Number(amount))}`;

// Fecha ISO para mostrar, sin desplazamientos por zona horaria
export const formatDate = (iso: string): string => DATE.format(new Date(`${iso}T00:00:00Z`));

// Fecha de hoy en el calendario local, en formato ISO
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
