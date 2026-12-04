/**
 * Fallos comunes de las operaciones sobre la API REST del backend (perfil y pedidos):
 * - SESSION_REQUIRED: sin sesión vigente o la API rechazó el token (401).
 * - SESSION_CHANGED: la sesión cambió mientras la petición estaba en curso; su resultado se descarta.
 * - FORBIDDEN: la API rechazó la operación (403).
 * - NOT_FOUND: el recurso no existe o no es de la cuenta (404).
 * - CONFLICT: 409 (su significado depende de la operación).
 * - INVALID_DATA: la API rechazó los datos (400) o no cumplen sus reglas antes de enviarlos.
 * - UNAVAILABLE: servicio no disponible o saturado (429, 502, 503).
 * - TIMEOUT: plazo agotado en el dispositivo o en el servidor (504).
 * - NETWORK: no se pudo conectar.
 * - INVALID_RESPONSE: respuesta sin el formato del contrato.
 * - SERVER: cualquier otro código no previsto.
 * - MISCONFIGURED: la app no tiene configurada la API o la autenticación.
 */
export type ApiErrorCode =
  | 'SESSION_REQUIRED'
  | 'SESSION_CHANGED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID_DATA'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'SERVER'
  | 'MISCONFIGURED';

/**
 * Tras una escritura, estos fallos no demuestran que el servidor no la aplicara: la petición pudo
 * llegar y la respuesta perderse o no entenderse. Hay que consultar antes de volver a intentarlo.
 */
export const isUncertainOutcome = (code: ApiErrorCode): boolean =>
  code === 'NETWORK' || code === 'TIMEOUT' || code === 'INVALID_RESPONSE' || code === 'SERVER' || code === 'SESSION_CHANGED';
