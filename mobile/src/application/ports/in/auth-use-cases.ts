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
  subscribe(listener: SessionStateListener): () => void;
}
