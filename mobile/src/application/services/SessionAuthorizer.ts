import type { ApiErrorCode } from '../../domain/exceptions/ApiError';
import { hasUsableSession, type SessionState } from '../../domain/model/AuthSession';
import type { AccessCredential, AccessTokenProvider } from '../../domain/ports/out/AccessTokenProvider';
import type { AuthUseCases } from '../ports/in/auth-use-cases';

export type SessionAuth = Pick<AuthUseCases, 'state' | 'revalidate' | 'signOut'>;

export interface AuthorizedOptions {
  // Solo las consultas (idempotentes) se repiten una vez tras renovar el token por un 401
  readonly retryAfterUnauthorized?: boolean;
  // Comprobar al terminar que la sesión sigue siendo de la misma cuenta
  readonly requireSameSessionAfter?: boolean;
}

// Cómo construye y reconoce sus errores cada funcionalidad (ProfileError, OrderError…)
export interface SessionErrors {
  create(code: Extract<ApiErrorCode, 'SESSION_REQUIRED' | 'SESSION_CHANGED'>): Error;
  // La API rechazó el token (401)
  isUnauthorized(error: unknown): boolean;
}

/**
 * Llamadas a la API ligadas a la sesión de Auth, comunes a perfil y pedidos:
 * - Solo se llama con una sesión vigente, y el token usado debe ser de esa misma cuenta.
 * - Si la sesión cambia de cuenta o se cierra mientras la petición está en curso, el resultado
 *   se descarta (SESSION_CHANGED): nunca se muestran datos a otra sesión.
 * - Ante un 401 se revalida la sesión para que el resto de la app lo vea. Las consultas se
 *   repiten una vez si hay un token nuevo de la misma cuenta; las escrituras no se reenvían.
 */
export class SessionAuthorizer {
  constructor(
    private readonly tokens: AccessTokenProvider,
    private readonly auth: SessionAuth,
    private readonly errors: SessionErrors,
    private readonly now: () => number = () => Date.now(),
  ) {}

  // Cuenta con sesión vigente en este momento, o null
  usableUserId(): string | null {
    const state: SessionState = this.auth.state;
    return state.status === 'signedIn' && hasUsableSession(state, this.now()) ? state.session.user.id : null;
  }

  async authorized<T>(operation: (token: string) => Promise<T>, options: AuthorizedOptions = {}): Promise<T> {
    const userId = this.usableUserId();
    if (!userId) throw this.errors.create('SESSION_REQUIRED');
    const credential = await this.credentialFor(userId);
    const run = async (token: string): Promise<T> => {
      const result = await operation(token);
      if (options.requireSameSessionAfter && !this.stillSignedInAs(userId)) throw this.errors.create('SESSION_CHANGED');
      return result;
    };
    try {
      return await run(credential.accessToken);
    } catch (error) {
      if (!this.errors.isUnauthorized(error)) throw error;
      // 401: el token pudo vencer o la cuenta dejar de estar activa
      await this.auth.revalidate().catch(() => undefined);
      if (!options.retryAfterUnauthorized) throw error;
      const renewed = await this.credentialFor(userId);
      if (renewed.accessToken === credential.accessToken) throw error;
      return run(renewed.accessToken);
    }
  }

  private stillSignedInAs(userId: string): boolean {
    const state = this.auth.state;
    return state.status === 'signedIn' && state.session.user.id === userId;
  }

  private async credentialFor(userId: string): Promise<AccessCredential> {
    let credential: AccessCredential | null;
    try {
      credential = await this.tokens.current();
    } catch {
      credential = null;
    }
    // El token debe ser de la cuenta que la app muestra con sesión, y esta seguir vigente
    if (!credential || !credential.accessToken || credential.userId !== userId || this.usableUserId() !== userId) {
      throw this.errors.create('SESSION_REQUIRED');
    }
    return credential;
  }
}
