import { ProfileError, isProfileError } from '../../domain/exceptions/ProfileError';
import { hasUsableSession, type SessionState } from '../../domain/model/AuthSession';
import type { ProfileData, UserProfile } from '../../domain/model/UserProfile';
import type { AccessCredential, AccessTokenProvider, ProfileGateway } from '../../domain/ports/out/ProfileGateway';
import type { AuthUseCases } from '../ports/in/auth-use-cases';
import type { AccountDeletion, ProfileUseCases } from '../ports/in/profile-use-cases';

type SessionAuth = Pick<AuthUseCases, 'state' | 'revalidate' | 'signOut'>;

interface AuthorizedOptions {
  // Solo las consultas (idempotentes) se repiten una vez tras renovar el token por un 401
  readonly retryAfterUnauthorized?: boolean;
  // Comprobar al terminar que la sesión sigue siendo de la misma cuenta
  readonly requireSameSessionAfter?: boolean;
}

const sessionRequired = () => new ProfileError('SESSION_REQUIRED');

// Los campos se envían sin espacios al inicio ni al final; la API exige que no queden vacíos
export const normalizeProfileData = (data: ProfileData): ProfileData => ({
  username: data.username.trim(),
  nombre: data.nombre.trim(),
});

/**
 * Perfil propio sobre la API REST, ligado a la sesión de Auth:
 * - Solo se pide con una sesión vigente, y el token usado debe ser de esa misma cuenta.
 * - Si la sesión cambia de cuenta o se cierra mientras la petición está en curso, el resultado
 *   se descarta (SESSION_CHANGED): nunca se muestran datos a otra sesión.
 * - Ante un 401 se revalida la sesión para que el resto de la app lo vea. Las consultas se
 *   repiten una vez si hay un token nuevo de la misma cuenta; las escrituras no se reenvían.
 * - Tras eliminar la cuenta se cierra la sesión local.
 */
export class ProfileService implements ProfileUseCases {
  constructor(
    private readonly gateway: ProfileGateway,
    private readonly tokens: AccessTokenProvider,
    private readonly auth: SessionAuth,
    private readonly now: () => number = () => Date.now(),
  ) {}

  load(): Promise<UserProfile | null> {
    return this.authorized((token) => this.gateway.findOwn(token), { retryAfterUnauthorized: true, requireSameSessionAfter: true });
  }

  create(data: ProfileData): Promise<UserProfile> {
    const normalized = normalizeProfileData(data);
    return this.authorized((token) => this.gateway.create(normalized, token), { requireSameSessionAfter: true });
  }

  update(data: ProfileData): Promise<UserProfile> {
    const normalized = normalizeProfileData(data);
    return this.authorized((token) => this.gateway.update(normalized, token), { requireSameSessionAfter: true });
  }

  async deleteAccount(): Promise<AccountDeletion> {
    // authorized comprueba en el mismo turno que esta es la cuenta con sesión vigente
    const userId = this.usableUserId();
    await this.authorized((token) => this.gateway.deleteAccount(token));
    // La cuenta ya no existe en el servidor: se cierra la sesión local, salvo que la app muestre ya
    // la sesión de otra cuenta (esa no se toca)
    const state = this.auth.state;
    if (state.status === 'signedIn' && state.session.user.id !== userId) return { localSessionClosed: true };
    try {
      await this.auth.signOut();
      return { localSessionClosed: true };
    } catch {
      return { localSessionClosed: false };
    }
  }

  private usableUserId(): string | null {
    const state: SessionState = this.auth.state;
    return state.status === 'signedIn' && hasUsableSession(state, this.now()) ? state.session.user.id : null;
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
      throw sessionRequired();
    }
    return credential;
  }

  private async authorized<T>(operation: (token: string) => Promise<T>, options: AuthorizedOptions = {}): Promise<T> {
    const userId = this.usableUserId();
    if (!userId) throw sessionRequired();
    const credential = await this.credentialFor(userId);
    const run = async (token: string): Promise<T> => {
      const result = await operation(token);
      if (options.requireSameSessionAfter && !this.stillSignedInAs(userId)) throw new ProfileError('SESSION_CHANGED');
      return result;
    };
    try {
      return await run(credential.accessToken);
    } catch (error) {
      if (!isProfileError(error) || error.code !== 'SESSION_REQUIRED') throw error;
      // 401: el token pudo vencer o la cuenta dejar de estar activa
      await this.auth.revalidate().catch(() => undefined);
      if (!options.retryAfterUnauthorized) throw error;
      const renewed = await this.credentialFor(userId);
      if (renewed.accessToken === credential.accessToken) throw error;
      return run(renewed.accessToken);
    }
  }
}
