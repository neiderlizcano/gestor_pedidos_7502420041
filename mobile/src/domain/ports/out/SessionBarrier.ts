/**
 * Estado de la barrera de sesión provisional:
 * - absent: no hay marca (verificado). La sesión guardada, si existe, está confirmada.
 * - provisional: marca válida. La sesión guardada no está confirmada y nadie la restaura;
 *   ownedHere indica que la puso la operación en curso de este proceso.
 * - uncertain: marca dañada (damaged) o imposible de leer (unreadable). Falla cerrado.
 */
export type BarrierState =
  | { readonly kind: 'absent' }
  | { readonly kind: 'provisional'; readonly ownedHere: boolean }
  | { readonly kind: 'uncertain'; readonly cause: 'damaged' | 'unreadable' };

/**
 * Barrera persistente que protege un login o registro hasta confirmarlo. La implementa el
 * mismo almacenamiento que usa el SDK, de modo que este no ve una sesión provisional ajena.
 */
export interface SessionBarrier {
  inspect(): Promise<BarrierState>;
  // Escribe y verifica una marca propia. Solo esta operación puede leer la sesión provisional
  arm(): Promise<void>;
  // Retira la marca y comprueba que ya no está: desde aquí la sesión está confirmada
  commit(): Promise<void>;
  // Termina la operación sin confirmar: la marca (si sigue) vuelve a ocultar la sesión
  close(): void;
  /**
   * Invalida una sesión provisional o incierta sin pasar por el proveedor: deja una marca,
   * borra la sesión y lo comprueba, y solo entonces retira la marca. Lanza STORAGE si no puede.
   */
  invalidate(): Promise<void>;
}
