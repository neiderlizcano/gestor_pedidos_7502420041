import type { Order } from './Order';

/**
 * Reportes de la API (API_REPORTES_PEDIDOS.md y API_REPORTES_USUARIOS.md). Todos se limitan a la
 * cuenta con sesión iniciada: la API toma el propietario del JWT.
 *
 * Los reportes de pedidos son listados filtrados y paginados por id ascendente, sin totales: la
 * API solo indica si hay una página siguiente. Cualquier indicador calculado en la app cubre
 * únicamente los pedidos cargados.
 */

// Fecha de referencia del filtro por rango (lista cerrada de la API)
export type ReportDateBase = 'fecha' | 'fecha_envio' | 'fecha_entrega';
export const REPORT_DATE_BASES: readonly ReportDateBase[] = ['fecha', 'fecha_envio', 'fecha_entrega'];

// GET /api/v1/reportes/pedidos/estado-fechas: todo opcional; límites inclusivos
export interface StateDatesFilter {
  readonly estado: string | null;
  readonly desde: string | null;
  readonly hasta: string | null;
  readonly fechaBase: ReportDateBase;
}

// GET /api/v1/reportes/pedidos/ubicacion: coincidencia exacta; al menos uno presente
export interface LocationFilter {
  readonly pais: string | null;
  readonly departamento: string | null;
  readonly ciudad: string | null;
}

// Página solicitada: pagina desde 0 y tamano entre 1 y 100
export interface ReportPageRequest {
  readonly pagina: number;
  readonly tamano: number;
}

export const REPORT_MAX_PAGE_SIZE = 100;
// Tamaño de página de la app: pocas peticiones sin cargar de más en el móvil
export const REPORT_PAGE_SIZE = 50;

export interface OrderReportPage {
  readonly items: readonly Order[];
  readonly pagina: number;
  readonly tamano: number;
  readonly haySiguiente: boolean;
}

// GET /api/v1/reportes/usuarios/nombre-username
export type ProfileNameField = 'nombre' | 'username';
export type ProfileMatchMode = 'exacta' | 'prefijo';

export interface ProfileNameFilter {
  readonly campo: ProfileNameField;
  readonly termino: string;
  readonly coincidencia: ProfileMatchMode;
}

// GET /api/v1/reportes/usuarios/correo
export interface ProfileEmailFilter {
  readonly correo: string;
}

// Límites del contrato de los reportes de perfil
export const PROFILE_TERM_MAX = 200;
export const PROFILE_EMAIL_MAX = 254;
