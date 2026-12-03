import { isAuthApiError, isAuthError as isSupabaseAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { AuthError, isAuthError } from '../../domain/exceptions/AuthError';
import { AUTH_NOT_SENT_MESSAGE, AUTH_TIMEOUT_MESSAGE } from './auth-fetch';

const SESSION_CODES = new Set([
  'session_expired',
  'session_not_found',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'bad_jwt',
]);

const EXISTING_ACCOUNT_CODES = new Set(['user_already_exists', 'email_exists']);

// Correo ya registrado: el registro lo trata como pendiente para no revelar que existe
export function isExistingAccountError(error: unknown): boolean {
  return isSupabaseAuthError(error) && EXISTING_ACCOUNT_CODES.has(error.code ?? '');
}

// Traduce errores del SDK sin copiar su mensaje, que podría incluir datos de la cuenta
export function toAuthError(error: unknown): AuthError {
  if (isAuthError(error)) return error;
  if (isAuthRetryableFetchError(error)) {
    // El transporte de Auth marca así el plazo agotado (ver auth-fetch.ts) y la petición no
    // enviada porque la operación de la app ya venció (ver session-request-gate.ts)
    return error.message === AUTH_TIMEOUT_MESSAGE || error.message === AUTH_NOT_SENT_MESSAGE
      ? new AuthError('TIMEOUT', 'El servicio de autenticación tardó demasiado en responder.')
      : new AuthError('NETWORK', 'No se pudo contactar al servicio de autenticación.');
  }
  if (!isSupabaseAuthError(error)) return new AuthError('UNKNOWN', 'Error inesperado de autenticación.');

  const code = error.code ?? '';
  if (code === 'invalid_credentials' || error.name === 'AuthInvalidCredentialsError') {
    return new AuthError('INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.');
  }
  if (code === 'email_not_confirmed') return new AuthError('EMAIL_NOT_CONFIRMED', 'El correo aún no está confirmado.');
  // Registro
  if (code === 'weak_password' || error.name === 'AuthWeakPasswordError') {
    return new AuthError('WEAK_PASSWORD', 'La contraseña no cumple los requisitos del servicio.');
  }
  if (code === 'email_address_invalid' || code === 'email_address_not_authorized') {
    return new AuthError('INVALID_EMAIL', 'El servicio no acepta ese correo.');
  }
  if (code === 'signup_disabled' || code === 'email_provider_disabled') {
    return new AuthError('SIGNUP_DISABLED', 'El registro no está disponible.');
  }
  // Recuperación de contraseña (GoTrue usa otp_expired también para un código incorrecto)
  if (code === 'otp_expired' || code === 'otp_disabled') {
    return new AuthError('OTP_INVALID_OR_EXPIRED', 'El código no es válido o caducó.');
  }
  if (code === 'same_password') return new AuthError('SAME_PASSWORD', 'La contraseña nueva es igual a la anterior.');
  if (error.status === 429 || code.startsWith('over_')) {
    return new AuthError('RATE_LIMITED', 'Demasiados intentos. Espera un momento.');
  }
  // AuthRefreshDiscardedError: el commit guard del SDK descartó una renovación porque se cerró sesión
  if (SESSION_CODES.has(code) || error.name === 'AuthSessionMissingError' || error.name === 'AuthRefreshDiscardedError') {
    return new AuthError('SESSION_EXPIRED', 'La sesión expiró.');
  }
  // Versiones antiguas del servidor no envían código para credenciales inválidas
  if (isAuthApiError(error) && error.status === 400 && /invalid login credentials/i.test(error.message)) {
    return new AuthError('INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.');
  }
  return new AuthError('UNKNOWN', 'Error inesperado de autenticación.');
}
