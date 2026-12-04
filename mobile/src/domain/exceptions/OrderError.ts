import type { ApiErrorCode } from './ApiError';

/**
 * Fallos de las operaciones sobre los pedidos propios (códigos comunes de la API, ver ApiError).
 * En pedidos, NOT_FOUND significa que el pedido no existe o no es de la cuenta: la API responde
 * el mismo 404 en ambos casos. INVALID_DATA incluye los datos rechazados antes de enviarlos.
 */
export type OrderErrorCode = ApiErrorCode;

export class OrderError extends Error {
  constructor(readonly code: OrderErrorCode) {
    super(`Operación de pedido fallida: ${code}`);
    this.name = 'OrderError';
  }
}

export const isOrderError = (error: unknown): error is OrderError => error instanceof OrderError;
