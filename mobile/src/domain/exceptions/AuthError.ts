export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_CONFIRMED'
  | 'RATE_LIMITED'
  | 'SESSION_EXPIRED'
  // Ya hay una sesión activa: hay que cerrarla antes de entrar con otra cuenta
  | 'CONFLICT'
  // Registro. Un correo ya registrado no tiene código propio: se trata como registro pendiente
  | 'WEAK_PASSWORD'
  | 'INVALID_EMAIL'
  | 'SIGNUP_DISABLED'
  // Recuperación de contraseña: código incorrecto o caducado, o recuperación ya no válida
  | 'OTP_INVALID_OR_EXPIRED'
  // Recuperación de contraseña: la nueva contraseña es igual a la anterior (no se actualizó)
  | 'SAME_PASSWORD'
  | 'NETWORK'
  // La operación superó el plazo máximo; su resultado puede llegar más tarde
  | 'TIMEOUT'
  | 'STORAGE'
  | 'MISCONFIGURED'
  | 'UNKNOWN';

// Error de autenticación sin datos sensibles: nunca incluye contraseñas ni tokens
export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export const isAuthError = (error: unknown): error is AuthError => error instanceof AuthError;
