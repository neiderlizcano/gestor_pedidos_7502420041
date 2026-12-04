import { ProfileError } from '../../domain/exceptions/ProfileError';
import type { ProfileData, UserProfile } from '../../domain/model/UserProfile';
import type { ProfileGateway } from '../../domain/ports/out/ProfileGateway';
import { ApiRequester, apiErrorCodeFor } from './api-request';
import type { HttpClient } from './HttpClient';
import { toPerfilSolicitud, toUserProfile } from './profile-dto';

const PROFILES_PATH = '/api/v1/usuarios';
const OWN_PROFILE_PATH = '/api/v1/usuarios/me';

// Códigos de error de los controladores de usuarios: la tabla común de la API
export const profileErrorFor = apiErrorCodeFor;

/**
 * Adaptador HTTP del perfil propio (UsuariosControlador y EliminarCuentaControlador del backend).
 * Ninguna ruta lleva parámetros, id ni correo: la API identifica la cuenta por el JWT.
 */
export class ProfileHttpAdapter implements ProfileGateway {
  private readonly api: ApiRequester;

  constructor(http: HttpClient) {
    this.api = new ApiRequester(http, (code) => new ProfileError(code));
  }

  async findOwn(accessToken: string): Promise<UserProfile | null> {
    const response = await this.api.send('GET', OWN_PROFILE_PATH, { bearerToken: accessToken });
    if (response.status === 404) return null;
    return toUserProfile(this.api.expect(response, [200]));
  }

  async create(data: ProfileData, accessToken: string): Promise<UserProfile> {
    const response = await this.api.send('POST', PROFILES_PATH, { bearerToken: accessToken, json: toPerfilSolicitud(data) });
    return toUserProfile(this.api.expect(response, [201]));
  }

  async update(data: ProfileData, accessToken: string): Promise<UserProfile> {
    const response = await this.api.send('PUT', OWN_PROFILE_PATH, { bearerToken: accessToken, json: toPerfilSolicitud(data) });
    return toUserProfile(this.api.expect(response, [200]));
  }

  async deleteAccount(accessToken: string): Promise<void> {
    // Sin cuerpo, parámetros ni Content-Type: el controlador los rechaza con 400
    const response = await this.api.send('DELETE', OWN_PROFILE_PATH, { bearerToken: accessToken });
    this.api.expect(response, [204]);
  }
}
