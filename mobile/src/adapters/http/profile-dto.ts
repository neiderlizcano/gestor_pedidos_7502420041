import { ProfileError } from '../../domain/exceptions/ProfileError';
import type { ProfileData, UserProfile } from '../../domain/model/UserProfile';

// Cuerpo de POST /api/v1/usuarios y PUT /api/v1/usuarios/me (PerfilSolicitud): solo estos dos campos.
// La API rechaza cualquier otro (id, email…) con 400.
export interface PerfilSolicitudDto {
  readonly username: string;
  readonly nombre: string;
}

// Respuesta del perfil propio (PerfilRespuesta): sin credenciales, roles ni metadatos de Auth
export interface PerfilRespuestaDto {
  readonly id: string;
  readonly username: string;
  readonly nombre: string;
  readonly email: string;
}

// UUID en forma canónica (la API lo serializa en minúsculas con java.util.UUID)
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const toPerfilSolicitud = (data: ProfileData): PerfilSolicitudDto => ({
  username: data.username,
  nombre: data.nombre,
});

const requiredText = (value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new ProfileError('INVALID_RESPONSE');
  return value;
};

// Valida la respuesta contra el contrato; cualquier desviación es INVALID_RESPONSE
export function toUserProfile(body: unknown): UserProfile {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ProfileError('INVALID_RESPONSE');
  const dto = body as Partial<Record<keyof PerfilRespuestaDto, unknown>>;
  const id = requiredText(dto.id);
  if (!CANONICAL_UUID.test(id)) throw new ProfileError('INVALID_RESPONSE');
  return { id, username: requiredText(dto.username), nombre: requiredText(dto.nombre), email: requiredText(dto.email) };
}
