/**
 * ÚNICA dependencia de un detalle interno de supabase-js, aislada aquí.
 *
 * Qué hace el SDK (auth-js 2.119.2, GoTrueClient): tras un refresh fallido por red guarda el fallo
 * durante 60 s (REFRESH_FAILURE_COOLDOWN_MS) en el campo protected `lastRefreshFailure`, asociado al
 * refresh token. Toda vía pública que renueva (getSession, refreshSession, setSession y el renovador
 * automático) pasa por `_callRefreshToken`, que devuelve ese fallo sin llamar al servidor. Solo lo
 * limpian un refresh correcto, el aviso de otra pestaña o el borrado de la sesión. No hay interfaz
 * pública para reintentar antes, así que, con la red de vuelta, «Reintentar» fallaría hasta 60 s.
 *
 * Uso permitido: solo una petición explícita de la persona usuaria («Reintentar»), una por
 * pulsación. Las operaciones automáticas respetan la caché del SDK (evita tormentas de renovación).
 *
 * Control de versión: package.json fija supabase-js exacto (2.119.2, que a su vez fija auth-js
 * 2.119.2). La prueba de auth-network-recovery comprueba la versión instalada contra
 * VERIFIED_AUTH_JS_VERSIONS y el comportamiento. Si el campo no existe o no tiene la forma esperada,
 * no se toca nada (el SDK sigue con su comportamiento normal).
 */
export const VERIFIED_AUTH_JS_VERSIONS: readonly string[] = ['2.119.2'];

type CachedFailure = { refreshToken: unknown; expiresAt: unknown } | null;

function hasExpectedShape(value: unknown): value is CachedFailure {
  if (value === null) return true;
  return typeof value === 'object' && 'refreshToken' in value && 'expiresAt' in value;
}

/**
 * Descarta el fallo de renovación guardado por el SDK. Devuelve true si el campo existía con la
 * forma esperada (y se descartó); false si no se tocó nada.
 */
export function forgetRecentRefreshFailure(auth: object): boolean {
  const client = auth as { lastRefreshFailure?: unknown };
  if (!('lastRefreshFailure' in client) || !hasExpectedShape(client.lastRefreshFailure)) return false;
  client.lastRefreshFailure = null;
  return true;
}
