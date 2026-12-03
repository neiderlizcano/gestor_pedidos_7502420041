import type { AuthUseCases } from '../ports/in/auth-use-cases';

/**
 * Cierre de la sesión local tras cambiar la contraseña de la cuenta `userId`. Nunca abre sesión.
 * La coordinación con logins y renovaciones pendientes la hace el servicio de sesión dentro de su
 * cola (AuthUseCases.closeSessionsOf): solo afecta a esa cuenta y a operaciones pedidas antes.
 */
export function closeRecoveredSession(auth: AuthUseCases): (userId: string) => Promise<void> {
  return (userId) => auth.closeSessionsOf(userId);
}
