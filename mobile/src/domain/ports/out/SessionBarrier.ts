/**
 * Estado de la barrera de sesión:
 * - absent: no hay marca (verificado) y la sesión guardada, si existe, está confirmada.
 * - provisional: marca válida o sesión etiquetada. La sesión no está confirmada (o se pidió
 *   cerrarla) y nadie la restaura; ownedHere indica que es de la operación en curso.
 * - recoveryRequired: sesión confirmada, pero una operación anterior terminó en TIMEOUT. El servicio
 *   no concede acceso sin una recuperación explícita (recover). El SDK sí puede leerla: ocultársela
 *   en mitad de un refresh le haría descartar los tokens rotados.
 * - uncertain: marca dañada (damaged) o imposible de leer (unreadable). Falla cerrado.
 */
/**
 * Cuenta de la sesión guardada, leída sin pasar por la visibilidad del SDK:
 * - absent: no hay sesión (verificado);
 * - present: hay sesión; userId es su cuenta (null si el valor no permite identificarla);
 * - unreadable: no se pudo leer o los datos están dañados. Nunca equivale a ausencia.
 */
export type StoredAccount =
  | { readonly kind: 'absent' }
  | { readonly kind: 'present'; readonly userId: string | null }
  | { readonly kind: 'unreadable' };

export type BarrierState =
  | { readonly kind: 'absent' }
  | { readonly kind: 'provisional'; readonly ownedHere: boolean }
  | { readonly kind: 'recoveryRequired' }
  | { readonly kind: 'uncertain'; readonly cause: 'damaged' | 'unreadable' };

/**
 * Barrera persistente de la sesión. La implementa el mismo almacenamiento que usa el SDK, de modo
 * que este no ve una sesión provisional ni en cierre.
 */
export interface SessionBarrier {
  inspect(): Promise<BarrierState>;
  // Escribe y verifica una marca propia. Solo esta operación puede leer la sesión provisional
  arm(): Promise<void>;
  /**
   * Confirma la sesión de la operación en curso. El punto de confirmación es la reescritura de la
   * sesión sin etiqueta: si se completa, la sesión está confirmada y commit resuelve; si no, rechaza
   * y la sesión sigue provisional (o su estado lo decide lo que quedó en disco).
   * I5: canConfirm(cuenta) se evalúa dentro de la sección exclusiva justo antes de retirar el
   * registro de cambio de contraseña de esa cuenta y antes de la escritura de confirmación; si
   * devuelve false, no se confirma (rechaza y la sesión sigue provisional).
   */
  commit(canConfirm?: (userId: string | null) => boolean): Promise<void>;
  // Termina la operación sin confirmar: la sesión vuelve a quedar oculta
  close(): void;
  /**
   * Invalida la sesión sin pasar por el proveedor: deja una marca, borra la sesión y lo comprueba,
   * y solo entonces retira la marca. Lanza STORAGE si no puede.
   */
  invalidate(): Promise<void>;
  /**
   * Cierre de sesión pedido: deja en el acto una marca persistente (sin esperar a la cola), de modo
   * que la sesión no se restaure aunque el cierre venza o el proceso termine. Resuelve true si la
   * marca quedó verificada.
   */
  fenceForSignOut(): Promise<boolean>;
  // El cierre en curso puede leer la sesión para revocarla en el servidor
  openForSignOut(): void;
  // Tras un TIMEOUT: la sesión guardada exige recuperación explícita, también tras reiniciar.
  // Resuelve solo con la marca verificada en disco; si no, rechaza
  requireRecovery(): Promise<void>;
  /**
   * La recuperación terminó bien: retira la marca (verificado) y la sesión vuelve a restaurarse con
   * normalidad. begin se consulta justo antes de empezar la retirada: si devuelve false, la marca no
   * se toca y rechaza. Rechaza también si no se pudo verificar la retirada.
   */
  clearRecovery(begin?: () => boolean): Promise<void>;
  // ¿Hay una sesión guardada, aunque esté oculta? Ante la duda, true
  hasStoredSession(): Promise<boolean>;
  /**
   * I5: registro persistente de que la contraseña de la cuenta cambió. Desde que está en disco,
   * ninguna sesión de esa cuenta se restaura ni se confirma salvo por una operación posterior
   * (commit con canConfirm, que lo retira). Solo añade una restricción: se escribe en el acto, sin
   * esperar a operaciones en curso. Resuelve true si quedó verificado.
   */
  recordPasswordChange(userId: string): Promise<boolean>;
  // I5: cuenta de la sesión guardada (ver StoredAccount)
  storedAccount(): Promise<StoredAccount>;
  /**
   * I5: retira el registro de la cuenta cuando ya no protege nada (su sesión se cerró o no estaba).
   * stillCurrent se evalúa en el mismo turno en que empieza el borrado: si un cambio más reciente de
   * esa cuenta lo sustituyó, no se toca. Nunca lanza; si no se puede, el registro se queda.
   */
  clearPasswordChange(userId: string, stillCurrent: () => boolean): Promise<void>;
}
