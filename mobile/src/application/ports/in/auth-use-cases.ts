import type { SessionState, SignOutResult, SignUpResult } from '../../../domain/model/AuthSession';

export type SessionStateListener = (state: SessionState) => void;

// Puerto de entrada de autenticación que usarán las pantallas
export interface AuthUseCases {
  readonly state: SessionState;
  initialize(): Promise<SessionState>;
  // Vuelve a comprobar la sesión guardada (al navegar, al vencer el token, al volver al primer plano)
  revalidate(): Promise<SessionState>;
  // «Reintentar» de la persona usuaria: tras un TIMEOUT, solo esto restablece el acceso
  recover(): Promise<SessionState>;
  signIn(email: string, password: string): Promise<SessionState>;
  signUp(email: string, password: string): Promise<SignUpResult>;
  // Resuelve cuando la sesión local se confirmó cerrada; el resultado dice qué pasó en el servidor
  signOut(): Promise<SignOutResult>;
  /**
   * La contraseña de la cuenta `userId` cambió (confirmado por el servidor). Cierra la sesión local
   * de esa cuenta si la hay o puede llegar a haberla por una operación pedida antes (login o
   * renovación pendientes), que ya no concede acceso ni queda restaurable. No toca la sesión de
   * otra cuenta ni las operaciones pedidas después. Nunca abre sesión.
   */
  closeSessionsOf(userId: string): Promise<void>;
  subscribe(listener: SessionStateListener): () => void;
}
