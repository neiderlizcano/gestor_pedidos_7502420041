import type { ProfileData, UserProfile } from '../../../domain/model/UserProfile';

/**
 * Resultado de eliminar la cuenta. La cuenta ya se eliminó en el servidor en ambos casos;
 * localSessionClosed indica si además se confirmó cerrada la sesión de este dispositivo.
 */
export interface AccountDeletion {
  readonly localSessionClosed: boolean;
}

/**
 * Perfil de la cuenta con sesión iniciada. Solo opera sobre los datos propios: no hay
 * administración de otros usuarios. Los fallos se lanzan como ProfileError.
 */
export interface ProfileUseCases {
  // null si la cuenta todavía no tiene perfil
  load(): Promise<UserProfile | null>;
  create(data: ProfileData): Promise<UserProfile>;
  update(data: ProfileData): Promise<UserProfile>;
  // Elimina la cuenta de Auth, el perfil y los pedidos; después cierra la sesión local
  deleteAccount(): Promise<AccountDeletion>;
}
