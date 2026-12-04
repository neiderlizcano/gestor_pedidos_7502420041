import { ProfileError } from '../../domain/exceptions/ProfileError';
import type { ProfileGateway } from '../../domain/ports/out/ProfileGateway';

// Sin API configurada: cada operación falla como MISCONFIGURED, sin intentar ninguna petición
export class MisconfiguredProfileGateway implements ProfileGateway {
  private fail(): Promise<never> {
    return Promise.reject(new ProfileError('MISCONFIGURED'));
  }

  findOwn() {
    return this.fail();
  }

  create() {
    return this.fail();
  }

  update() {
    return this.fail();
  }

  deleteAccount() {
    return this.fail();
  }
}
