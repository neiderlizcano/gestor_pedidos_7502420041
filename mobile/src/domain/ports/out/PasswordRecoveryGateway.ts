/**
 * Recuperación verificada con el código OTP. Es un identificador opaco: la sesión de recuperación
 * (y sus tokens) se queda en el adaptador, solo en memoria, y nunca es la sesión de la app.
 */
export interface RecoveryTicket {
  readonly id: string;
  // Cuenta verificada con el código (la que cambiará de contraseña)
  readonly userId: string;
  // Vencimiento efectivo de la sesión de recuperación (ms desde época), según el servidor
  readonly expiresAt: number;
}

/**
 * Puerto hacia el proveedor para recuperar la contraseña con un código enviado por correo.
 * Los fallos se lanzan como AuthError. Nada de esto concede acceso a la app.
 */
export interface PasswordRecoveryGateway {
  // Pide el código. Resuelve igual exista o no la cuenta (el proveedor no lo revela)
  requestCode(email: string): Promise<void>;
  // Verifica el código y devuelve la recuperación verificada
  verifyCode(email: string, code: string): Promise<RecoveryTicket>;
  /**
   * Establece la nueva contraseña con la sesión de recuperación. Nunca la renueva: si venció, lanza
   * OTP_INVALID_OR_EXPIRED sin enviar nada.
   */
  updatePassword(ticket: RecoveryTicket, password: string): Promise<void>;
  /**
   * Descarta la recuperación: intenta revocarla en el servidor y siempre la borra de la memoria
   * local. Nunca lanza; la revocación remota no se puede confirmar (ver el adaptador).
   */
  discard(ticket: RecoveryTicket): Promise<void>;
}
