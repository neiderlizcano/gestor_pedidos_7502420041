import type { RouteLocationNormalized, Router } from 'vue-router';
import type { AuthUseCases } from '../../application/ports/in/auth-use-cases';
import { isSessionExpired } from '../../domain/model/AuthSession';
import { decideNavigation, routeAfterStateChange, type RouteAccess, type RouteTarget } from './navigation';
import { waitForSettled } from './session-state';

declare module 'vue-router' {
  interface RouteMeta {
    access?: RouteAccess;
  }
}

// Ruta actual en el formato que usan las decisiones de navegación
export function toRouteTarget(route: RouteLocationNormalized): RouteTarget | null {
  // START_LOCATION todavía no corresponde a ninguna ruta
  if (route.matched.length === 0) return null;
  return { fullPath: route.fullPath, query: route.query, access: route.meta.access ?? 'private' };
}

export interface GuardOptions {
  readonly now?: () => number;
}

/**
 * Guarda de rutas. Las públicas no esperan. El resto espera a que termine la inicialización
 * o la renovación en curso; si la sesión tiene el token vencido, la revalida antes de decidir.
 */
export function installAuthGuard(router: Router, auth: AuthUseCases, options: GuardOptions = {}): void {
  const now = options.now ?? (() => Date.now());
  router.beforeEach(async (to: RouteLocationNormalized) => {
    const target = toRouteTarget(to);
    if (!target || target.access === 'public') return true;
    let state = await waitForSettled(auth);
    if (target.access === 'private' && state.status === 'signedIn' && isSessionExpired(state.session, now())) {
      // Si falla o agota el plazo, el estado ya refleja el motivo
      state = await auth.revalidate().catch(() => auth.state);
    }
    return decideNavigation(target, state, now());
  });
}

// Mueve la vista actual cuando cambia la sesión (login, logout, expiración). Devuelve la baja.
export function followSessionChanges(router: Router, auth: AuthUseCases, options: GuardOptions = {}): () => void {
  const now = options.now ?? (() => Date.now());
  return auth.subscribe((state) => {
    const decision = routeAfterStateChange(toRouteTarget(router.currentRoute.value), state, now());
    if (decision) void router.replace(decision);
  });
}
