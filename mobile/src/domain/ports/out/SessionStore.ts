// Almacén clave-valor asíncrono para los datos de sesión del proveedor.
// Coincide con la interfaz de almacenamiento que acepta Supabase Auth.
export interface SessionStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Lectura que distingue ausencia de corrupción. getItem() devuelve null en ambos casos
 * (es lo que necesita el SDK), pero una barrera de seguridad no puede confundirlos:
 * - absent: no hay valor (verificado);
 * - present: valor legible e íntegro;
 * - damaged: había datos, pero no se pudieron verificar (en Android, el plugin los descartó).
 * Un error de lectura se lanza (STORAGE): el estado es incierto.
 */
export type StoredItem =
  | { readonly state: 'absent' }
  | { readonly state: 'present'; readonly value: string }
  | { readonly state: 'damaged' };

export interface InspectableSessionStore extends SessionStore {
  readItem(key: string): Promise<StoredItem>;
}
