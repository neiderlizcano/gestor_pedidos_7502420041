import { ReportError } from '../../domain/exceptions/ReportError';
import type { ReportGateway } from '../../domain/ports/out/ReportGateway';

// Sin API configurada: cada consulta falla como MISCONFIGURED, sin intentar ninguna petición
export class MisconfiguredReportGateway implements ReportGateway {
  private fail(): Promise<never> {
    return Promise.reject(new ReportError('MISCONFIGURED'));
  }

  ordersByStateAndDates() {
    return this.fail();
  }

  ordersByLocation() {
    return this.fail();
  }

  profileByNameOrUsername() {
    return this.fail();
  }

  profileByEmail() {
    return this.fail();
  }
}
