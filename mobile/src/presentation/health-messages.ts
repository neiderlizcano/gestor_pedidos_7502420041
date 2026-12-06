import type { ApiStatus, ServiceState } from '../domain/model/ApiStatus';

export type Tone = 'success' | 'warning' | 'danger';

export interface HealthMessage {
  readonly title: string;
  readonly detail: string;
  readonly tone: Tone;
}

const MESSAGES: Record<ServiceState, HealthMessage> = {
  UP: { title: 'Disponible', detail: 'El servidor responde correctamente.', tone: 'success' },
  DOWN: { title: 'Servicio caído', detail: 'El servidor respondió, pero informa que no está operativo.', tone: 'danger' },
  UNAVAILABLE: {
    title: 'Servicio no disponible',
    detail: 'Espera unos segundos y vuelve a comprobar la conexión.',
    tone: 'warning',
  },
  NOT_FOUND: {
    title: 'Diagnóstico no disponible',
    detail: 'La aplicación no pudo consultar el estado del servidor.',
    tone: 'danger',
  },
  HTTP_ERROR: { title: 'Error del servidor', detail: 'El servidor devolvió una respuesta inesperada.', tone: 'danger' },
  INVALID_RESPONSE: {
    title: 'Respuesta no válida',
    detail: 'El servidor respondió con un formato que la aplicación no reconoce.',
    tone: 'danger',
  },
  TIMEOUT: {
    title: 'Tiempo de espera agotado',
    detail: 'El servidor tardó demasiado en responder. Inténtalo de nuevo.',
    tone: 'warning',
  },
  CONNECTION_ERROR: {
    title: 'Sin conexión',
    detail: 'No se pudo contactar al servidor. Verifica tu conexión a internet.',
    tone: 'danger',
  },
  MISCONFIGURED: {
    title: 'Configuración inválida',
    detail: 'Esta versión de la aplicación no puede conectarse al servidor.',
    tone: 'danger',
  },
};

export function describeHealth(status: Pick<ApiStatus, 'state' | 'httpStatus'>): HealthMessage {
  return MESSAGES[status.state];
}
