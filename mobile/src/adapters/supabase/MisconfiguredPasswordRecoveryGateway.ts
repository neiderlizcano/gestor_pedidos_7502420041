import { AuthError } from '../../domain/exceptions/AuthError';
import type { PasswordRecoveryGateway, RecoveryTicket } from '../../domain/ports/out/PasswordRecoveryGateway';

const misconfigured = () => new AuthError('MISCONFIGURED', 'La autenticación no está configurada.');

// Sin configuración pública de Supabase: la recuperación no está disponible
export class MisconfiguredPasswordRecoveryGateway implements PasswordRecoveryGateway {
  async requestCode(): Promise<void> {
    throw misconfigured();
  }

  async verifyCode(): Promise<RecoveryTicket> {
    throw misconfigured();
  }

  async updatePassword(): Promise<void> {
    throw misconfigured();
  }

  async discard(): Promise<void> {}
}
