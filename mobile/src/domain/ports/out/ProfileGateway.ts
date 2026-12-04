import type { ProfileData, UserProfile } from '../../model/UserProfile';

/**
 * Puerto hacia la API REST del perfil propio. Cada operación recibe el token de acceso de la
 * sesión actual; la API identifica la cuenta por ese token, nunca por un id o correo enviado.
 * Los fallos se lanzan como ProfileError.
 */
export interface ProfileGateway {
  // GET /api/v1/usuarios/me. null si la cuenta aún no tiene perfil (404)
  findOwn(accessToken: string): Promise<UserProfile | null>;
  // POST /api/v1/usuarios
  create(data: ProfileData, accessToken: string): Promise<UserProfile>;
  // PUT /api/v1/usuarios/me
  update(data: ProfileData, accessToken: string): Promise<UserProfile>;
  // DELETE /api/v1/usuarios/me: elimina la cuenta de Auth y, en cascada, el perfil y sus pedidos
  deleteAccount(accessToken: string): Promise<void>;
}

// Token de la sesión actual junto a la cuenta a la que pertenece
export interface AccessCredential {
  readonly userId: string;
  readonly accessToken: string;
}

// Puerto hacia el proveedor de identidad: el token sale del adaptador solo para la petición
export interface AccessTokenProvider {
  // null si no hay sesión utilizable
  current(): Promise<AccessCredential | null>;
}
