import type { AuthErrorCode } from '../exceptions/AuthError';

// Datos de sesión que necesita la app; los tokens se quedan en el adaptador
export interface AuthUser {
  readonly id: string;
  readonly email: string | null;
}

export interface AuthSession {
  readonly user: AuthUser;
  /**
   * Vencimiento del token de acceso en milisegundos desde época.
   * null significa "no verificable" (ausente o inválido), nunca "sin vencimiento":
   * una sesión así no da acceso privado hasta renovarse o volver a autenticarse.
   */
  readonly expiresAt: number | null;
}

export type SessionState =
  | { readonly status: 'initializing' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly session: AuthSession }
  // El token de acceso venció y se está confirmando o renovando: sin acceso privado mientras tanto
  | { readonly status: 'refreshing' }
  // Cierre de sesión en curso: sin acceso privado desde que empieza hasta que se verifica
  | { readonly status: 'signingOut' }
  // No se pudo confirmar el estado guardado (red, plazo o almacenamiento): sin acceso privado
  | { readonly status: 'unavailable'; readonly reason: AuthErrorCode };

// Vencimiento comprobable: un número finito (descarta null, NaN e Infinity)
export const hasVerifiableExpiry = (session: AuthSession): boolean =>
  typeof session.expiresAt === 'number' && Number.isFinite(session.expiresAt);

// Vigente solo con un vencimiento comprobable y futuro según el reloj del dispositivo
export const isSessionValidAt = (session: AuthSession, now: number): boolean =>
  hasVerifiableExpiry(session) && (session.expiresAt as number) > now;

// Vencida o no verificable: en ambos casos hay que renovar antes de dar acceso
export const isSessionExpired = (session: AuthSession, now: number): boolean => !isSessionValidAt(session, now);

// Sesión que permite mostrar contenido privado ahora mismo
export const hasUsableSession = (state: SessionState, now: number): boolean =>
  state.status === 'signedIn' && isSessionValidAt(state.session, now);

/**
 * Qué se sabe de la revocación en el servidor una vez cerrada la sesión local:
 * - confirmed: hay evidencia fiable de que el servidor revocó la sesión (invalida el refresh
 *   token). Aun así, los JWT de acceso ya emitidos siguen siendo válidos hasta que vencen.
 * - unconfirmed: no se puede verificar (error, sin red, o una respuesta que el proveedor no expone).
 * - notRequired: no había sesión que revocar.
 * El fallo del borrado local no es un valor de este tipo: se informa como AuthError STORAGE.
 */
export type RemoteSignOut = 'confirmed' | 'unconfirmed' | 'notRequired';

export interface SignOutResult {
  // Solo se devuelve cuando lo guardado se comprobó vacío: sesión local cerrada y verificada
  readonly localSession: 'closedAndVerified';
  readonly remoteSignOut: RemoteSignOut;
}

/**
 * Resultado del registro:
 * - signedIn: el proyecto no exige confirmar el correo y la sesión quedó guardada.
 * - confirmationRequired: hay que confirmar el correo antes de entrar. Por privacidad,
 *   Supabase responde igual si el correo ya estaba registrado.
 */
export type SignUpResult =
  | { readonly status: 'signedIn'; readonly session: AuthSession }
  | { readonly status: 'confirmationRequired'; readonly email: string };

export const isSignedIn = (state: SessionState): state is Extract<SessionState, { status: 'signedIn' }> =>
  state.status === 'signedIn';
