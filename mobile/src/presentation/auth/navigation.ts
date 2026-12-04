import { hasUsableSession, hasVerifiableExpiry, type SessionState } from '../../domain/model/AuthSession';

/**
 * Acceso de cada ruta:
 * - public: siempre visible (diagnóstico, acerca de); no espera a la sesión.
 * - guest: solo sin sesión (login, registro, recuperación de contraseña).
 * - private: solo con sesión. Es el valor por defecto si una ruta no lo declara.
 */
export type RouteAccess = 'public' | 'guest' | 'private';

export const HOME_PATH = '/inicio';
export const LOGIN_PATH = '/login';
export const REGISTER_PATH = '/registro';
export const RECOVER_PATH = '/recuperar';
export const PROFILE_PATH = '/perfil';
export const APPEARANCE_PATH = '/perfil/apariencia';
export const ORDERS_PATH = '/pedidos';
export const NEW_ORDER_PATH = '/pedidos/nuevo';
export const orderDetailPath = (id: number): string => `${ORDERS_PATH}/${id}`;
export const orderEditPath = (id: number): string => `${ORDERS_PATH}/${id}/editar`;
export const REPORTS_PATH = '/reportes';
export const REPORT_STATE_DATES_PATH = '/reportes/pedidos/estado-fechas';
export const REPORT_LOCATION_PATH = '/reportes/pedidos/ubicacion';
export const REPORT_PROFILE_NAME_PATH = '/reportes/perfil/nombre';
export const REPORT_PROFILE_EMAIL_PATH = '/reportes/perfil/correo';

// Identificador de pedido de una ruta (/pedidos/:id); null si no es un entero positivo
export function parseOrderId(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,15}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export interface RouteTarget {
  readonly fullPath: string;
  readonly query: Record<string, unknown>;
  readonly access: RouteAccess;
}

export interface NavigationRedirect {
  readonly path: string;
  readonly query?: Record<string, string>;
}

export type NavigationDecision = true | NavigationRedirect;

const GUEST_PATHS = [LOGIN_PATH, REGISTER_PATH, RECOVER_PATH];

// Solo rutas internas de la app; evita redirecciones abiertas y bucles hacia login
export function safeRedirect(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  const path = raw.split(/[?#]/)[0];
  if (GUEST_PATHS.includes(path)) return null;
  return raw;
}

// Estados transitorios (inicializando, renovando o cerrando sesión): no se navega todavía
export const isPendingState = (state: SessionState): boolean =>
  state.status === 'initializing' || state.status === 'refreshing' || state.status === 'signingOut';

/**
 * Decide si se puede entrar en una ruta. Una ruta privada exige una sesión vigente según
 * el reloj (`now`): con el token vencido no se entra, aunque el SDK no haya avisado aún.
 */
export function decideNavigation(to: RouteTarget, state: SessionState, now: number = Date.now()): NavigationDecision {
  if (to.access === 'public') return true;
  const signedIn = state.status === 'signedIn';
  if (to.access === 'private') {
    if (hasUsableSession(state, now)) return true;
    // Se recuerda a dónde iba, salvo que fuera el inicio
    return to.fullPath === HOME_PATH || to.fullPath === '/'
      ? { path: LOGIN_PATH }
      : { path: LOGIN_PATH, query: { redirect: to.fullPath } };
  }
  return signedIn ? { path: safeRedirect(to.query.redirect) ?? HOME_PATH } : true;
}

/**
 * Tras un cambio de sesión (login, logout, expiración), dice a dónde mover la vista actual.
 * Devuelve null si no hay que moverse o si la sesión aún se está inicializando o renovando
 * (la vista privada oculta su contenido mientras tanto).
 */
export function routeAfterStateChange(
  current: RouteTarget | null,
  state: SessionState,
  now: number = Date.now(),
): NavigationRedirect | null {
  if (!current || isPendingState(state)) return null;
  // Una sesión vencida que aún no cambió de estado se revalida; no se expulsa por adelantado.
  // Sin vencimiento comprobable no hay nada que esperar: se trata como sin acceso.
  if (state.status === 'signedIn' && hasVerifiableExpiry(state.session)) {
    const decision = decideNavigation(current, state, Number.NEGATIVE_INFINITY);
    return decision === true ? null : decision;
  }
  const decision = decideNavigation(current, state, now);
  return decision === true ? null : decision;
}
