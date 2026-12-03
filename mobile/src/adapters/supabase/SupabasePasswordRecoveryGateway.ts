import { isAuthError as isSupabaseAuthError } from '@supabase/supabase-js';
import { AuthError, isAuthError } from '../../domain/exceptions/AuthError';
import type { PasswordRecoveryGateway, RecoveryTicket } from '../../domain/ports/out/PasswordRecoveryGateway';
import { releaseRecoveryClient, type RecoveryClient } from './createRecoveryClient';
import { toExpiresAt } from './SupabaseAuthGateway';
import { toAuthError } from './supabase-errors';

/**
 * Tiempo mínimo que le debe quedar a la sesión de recuperación para intentar el cambio. Con menos,
 * el cambio no se envía (habría que renovarla, y la recuperación nunca se renueva).
 */
export const RECOVERY_MIN_REMAINING_MS = 5_000;

type Phase = 'request' | 'verify' | 'update';

const expiredError = () => new AuthError('OTP_INVALID_OR_EXPIRED', 'La recuperación no es válida o caducó.');

/**
 * Traduce los errores al contexto de cada paso. En el cambio de contraseña, una sesión rechazada o
 * ausente significa que la recuperación ya no es válida (el servidor no aplicó el cambio).
 */
function toRecoveryError(error: unknown, phase: Phase): AuthError {
  if (isAuthError(error)) return error;
  const mapped = toAuthError(error);
  const code = isSupabaseAuthError(error) ? (error.code ?? '') : '';
  if (phase === 'request' && code === 'validation_failed') return new AuthError('INVALID_EMAIL', 'Correo no válido.');
  if (phase === 'verify' && (code === 'validation_failed' || mapped.code === 'SESSION_EXPIRED')) return expiredError();
  if (phase === 'update' && mapped.code === 'SESSION_EXPIRED') return expiredError();
  // 422 validation_failed al cambiarla: el servidor rechazó la contraseña (no la aplicó)
  if (phase === 'update' && code === 'validation_failed') return new AuthError('WEAK_PASSWORD', 'Contraseña rechazada.');
  return mapped;
}

const randomId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

interface ActiveRecovery {
  readonly client: RecoveryClient;
  readonly userId: string;
  // Token de la sesión de recuperación, solo en memoria: permite revocarla tras sellar el almacenamiento
  readonly accessToken: string;
  readonly expiresAt: number;
  // Cambio de contraseña en curso con este cliente (se espera antes de liberarlo)
  updating: Promise<unknown> | null;
}

/**
 * Recuperación de contraseña con el contrato de Supabase Auth que usa la Unidad 3 (POST /recover,
 * POST /verify con type=recovery y PUT /user con el token de recuperación), a través de las
 * interfaces públicas del SDK (resetPasswordForEmail, verifyOtp, updateUser y signOut).
 *
 * verifyOtp guarda la sesión que devuelve y avisa PASSWORD_RECOVERY: por eso cada recuperación usa
 * su propio cliente aislado (createRecoveryClient) y la sesión de recuperación nunca llega al
 * almacenamiento ni al estado de la app. Solo vive en memoria, en este adaptador, hasta descartarla.
 *
 * Cada cliente se libera (releaseRecoveryClient) al terminar, fallar o descartarse su operación:
 * el almacenamiento queda sellado en el acto y los recursos del SDK se liberan cuando termina lo
 * que siga en curso con ese cliente.
 */
export class SupabasePasswordRecoveryGateway implements PasswordRecoveryGateway {
  private readonly active = new Map<string, ActiveRecovery>();

  constructor(
    private readonly createClient: () => RecoveryClient,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async requestCode(email: string): Promise<void> {
    const client = this.createClient();
    try {
      // Sin redirectTo: el correo usa la plantilla y la configuración del proyecto
      const { error } = await client.auth.resetPasswordForEmail(email);
      if (error) throw error;
    } catch (error) {
      throw toRecoveryError(error, 'request');
    } finally {
      await releaseRecoveryClient(client);
    }
  }

  async verifyCode(email: string, code: string): Promise<RecoveryTicket> {
    const client = this.createClient();
    let session;
    try {
      const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'recovery' });
      if (error) throw error;
      session = data.session;
    } catch (error) {
      await releaseRecoveryClient(client);
      throw toRecoveryError(error, 'verify');
    }
    const userId = session?.user?.id;
    const accessToken = session?.access_token;
    // Vencimiento efectivo informado por el servidor; sin uno comprobable no se puede usar
    const expiresAt = toExpiresAt(session?.expires_at);
    if (!session || !userId || !accessToken || expiresAt === null || expiresAt <= this.now()) {
      await releaseRecoveryClient(client);
      throw new AuthError('UNKNOWN', 'El servicio no devolvió una recuperación válida.');
    }
    const id = randomId();
    this.active.set(id, { client, userId, accessToken, expiresAt, updating: null });
    return { id, userId, expiresAt };
  }

  async updatePassword(ticket: RecoveryTicket, password: string): Promise<void> {
    const recovery = this.active.get(ticket.id);
    if (!recovery) throw expiredError();
    // No se intenta con la sesión vencida o a punto de vencer: nunca se renueva
    if (ticket.expiresAt - this.now() < RECOVERY_MIN_REMAINING_MS) throw expiredError();
    let user;
    try {
      const request = recovery.client.auth.updateUser({ password });
      recovery.updating = request;
      const { data, error } = await request;
      if (error) throw error;
      user = data.user;
    } catch (error) {
      throw toRecoveryError(error, 'update');
    } finally {
      recovery.updating = null;
    }
    // Respuesta sin el usuario de la recuperación: no se puede afirmar que se cambió
    if (user?.id !== recovery.userId) throw new AuthError('UNKNOWN', 'El servicio no confirmó el cambio.');
  }

  /**
   * Descarte en dos partes independientes:
   * 1. Local, en el acto (síncrono, antes de cualquier espera): se retira del registro y se sella
   *    el almacenamiento del cliente. Desde ese momento ninguna respuesta pendiente (PUT /user,
   *    /verify) puede volver a guardar la sesión, la responda o no el servidor.
   * 2. Remota, después: revocación con el token guardado en memoria (auth.admin.signOut, la misma
   *    petición POST /logout?scope=local que usa signOut del SDK, sin leer el almacenamiento ya
   *    sellado). supabase-js no expone el código HTTP de /logout (trata 401, 403 y 404 como
   *    éxito), así que no se puede confirmar. Con la sesión ya vencida no se envía nada. Su
   *    resultado nunca vuelve a habilitar el almacenamiento.
   * Los recursos del SDK se liberan cuando termina un cambio aún en curso con ese cliente. Cancelar
   * no deshace un cambio que el servidor ya haya aplicado: solo deja de usarse su respuesta.
   */
  async discard(ticket: RecoveryTicket): Promise<void> {
    const recovery = this.active.get(ticket.id);
    if (!recovery) return;
    this.active.delete(ticket.id);
    // 1. Sellado síncrono, antes de cualquier espera
    recovery.client.storage.seal();
    // 2. Revocación remota independiente; nunca lanza y no toca el almacenamiento
    const revocation =
      recovery.expiresAt > this.now()
        ? recovery.client.auth.admin.signOut(recovery.accessToken, 'local').then(
            () => undefined,
            () => undefined,
          )
        : Promise.resolve();
    // Recursos del SDK: cuando terminen el cambio en curso y la revocación
    void releaseRecoveryClient(recovery.client, Promise.all([recovery.updating, revocation]));
    await revocation;
  }
}
