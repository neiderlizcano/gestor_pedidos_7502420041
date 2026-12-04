import { ReportError } from '../../domain/exceptions/ReportError';
import type { OrderReportPage, ReportPageRequest } from '../../domain/model/Report';
import type { UserProfile } from '../../domain/model/UserProfile';
import { toOrder } from './order-dto';
import { toUserProfile } from './profile-dto';

const invalid = (): ReportError => new ReportError('INVALID_RESPONSE');

// Reutiliza el mapeador validado de otro contrato; cualquier desviación es INVALID_RESPONSE
function strict<T>(map: () => T): T {
  try {
    return map();
  } catch {
    throw invalid();
  }
}

/**
 * Respuesta de los reportes de pedidos (ReportePedidosRespuesta): contenido con los mismos campos
 * que PedidoRespuesta, sin propietario, y la página solicitada. Debe corresponder a la página
 * pedida y no traer más elementos que su tamaño.
 */
export function toOrderReportPage(body: unknown, request: ReportPageRequest): OrderReportPage {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw invalid();
  const dto = body as Record<string, unknown>;
  const { contenido, pagina, tamano, haySiguiente } = dto;
  if (!Array.isArray(contenido) || typeof haySiguiente !== 'boolean') throw invalid();
  if (pagina !== request.pagina || tamano !== request.tamano || contenido.length > request.tamano) throw invalid();
  const items = contenido.map((item) => strict(() => toOrder(item)));
  // El orden es estable por id ascendente
  for (let i = 1; i < items.length; i += 1) if (items[i].id <= items[i - 1].id) throw invalid();
  return { items, pagina, tamano, haySiguiente };
}

// Reportes de perfil: arreglo con cero o un perfil (el propio)
export function toProfileMatch(body: unknown): UserProfile | null {
  if (!Array.isArray(body) || body.length > 1) throw invalid();
  return body.length === 0 ? null : strict(() => toUserProfile(body[0]));
}
