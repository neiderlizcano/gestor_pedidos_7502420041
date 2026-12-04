import { NetworkError } from '../../domain/exceptions/errors';
import { ProfileError, type ProfileErrorCode } from '../../domain/exceptions/ProfileError';
import type { ProfileData, UserProfile } from '../../domain/model/UserProfile';
import type { ProfileGateway } from '../../domain/ports/out/ProfileGateway';
import type { HttpClient, HttpMethod, HttpRequestOptions, HttpResponse } from './HttpClient';
import { toPerfilSolicitud, toUserProfile } from './profile-dto';

const PROFILES_PATH = '/api/v1/usuarios';
const OWN_PROFILE_PATH = '/api/v1/usuarios/me';

// Códigos de error de los controladores de usuarios (ProblemDetail) y de la pasarela de Render
export function profileErrorFor(status: number): ProfileErrorCode {
  switch (status) {
    case 400:
      return 'INVALID_DATA';
    case 401:
      return 'SESSION_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
    case 502:
    case 503:
      return 'UNAVAILABLE';
    case 504:
      return 'TIMEOUT';
    default:
      return 'SERVER';
  }
}

/**
 * Adaptador HTTP del perfil propio (UsuariosControlador y EliminarCuentaControlador del backend).
 * Ninguna ruta lleva parámetros, id ni correo: la API identifica la cuenta por el JWT.
 */
export class ProfileHttpAdapter implements ProfileGateway {
  constructor(private readonly http: HttpClient) {}

  async findOwn(accessToken: string): Promise<UserProfile | null> {
    const response = await this.send('GET', OWN_PROFILE_PATH, { bearerToken: accessToken });
    if (response.status === 404) return null;
    return toUserProfile(this.expect(response, [200]));
  }

  async create(data: ProfileData, accessToken: string): Promise<UserProfile> {
    const response = await this.send('POST', PROFILES_PATH, { bearerToken: accessToken, json: toPerfilSolicitud(data) });
    return toUserProfile(this.expect(response, [201]));
  }

  async update(data: ProfileData, accessToken: string): Promise<UserProfile> {
    const response = await this.send('PUT', OWN_PROFILE_PATH, { bearerToken: accessToken, json: toPerfilSolicitud(data) });
    return toUserProfile(this.expect(response, [200]));
  }

  async deleteAccount(accessToken: string): Promise<void> {
    // Sin cuerpo, parámetros ni Content-Type: el controlador los rechaza con 400
    const response = await this.send('DELETE', OWN_PROFILE_PATH, { bearerToken: accessToken });
    this.expect(response, [204]);
  }

  private async send(method: HttpMethod, path: string, options: HttpRequestOptions): Promise<HttpResponse> {
    try {
      return await this.http.request(method, path, options);
    } catch (error) {
      throw new ProfileError(error instanceof NetworkError && error.reason === 'timeout' ? 'TIMEOUT' : 'NETWORK');
    }
  }

  // Devuelve el cuerpo si el código es el del contrato; otro 2xx es una respuesta no prevista
  private expect(response: HttpResponse, success: readonly number[]): unknown {
    if (success.includes(response.status)) return response.body;
    if (response.status >= 200 && response.status < 300) throw new ProfileError('INVALID_RESPONSE');
    throw new ProfileError(profileErrorFor(response.status));
  }
}
