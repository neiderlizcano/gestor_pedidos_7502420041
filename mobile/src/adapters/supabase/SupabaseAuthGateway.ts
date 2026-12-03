import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { AuthError } from '../../domain/exceptions/AuthError';
import type { AuthSession, RemoteSignOut } from '../../domain/model/AuthSession';
import type { AuthGateway, CurrentSessionOptions, SessionChangeListener } from '../../domain/ports/out/AuthGateway';
import { forgetRecentRefreshFailure } from './sdk-refresh-failure-cache';
import type { SessionRequestGate } from './session-request-gate';
import { isExistingAccountError, toAuthError } from './supabase-errors';

// Subconjunto del cliente que usa el adaptador; facilita las pruebas
export type SupabaseAuthApi = Pick<
  SupabaseClient['auth'],
  'getSession' | 'refreshSession' | 'signInWithPassword' | 'signUp' | 'signOut' | 'onAuthStateChange'
>;

/**
 * Vencimiento en milisegundos. Un número finito distinto de cero es comprobable, aunque esté en
 * el pasado (el propio SDK lo renueva). null significa no comprobable: ausente, 0 (el SDK lo trata
 * como «sin vencimiento»), NaN, Infinity, texto o un valor que desborda al pasarlo a milisegundos.
 */
export function toExpiresAt(expiresAtSeconds: unknown): number | null {
  if (typeof expiresAtSeconds !== 'number' || !Number.isFinite(expiresAtSeconds) || expiresAtSeconds === 0) return null;
  const ms = expiresAtSeconds * 1000;
  return Number.isFinite(ms) ? ms : null;
}

// Solo se copian identificador, correo y vencimiento; los tokens no salen del SDK
export function toDomainSession(session: Session | null): AuthSession | null {
  if (!session?.user) return null;
  return {
    user: { id: session.user.id, email: session.user.email ?? null },
    expiresAt: toExpiresAt(session.expires_at),
  };
}

type SessionResult = { data: { session: Session | null }; error: unknown };

export class SupabaseAuthGateway implements AuthGateway {
  /**
   * readStoredSession lee el valor guardado de la sesión sin pasar por el SDK (a través del mismo
   * almacenamiento protegido que usa el SDK). Sin él, 'storage' recurre a getSession (solo pruebas).
   */
  constructor(
    private readonly auth: SupabaseAuthApi,
    private readonly readStoredSession?: () => Promise<string | null>,
    // Aplica canUseNetwork a las peticiones que emiten sesión hechas por el SDK durante la lectura
    private readonly requestGate?: Pick<SessionRequestGate, 'during'>,
  ) {}

  async currentSession(options: CurrentSessionOptions = {}): Promise<AuthSession | null> {
    // Solo lectura: nunca renueva (avisos del SDK, confirmaciones y comprobaciones)
    if (options.source === 'storage' && this.readStoredSession) return this.peekStored();
    // I3: un refresh que el SDK haría por su cuenta durante esta lectura no empieza fuera de plazo
    if (this.requestGate) return this.requestGate.during(options.canUseNetwork, () => this.readFromProvider(options));
    return this.readFromProvider(options);
  }

  private async readFromProvider(options: CurrentSessionOptions): Promise<AuthSession | null> {
    if (options.retryRecentRefreshFailure) this.forgetRecentRefreshFailure();
    const session = toDomainSession(await this.readSession(() => this.auth.getSession()));
    if (!session || session.expiresAt !== null || !options.forceRefreshIfUnverifiable) return session;
    // Fuera de plazo no se inicia la renovación: la sesión sigue sin vencimiento comprobable
    if (options.canUseNetwork && !options.canUseNetwork()) return session;
    // Vencimiento ausente o inválido: el SDK la daría por vigente y nunca la renovaría.
    // Solo si quien llama lo permite, una única renovación; un fallo de red conserva el refresh token.
    return toDomainSession(await this.readSession(() => this.auth.refreshSession()));
  }

  // Solo «Reintentar»: ver la dependencia aislada en sdk-refresh-failure-cache.ts
  private forgetRecentRefreshFailure(): void {
    forgetRecentRefreshFailure(this.auth);
  }

  private async peekStored(): Promise<AuthSession | null> {
    let raw: string | null;
    try {
      raw = await (this.readStoredSession as () => Promise<string | null>)();
    } catch (error) {
      throw toAuthError(error);
    }
    if (raw === null) return null;
    try {
      return toDomainSession(JSON.parse(raw) as Session);
    } catch {
      // Valor ilegible: el SDK lo descarta al cargarlo; no hay sesión utilizable
      return null;
    }
  }

  private async readSession(call: () => Promise<SessionResult>): Promise<Session | null> {
    let result;
    try {
      result = await call();
    } catch (error) {
      throw toAuthError(error);
    }
    if (result.error) {
      const mapped = toAuthError(result.error);
      // Refresh token rechazado o descartado: el SDK ya borró la sesión
      if (mapped.code === 'SESSION_EXPIRED') return null;
      throw mapped;
    }
    return result.data.session;
  }

  async signInWithPassword(email: string, password: string): Promise<AuthSession> {
    let result;
    try {
      result = await this.auth.signInWithPassword({ email, password });
    } catch (error) {
      throw toAuthError(error);
    }
    if (result.error) throw toAuthError(result.error);
    const session = toDomainSession(result.data.session);
    if (!session) throw new AuthError('UNKNOWN', 'El servicio no devolvió una sesión.');
    return session;
  }

  async signUp(email: string, password: string): Promise<AuthSession | null> {
    let result;
    try {
      // Sin emailRedirectTo: el enlace de confirmación usa la URL configurada en el proyecto
      result = await this.auth.signUp({ email, password });
    } catch (error) {
      throw toAuthError(error);
    }
    // Correo ya registrado: misma respuesta que un registro pendiente, para no revelar la cuenta
    if (result.error && isExistingAccountError(result.error)) return null;
    if (result.error) throw toAuthError(result.error);
    // Con confirmación por correo el SDK no devuelve sesión (ni guarda nada)
    return toDomainSession(result.data.session);
  }

  async signOut(): Promise<RemoteSignOut> {
    // Se consulta antes para distinguir "no había nada que revocar"
    let hadSession = true;
    try {
      hadSession = (await this.auth.getSession()).data.session !== null;
    } catch {
      // Si no se puede saber, se asume que había sesión
    }

    // 'local' borra la sesión de este dispositivo antes de llamar al servidor.
    // Si ese borrado falla, el SDK relanza el error del almacenamiento: es un fallo local.
    let result;
    try {
      result = await this.auth.signOut({ scope: 'local' });
    } catch (error) {
      throw toAuthError(error);
    }
    // Un error devuelto (429, 5xx, sin red) es del servidor: lo local ya se borró.
    // No se reclasifica como STORAGE; el servicio comprueba igualmente lo guardado.
    if (!hadSession && !result.error) return 'notRequired';
    // Sin error tampoco hay confirmación: supabase-js 2.119 trata 401, 403 y 404 de /logout
    // como éxito y no expone el código HTTP. Sin evidencia fiable, se informa no confirmado.
    return 'unconfirmed';
  }

  onSessionChange(listener: SessionChangeListener): () => void {
    // El evento solo avisa; nunca se usa la sesión que trae (puede llegar tarde)
    const { data } = this.auth.onAuthStateChange((event) => {
      if (event !== 'INITIAL_SESSION') listener();
    });
    return () => data.subscription.unsubscribe();
  }
}
