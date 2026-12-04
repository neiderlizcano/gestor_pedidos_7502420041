import type { ApiErrorCode } from '../../domain/exceptions/ApiError';
import { NetworkError } from '../../domain/exceptions/errors';
import type { HttpClient, HttpMethod, HttpRequestOptions, HttpResponse } from './HttpClient';

// Códigos de error de los controladores del backend (ProblemDetail) y de la pasarela de Render
export function apiErrorCodeFor(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'INVALID_DATA';
    case 401:
      return 'SESSION_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
    case 502:
    case 503:
      return 'UNAVAILABLE';
    case 504:
      return 'TIMEOUT';
    default:
      return 'SERVER';
  }
}

/**
 * Llamadas a la API REST comunes a todos los adaptadores: cada uno indica cómo construir su
 * propio error a partir del código (ProfileError, OrderError…).
 */
export class ApiRequester {
  constructor(
    private readonly http: HttpClient,
    private readonly toError: (code: ApiErrorCode) => Error,
  ) {}

  // Un fallo de red o de plazo se traduce a NETWORK o TIMEOUT
  async send(method: HttpMethod, path: string, options: HttpRequestOptions): Promise<HttpResponse> {
    try {
      return await this.http.request(method, path, options);
    } catch (error) {
      throw this.toError(error instanceof NetworkError && error.reason === 'timeout' ? 'TIMEOUT' : 'NETWORK');
    }
  }

  // Devuelve el cuerpo si el código es el del contrato; otro 2xx es una respuesta no prevista
  expect(response: HttpResponse, success: readonly number[]): unknown {
    if (success.includes(response.status)) return response.body;
    if (response.status >= 200 && response.status < 300) throw this.toError('INVALID_RESPONSE');
    throw this.toError(apiErrorCodeFor(response.status));
  }
}
