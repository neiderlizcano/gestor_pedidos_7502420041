import { OrderError } from '../../domain/exceptions/OrderError';
import type { OrderGateway } from '../../domain/ports/out/OrderGateway';

// Sin API configurada: cada operación falla como MISCONFIGURED, sin intentar ninguna petición
export class MisconfiguredOrderGateway implements OrderGateway {
  private fail(): Promise<never> {
    return Promise.reject(new OrderError('MISCONFIGURED'));
  }

  list() {
    return this.fail();
  }

  get() {
    return this.fail();
  }

  create() {
    return this.fail();
  }

  update() {
    return this.fail();
  }

  delete() {
    return this.fail();
  }
}
