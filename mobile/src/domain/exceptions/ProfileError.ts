/**
 * Fallos de las operaciones del perfil propio:
 * - SESSION_REQUIRED: sin sesión vigente o la API rechazó el token (401).
 * - SESSION_CHANGED: la sesión cambió mientras la petición estaba en curso; su resultado se descarta.
 * - FORBIDDEN: la API rechazó la operación (403).
 * - NOT_FOUND: la cuenta no tiene perfil (404).
 * - CONFLICT: 409. Al crear: ya existe un perfil para la cuenta o su correo. Al eliminar: el
 *   servicio de cuentas no pudo completar la eliminación por un conflicto propio.
 * - INVALID_DATA: la API rechazó los datos (400).
 * - UNAVAILABLE: servicio no disponible o saturado (429, 502, 503).
 * - TIMEOUT: plazo agotado en el dispositivo o en el servidor (504).
 * - NETWORK: no se pudo conectar.
 * - INVALID_RESPONSE: respuesta sin el formato del contrato.
 * - SERVER: cualquier otro código no previsto.
 * - MISCONFIGURED: la app no tiene configurada la API o la autenticación.
 */
export type ProfileErrorCode =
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

export class ProfileError extends Error {
  constructor(readonly code: ProfileErrorCode) {
    super(`Operación de perfil fallida: ${code}`);
    this.name = 'ProfileError';
  }
}

export const isProfileError = (error: unknown): error is ProfileError => error instanceof ProfileError;

/**
 * Tras una escritura, estos fallos no demuestran que el servidor no la aplicara: la petición pudo
 * llegar y la respuesta perderse o no entenderse. Hay que consultar antes de volver a intentarlo.
 */
export const isUncertainOutcome = (code: ProfileErrorCode): boolean =>
  code === 'NETWORK' || code === 'TIMEOUT' || code === 'INVALID_RESPONSE' || code === 'SERVER' || code === 'SESSION_CHANGED';
