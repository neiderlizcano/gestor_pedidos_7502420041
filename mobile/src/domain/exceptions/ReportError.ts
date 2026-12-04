import type { ApiErrorCode } from './ApiError';

/**
 * Fallos de los reportes (códigos comunes de la API, ver ApiError). INVALID_DATA incluye los
 * filtros que no cumplen las reglas del contrato y se rechazan antes de enviarlos.
 */
export type ReportErrorCode = ApiErrorCode;

export class ReportError extends Error {
  constructor(readonly code: ReportErrorCode) {
    super(`Consulta de reporte fallida: ${code}`);
    this.name = 'ReportError';
  }
}

export const isReportError = (error: unknown): error is ReportError => error instanceof ReportError;
