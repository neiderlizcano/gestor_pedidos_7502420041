import type { AuthSession, RemoteSignOut } from '../../model/AuthSession';

// Aviso de que la sesión guardada pudo cambiar (renovación, cierre, otra cuenta)
export type SessionChangeListener = () => void;

export interface CurrentSessionOptions {
  /**
   * provider (por defecto): pregunta al proveedor, que renueva por su cuenta un token vencido;
   * es la única autoridad de renovación. storage: solo lee lo guardado, sin renovar nunca.
   */
  readonly source?: 'provider' | 'storage';
  // Si la sesión guardada no tiene vencimiento comprobable, pedir UNA renovación al proveedor
  readonly forceRefreshIfUnverifiable?: boolean;
  /**
   * Antes de empezar cualquier petición que emita o renueve una sesión durante esta lectura (la
   * renovación forzada y el refresh que el proveedor haga por su cuenta): si devuelve false, no se
   * envía y la lectura falla como TIMEOUT sin borrar la sesión guardada.
   */
  readonly canUseNetwork?: () => boolean;
  /**
   * Petición explícita de la persona usuaria («Reintentar»): no reutilizar un fallo de renovación
   * reciente que el proveedor tenga guardado; se intenta una renovación real.
   */
  readonly retryRecentRefreshFailure?: boolean;
}

// Puerto hacia el proveedor de identidad. Los fallos se lanzan como AuthError
export interface AuthGateway {
  // Sesión guardada según el almacenamiento (el proveedor renueva por su cuenta un token vencido)
  currentSession(options?: CurrentSessionOptions): Promise<AuthSession | null>;
  signInWithPassword(email: string, password: string): Promise<AuthSession>;
  // Devuelve la sesión si el proyecto no exige confirmar el correo; si lo exige, null
  signUp(email: string, password: string): Promise<AuthSession | null>;
  /**
   * Borra la sesión de este dispositivo e intenta revocarla en el servidor.
   * Lanza STORAGE si el borrado local falló; un fallo remoto no lanza, se informa en el resultado.
   */
  signOut(): Promise<RemoteSignOut>;
  onSessionChange(listener: SessionChangeListener): () => void;
}
