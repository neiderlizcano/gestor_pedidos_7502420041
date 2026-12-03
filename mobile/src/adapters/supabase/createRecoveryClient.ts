import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfig } from './createSupabaseClient';

const RECOVERY_STORAGE_PREFIX = 'gestor-pedidos-recovery';

const randomId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Almacenamiento propio de UN cliente de recuperación, solo en memoria y sin relación con el
 * almacenamiento protegido de la sesión de la app.
 *
 * Al descartar el cliente se sella (seal): se vacía y, desde entonces, no guarda ni devuelve nada.
 * Así, una respuesta que llegue después (el SDK guarda la sesión al terminar verifyOtp o
 * updateUser) no puede volver a dejar una sesión de recuperación utilizable.
 */
export class RecoveryMemoryStore {
  private readonly items = new Map<string, string>();
  private sealed = false;

  async getItem(key: string): Promise<string | null> {
    return this.sealed ? null : (this.items.get(key) ?? null);
  }

  async setItem(key: string, value: string): Promise<void> {
    if (!this.sealed) this.items.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.items.delete(key);
  }

  clear(): void {
    this.items.clear();
  }

  seal(): void {
    this.sealed = true;
    this.items.clear();
  }

  get isSealed(): boolean {
    return this.sealed;
  }

  get size(): number {
    return this.items.size;
  }
}

/**
 * Respuesta local que sustituye a cualquier renovación de la sesión de recuperación: no sale a la
 * red. Es un rechazo no reintentable (el SDK no repite la petición) con el mismo formato que GoTrue.
 */
const refreshRefused = () =>
  new Response(
    JSON.stringify({ code: 400, error_code: 'refresh_token_not_found', msg: 'Refresh disabled for password recovery' }),
    { status: 400, headers: { 'Content-Type': 'application/json' } },
  );

const isRefreshRequest = (input: Parameters<typeof fetch>[0]): boolean => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return url.includes('grant_type=refresh_token');
};

export interface RecoveryClient {
  readonly auth: SupabaseClient['auth'];
  readonly storage: RecoveryMemoryStore;
}

/**
 * Libera un cliente de recuperación: sella su almacenamiento en el acto y, cuando terminan las
 * operaciones que aún tenga en curso (`pending`), llama a `auth.dispose()` (interfaz pública del
 * SDK), que cierra su BroadcastChannel y retira su oyente de visibilitychange. No interrumpe esas
 * operaciones: el SDK no las cancela al liberar, y su respuesta ya no se guarda. Nunca lanza.
 */
export async function releaseRecoveryClient(client: RecoveryClient, pending?: Promise<unknown> | null): Promise<void> {
  client.storage.seal();
  if (pending) await pending.catch(() => undefined);
  await client.auth.dispose().catch(() => undefined);
}

/**
 * Fábrica de clientes de Supabase SOLO para recuperar la contraseña. Cada recuperación usa un
 * cliente nuevo con:
 * - almacenamiento propio en memoria y una clave única (tampoco comparte el BroadcastChannel que el
 *   SDK nombra con la clave), así que no comparte sesiones, eventos ni estado con el cliente de la app;
 * - renovación automática y detección de sesión en la URL desactivadas;
 * - flujo implícito: el código OTP no necesita PKCE (con PKCE el SDK guardaría un code verifier);
 * - el mismo transporte con plazo que la app, sin la puerta de plazos de las operaciones de sesión,
 *   y con cualquier renovación bloqueada antes de salir a la red (la sesión de recuperación nunca se
 *   renueva: si vence, hay que pedir otro código).
 */
export function createRecoveryClientFactory(config: SupabaseConfig, fetch?: typeof globalThis.fetch): () => RecoveryClient {
  const base: typeof globalThis.fetch = fetch ?? ((input, init) => globalThis.fetch(input, init));
  const recoveryFetch: typeof globalThis.fetch = (input, init) =>
    isRefreshRequest(input) ? Promise.resolve(refreshRefused()) : base(input, init);
  return () => {
    const storage = new RecoveryMemoryStore();
    const client = createClient(config.url, config.publishableKey, {
      auth: {
        storage,
        storageKey: `${RECOVERY_STORAGE_PREFIX}:${config.projectRef}:${randomId()}`,
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        flowType: 'implicit',
        debug: false,
      },
      global: { fetch: recoveryFetch },
    });
    return { auth: client.auth, storage };
  };
}
