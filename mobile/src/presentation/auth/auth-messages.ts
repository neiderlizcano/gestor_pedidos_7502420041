import { isAuthError, type AuthErrorCode } from '../../domain/exceptions/AuthError';
import type { RemoteSignOut } from '../../domain/model/AuthSession';

// Mensajes para la persona usuaria: claros, sin detalles técnicos ni datos de la cuenta
const ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  INVALID_CREDENTIALS: 'Correo o contraseña incorrectos.',
  EMAIL_NOT_CONFIRMED: 'Confirma tu correo con el enlace que te enviamos antes de iniciar sesión.',
  RATE_LIMITED: 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
  SESSION_EXPIRED: 'Tu sesión expiró. Inicia sesión de nuevo.',
  CONFLICT: 'Ya hay una sesión abierta. Ciérrala antes de entrar con otra cuenta.',
  WEAK_PASSWORD: 'La contraseña es demasiado débil. Usa una más larga que combine letras, números y símbolos.',
  INVALID_EMAIL: 'El servicio no acepta ese correo. Revisa que esté bien escrito.',
  SIGNUP_DISABLED: 'El registro de cuentas no está disponible en este momento.',
  OTP_INVALID_OR_EXPIRED: 'El código no es válido o caducó. Revisa el último correo o solicita otro código.',
  SAME_PASSWORD: 'La nueva contraseña debe ser distinta de la anterior.',
  NETWORK: 'No se pudo conectar. Revisa tu conexión a internet e inténtalo de nuevo.',
  TIMEOUT: 'El servicio tardó demasiado en responder. Inténtalo de nuevo en unos segundos.',
  STORAGE: 'No se pudo guardar la sesión de forma segura en este dispositivo.',
  MISCONFIGURED: 'La autenticación no está configurada en esta versión de la app.',
  UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
};

export function authErrorMessage(error: unknown): string {
  return ERROR_MESSAGES[isAuthError(error) ? error.code : 'UNKNOWN'];
}

export interface UnavailableNotice {
  readonly message: string;
  // Si tiene sentido ofrecer "Reintentar"
  readonly canRetry: boolean;
}

// Aviso en el login cuando no se pudo confirmar el estado de la sesión
export function unavailableNotice(reason: AuthErrorCode): UnavailableNotice {
  switch (reason) {
    case 'NETWORK':
      return { message: 'No pudimos comprobar tu sesión por falta de conexión.', canRetry: true };
    case 'TIMEOUT':
      return {
        message: 'La comprobación de tu sesión tardó demasiado. El diagnóstico del servidor sigue disponible.',
        canRetry: true,
      };
    case 'SESSION_EXPIRED':
      return { message: 'Tu sesión expiró y no se pudo renovar. Reintenta o inicia sesión de nuevo.', canRetry: true };
    // Borrado local sin confirmar: no se promete que los datos de sesión se hayan eliminado
    case 'STORAGE':
      return {
        message: 'El cierre de sesión no pudo completarse con seguridad en este dispositivo. Reintenta para terminarlo.',
        canRetry: true,
      };
    case 'MISCONFIGURED':
      return {
        message: 'La autenticación no está configurada en esta versión de la app. El diagnóstico del servidor sigue disponible.',
        canRetry: false,
      };
    default:
      return { message: ERROR_MESSAGES[reason], canRetry: true };
  }
}

// Aviso tras cerrar sesión, sin prometer más de lo comprobado
export function signOutNotice(remote: RemoteSignOut): string {
  if (remote === 'unconfirmed') {
    return 'Cerraste sesión en este dispositivo. No se pudo confirmar el cierre en el servidor.';
  }
  return 'Cerraste sesión.';
}

// Fallo al cerrar sesión: el borrado local no se pudo confirmar (no se afirma que se haya borrado)
export const SIGN_OUT_FAILED_MESSAGE =
  'El cierre de sesión no pudo completarse con seguridad en este dispositivo. Vuelve a intentarlo.';

export function signOutErrorMessage(error: unknown): string {
  if (isAuthError(error) && error.code === 'STORAGE') return SIGN_OUT_FAILED_MESSAGE;
  if (isAuthError(error) && error.code === 'TIMEOUT') {
    return 'El cierre de sesión tardó demasiado y no se pudo confirmar. Vuelve a intentarlo.';
  }
  return authErrorMessage(error);
}

// --- Recuperación de contraseña (C4-03D)

// Aviso en el login tras cambiar la contraseña: hay que entrar con la nueva (nunca se entra solo)
export const PASSWORD_UPDATED_NOTICE = 'Tu contraseña se actualizó. Inicia sesión con la nueva contraseña.';

// Respuesta genérica al pedir el código: no revela si el correo tiene cuenta
export const RECOVERY_CODE_SENT_MESSAGE =
  'Si el correo corresponde a una cuenta, recibirás un código para restablecer la contraseña.';

/**
 * Cambio de contraseña con resultado incierto: no se repite automáticamente y no se afirma ni que
 * se aplicó ni que no.
 */
export const RECOVERY_UNCERTAIN_MESSAGE =
  'No pudimos confirmar si tu contraseña se cambió, y no lo volvimos a intentar. Prueba a iniciar sesión con la nueva contraseña; si no funciona, empieza una recuperación nueva.';

export function recoveryErrorMessage(code: AuthErrorCode): string {
  // Límite real del servicio (independiente de la espera local de 60 segundos)
  if (code === 'RATE_LIMITED') return 'El servicio limitó los intentos. Espera unos minutos antes de volver a intentarlo.';
  if (code === 'WEAK_PASSWORD') return 'El servicio rechazó la contraseña por poco segura. Elige otra; tu contraseña no cambió.';
  if (code === 'SAME_PASSWORD') return 'La nueva contraseña debe ser distinta de la anterior. Tu contraseña no cambió.';
  return ERROR_MESSAGES[code];
}
