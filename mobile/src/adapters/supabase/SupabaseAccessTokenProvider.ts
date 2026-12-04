import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccessCredential, AccessTokenProvider } from '../../domain/ports/out/AccessTokenProvider';

export type SupabaseSessionReader = Pick<SupabaseClient['auth'], 'getSession'>;

/**
 * Token de acceso de la sesión actual para llamar a la API. Lee a través del SDK, que renueva por
 * su cuenta un token vencido, y del almacenamiento protegido por la barrera de sesión: una sesión
 * provisional o bloqueada (I5) nunca se devuelve. Cualquier fallo se trata como sin sesión.
 */
export class SupabaseAccessTokenProvider implements AccessTokenProvider {
  constructor(private readonly auth: SupabaseSessionReader) {}

  async current(): Promise<AccessCredential | null> {
    try {
      const { data, error } = await this.auth.getSession();
      const session = data.session;
      if (error || !session?.user?.id || typeof session.access_token !== 'string' || !session.access_token) return null;
      return { userId: session.user.id, accessToken: session.access_token };
    } catch {
      return null;
    }
  }
}

// Sin autenticación configurada nunca hay token
export const NO_ACCESS_TOKENS: AccessTokenProvider = { current: () => Promise.resolve(null) };
