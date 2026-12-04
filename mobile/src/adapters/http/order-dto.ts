import { OrderError } from '../../domain/exceptions/OrderError';
import type { Order, OrderData } from '../../domain/model/Order';
import { isIsoDate } from '../../domain/model/order-rules';

// Cuerpo de POST /api/v1/pedidos y PUT /api/v1/pedidos/{id} (PedidoSolicitud). Nunca lleva id ni
// propietario: la API los ignora y toma la cuenta del JWT.
export interface PedidoSolicitudDto {
  readonly fecha: string;
  readonly fechaEnvio: string;
  readonly fechaEntrega: string;
  readonly cliente: string;
  readonly proveedor: string;
  readonly valor: number;
  readonly estado: string;
  readonly pais: string;
  readonly departamento: string;
  readonly ciudad: string;
  readonly nomenclaturaVivienda: string;
  readonly propina: number;
}

// Respuesta de pedido (PedidoRespuesta): los datos editables y el id, sin el propietario
export interface PedidoRespuestaDto extends Omit<PedidoSolicitudDto, 'valor' | 'propina'> {
  readonly id: number;
  readonly valor: number | string;
  readonly propina: number | string;
}

/**
 * Los importes viajan como número JSON (BigDecimal en la API). Los datos ya están validados y en
 * forma canónica de dos decimales; con NUMERIC(12,2) caben de sobra en la precisión de un double,
 * así que el número enviado es exactamente el escrito.
 */
export const toPedidoSolicitud = (data: OrderData): PedidoSolicitudDto => ({
  fecha: data.fecha,
  fechaEnvio: data.fechaEnvio,
  fechaEntrega: data.fechaEntrega,
  cliente: data.cliente,
  proveedor: data.proveedor,
  valor: Number(data.valor),
  estado: data.estado,
  pais: data.pais,
  departamento: data.departamento,
  ciudad: data.ciudad,
  nomenclaturaVivienda: data.nomenclaturaVivienda,
  propina: Number(data.propina),
});

const invalid = (): OrderError => new OrderError('INVALID_RESPONSE');

const requiredText = (value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '') throw invalid();
  return value;
};

const isoDate = (value: unknown): string => {
  if (typeof value !== 'string' || !isIsoDate(value)) throw invalid();
  return value;
};

// Importe del contrato (como mucho dos decimales) en texto con dos decimales exactos
const amount = (value: unknown): string => {
  const number = typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) throw invalid();
  const fixed = number.toFixed(2);
  if (Number(fixed) !== number) throw invalid();
  return fixed;
};

// Valida un pedido de la respuesta contra el contrato; cualquier desviación es INVALID_RESPONSE
export function toOrder(body: unknown): Order {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw invalid();
  const dto = body as Partial<Record<keyof PedidoRespuestaDto, unknown>>;
  if (typeof dto.id !== 'number' || !Number.isSafeInteger(dto.id) || dto.id <= 0) throw invalid();
  return {
    id: dto.id,
    fecha: isoDate(dto.fecha),
    fechaEnvio: isoDate(dto.fechaEnvio),
    fechaEntrega: isoDate(dto.fechaEntrega),
    cliente: requiredText(dto.cliente),
    proveedor: requiredText(dto.proveedor),
    valor: amount(dto.valor),
    estado: requiredText(dto.estado),
    pais: requiredText(dto.pais),
    departamento: requiredText(dto.departamento),
    ciudad: requiredText(dto.ciudad),
    nomenclaturaVivienda: requiredText(dto.nomenclaturaVivienda),
    propina: amount(dto.propina),
  };
}

// Lista de GET /api/v1/pedidos: un arreglo (posiblemente vacío) de pedidos válidos
export function toOrderList(body: unknown): Order[] {
  if (!Array.isArray(body)) throw invalid();
  return body.map(toOrder);
}
