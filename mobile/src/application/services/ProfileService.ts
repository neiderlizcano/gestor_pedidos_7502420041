import { ProfileError, isProfileError } from '../../domain/exceptions/ProfileError';
import type { ProfileData, UserProfile } from '../../domain/model/UserProfile';
import type { AccessTokenProvider } from '../../domain/ports/out/AccessTokenProvider';
import type { ProfileGateway } from '../../domain/ports/out/ProfileGateway';
import type { AccountDeletion, ProfileUseCases } from '../ports/in/profile-use-cases';
import { SessionAuthorizer, type SessionAuth } from './SessionAuthorizer';

// Los campos se envían sin espacios al inicio ni al final; la API exige que no queden vacíos
export const normalizeProfileData = (data: ProfileData): ProfileData => ({
  username: data.username.trim(),
  nombre: data.nombre.trim(),
});

/**
 * Perfil propio sobre la API REST, ligado a la sesión de Auth mediante SessionAuthorizer
 * (sesión vigente de la misma cuenta, resultados descartados si la sesión cambia, revalidación
 * ante un 401 y reintento solo de las consultas). Tras eliminar la cuenta se cierra la sesión local.
 */
export class ProfileService implements ProfileUseCases {
  private readonly session: SessionAuthorizer;

  constructor(
    private readonly gateway: ProfileGateway,
    tokens: AccessTokenProvider,
    private readonly auth: SessionAuth,
    now: () => number = () => Date.now(),
  ) {
    this.session = new SessionAuthorizer(tokens, auth, {
      create: (code) => new ProfileError(code),
      isUnauthorized: (error) => isProfileError(error) && error.code === 'SESSION_REQUIRED',
    }, now);
  }

  load(): Promise<UserProfile | null> {
    return this.session.authorized((token) => this.gateway.findOwn(token), { retryAfterUnauthorized: true, requireSameSessionAfter: true });
  }

  create(data: ProfileData): Promise<UserProfile> {
    const normalized = normalizeProfileData(data);
    return this.session.authorized((token) => this.gateway.create(normalized, token), { requireSameSessionAfter: true });
  }

  update(data: ProfileData): Promise<UserProfile> {
    const normalized = normalizeProfileData(data);
    return this.session.authorized((token) => this.gateway.update(normalized, token), { requireSameSessionAfter: true });
  }

  async deleteAccount(): Promise<AccountDeletion> {
    // authorized comprueba en el mismo turno que esta es la cuenta con sesión vigente
    const userId = this.session.usableUserId();
    await this.session.authorized((token) => this.gateway.deleteAccount(token));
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
}
