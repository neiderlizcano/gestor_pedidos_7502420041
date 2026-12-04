import type { ApiErrorCode } from './ApiError';

export { isUncertainOutcome } from './ApiError';

/**
 * Fallos de las operaciones del perfil propio (códigos comunes de la API, ver ApiError). En el perfil:
 * - NOT_FOUND: la cuenta no tiene perfil (404).
 * - CONFLICT: 409. Al crear: ya existe un perfil para la cuenta o su correo. Al eliminar: el
 *   servicio de cuentas no pudo completar la eliminación por un conflicto propio.
 */
export type ProfileErrorCode = ApiErrorCode;

export class ProfileError extends Error {
  constructor(readonly code: ProfileErrorCode) {
    super(`Operación de perfil fallida: ${code}`);
    this.name = 'ProfileError';
  }
}

export const isProfileError = (error: unknown): error is ProfileError => error instanceof ProfileError;
