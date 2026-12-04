import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MemorySessionStore } from '../adapters/storage/MemorySessionStore';
import { NativeSecureSessionStore } from '../adapters/storage/NativeSecureSessionStore';
import { createAuthFetch, resolveCancellableFetch } from '../adapters/supabase/auth-fetch';
import { createSupabaseAuth } from '../adapters/supabase/createSupabaseAuth';
import { authStorageKey } from '../adapters/supabase/createSupabaseClient';
import { MisconfiguredAuthGateway } from '../adapters/supabase/MisconfiguredAuthGateway';
import { MisconfiguredPasswordRecoveryGateway } from '../adapters/supabase/MisconfiguredPasswordRecoveryGateway';
import { NO_ACCESS_TOKENS, SupabaseAccessTokenProvider } from '../adapters/supabase/SupabaseAccessTokenProvider';
import type { AuthUseCases } from '../application/ports/in/auth-use-cases';
import type { PasswordRecoveryUseCases } from '../application/ports/in/password-recovery-use-cases';
import { AuthApplicationService } from '../application/services/AuthApplicationService';
import { closeRecoveredSession } from '../application/services/close-recovered-session';
import { PasswordRecoveryService } from '../application/services/PasswordRecoveryService';
import type { AuthGateway } from '../domain/ports/out/AuthGateway';
import type { PasswordRecoveryGateway } from '../domain/ports/out/PasswordRecoveryGateway';
import type { AccessTokenProvider } from '../domain/ports/out/AccessTokenProvider';
import type { SessionBarrier } from '../domain/ports/out/SessionBarrier';
import { readPublicEnv } from './public-env';
import { resolveSupabaseConfig } from './supabase-config';

/**
 * Plazos de Auth (configurables aquí).
 * - requestMs: plazo total de cada petición HTTP; al agotarse se cancela la conexión.
 * - operationMs: plazo para que la app reciba respuesta de una operación (por ejemplo, el
 *   arranque). El SDK puede reintentar por su cuenta un refresh durante unos 30 s, así que
 *   este plazo devuelve el control antes y deja el estado recuperable ("Reintentar").
 */
export const AUTH_TIMEOUTS = { requestMs: 10_000, operationMs: 15_000 } as const;

const isNative = Capacitor.isNativePlatform();

// La renovación la hace el propio SDK; en Android solo se pausa en segundo plano
function bindAutoRefreshToAppState(client: SupabaseClient): void {
  if (!isNative) return;
  void App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
}

interface AuthWiring {
  readonly gateway: AuthGateway;
  // Barrera de sesión provisional: el mismo almacenamiento protegido que usa el SDK
  readonly sessionBarrier?: SessionBarrier;
  // Recuperación de contraseña por OTP (clientes de Supabase aislados del de la sesión)
  readonly passwordRecovery: PasswordRecoveryGateway;
  // Token de la sesión actual para la API REST (perfil)
  readonly accessTokens: AccessTokenProvider;
}

function createAuthWiring(): AuthWiring {
  try {
    // Solo la lista cerrada de variables públicas, ya validada en el build
    const config = resolveSupabaseConfig(readPublicEnv());
    const fetch = createAuthFetch({ baseFetch: resolveCancellableFetch(), timeoutMs: AUTH_TIMEOUTS.requestMs });
    // Android: almacenamiento cifrado y clave estable. Navegador: memoria propia y clave por pestaña
    const store = isNative ? new NativeSecureSessionStore() : new MemorySessionStore();
    const storageKey = isNative ? authStorageKey(config.projectRef) : authStorageKey(config.projectRef, crypto.randomUUID());
    // El SDK solo recibe el almacenamiento protegido por la barrera
    const { client, gateway, sessionBarrier, passwordRecovery } = createSupabaseAuth(config, store, { storageKey, fetch });
    bindAutoRefreshToAppState(client);
    return { gateway, sessionBarrier, passwordRecovery, accessTokens: new SupabaseAccessTokenProvider(client.auth) };
  } catch (error) {
    // Solo el nombre del error, nunca la configuración
    console.error('Autenticación sin configurar:', error instanceof Error ? error.name : 'Error');
    return {
      gateway: new MisconfiguredAuthGateway(),
      passwordRecovery: new MisconfiguredPasswordRecoveryGateway(),
      accessTokens: NO_ACCESS_TOKENS,
    };
  }
}

const wiring = createAuthWiring();
export const authUseCases: AuthUseCases = new AuthApplicationService(wiring.gateway, {
  operationTimeoutMs: AUTH_TIMEOUTS.operationMs,
  ...(wiring.sessionBarrier ? { sessionBarrier: wiring.sessionBarrier } : {}),
});

export const accessTokens: AccessTokenProvider = wiring.accessTokens;

export const passwordRecoveryUseCases: PasswordRecoveryUseCases = new PasswordRecoveryService(wiring.passwordRecovery, {
  closeLocalSession: closeRecoveredSession(authUseCases),
});

// Al volver al primer plano se revalida: el token pudo vencer con la app pausada
function revalidateOnResume(): void {
  const revalidate = () => void authUseCases.revalidate().catch(() => undefined);
  if (isNative) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) revalidate();
    });
  } else if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') revalidate();
    });
  }
}
revalidateOnResume();
