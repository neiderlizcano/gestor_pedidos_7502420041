import type { SupabaseClient } from '@supabase/supabase-js';
import type { SessionBarrier } from '../../domain/ports/out/SessionBarrier';
import type { InspectableSessionStore } from '../../domain/ports/out/SessionStore';
import { GuardedSessionStore } from '../storage/GuardedSessionStore';
import { createSupabaseClient, provisionalSessionKey, type SupabaseClientOptions, type SupabaseConfig } from './createSupabaseClient';
import { SessionRequestGate } from './session-request-gate';
import { SupabaseAuthGateway } from './SupabaseAuthGateway';

export interface SupabaseAuth {
  readonly client: SupabaseClient;
  readonly gateway: SupabaseAuthGateway;
  readonly sessionBarrier: SessionBarrier;
}

/**
 * Único cableado de Auth: el SDK solo recibe el almacenamiento protegido por la barrera, y la
 * pasarela y el servicio usan esa misma instancia. Así ninguna parte lee la sesión provisional
 * sin pasar por la barrera. Todas las peticiones del SDK pasan por SessionRequestGate, que la
 * pasarela usa para aplicar el plazo de la operación de la app a las renovaciones del SDK.
 */
export function createSupabaseAuth(
  config: SupabaseConfig,
  store: InspectableSessionStore,
  options: SupabaseClientOptions,
): SupabaseAuth {
  const guarded = new GuardedSessionStore(store, options.storageKey, provisionalSessionKey(options.storageKey));
  const gate = new SessionRequestGate();
  const baseFetch: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const client = createSupabaseClient(config, guarded, { ...options, fetch: gate.wrap(baseFetch) });
  const gateway = new SupabaseAuthGateway(client.auth, () => guarded.getItem(options.storageKey), gate);
  return { client, gateway, sessionBarrier: guarded };
}
