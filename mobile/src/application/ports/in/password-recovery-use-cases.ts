import type { AuthErrorCode } from '../../../domain/exceptions/AuthError';

/**
 * Paso de la recuperación:
 * - email: pedir el código;
 * - code: escribir el código recibido (con reenvío y cambio de correo);
 * - password: nueva contraseña y confirmación;
 * - done: contraseña cambiada; hay que iniciar sesión (nunca se entra automáticamente);
 * - uncertain: no se pudo confirmar si el cambio se aplicó; no se repite solo.
 */
export type RecoveryStep = 'email' | 'code' | 'password' | 'done' | 'uncertain';

export interface RecoveryState {
  readonly step: RecoveryStep;
  // Correo de la recuperación en curso (también para volver a escribirlo al cambiarlo)
  readonly email: string | null;
  readonly busy: boolean;
  readonly error: AuthErrorCode | null;
  // Momento (ms) del último envío del código y desde cuándo se permite reenviarlo (espera local)
  readonly codeSentAt: number | null;
  readonly resendAvailableAt: number | null;
}

export type RecoveryStateListener = (state: RecoveryState) => void;

// Puerto de entrada de la recuperación de contraseña por código OTP
export interface PasswordRecoveryUseCases {
  readonly state: RecoveryState;
  subscribe(listener: RecoveryStateListener): () => void;
  // Cada acción resuelve true si avanzó; los errores quedan en state.error
  requestCode(email: string): Promise<boolean>;
  resendCode(): Promise<boolean>;
  verifyCode(code: string): Promise<boolean>;
  updatePassword(password: string): Promise<boolean>;
  // Vuelve a pedir el correo (conserva el anterior para editarlo) y descarta lo verificado
  changeEmail(): void;
  // Abandona la recuperación: descarta todo y deja el estado inicial
  cancel(): void;
}
