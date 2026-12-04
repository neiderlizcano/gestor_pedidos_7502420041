import { ReportError, isReportError } from '../../domain/exceptions/ReportError';
import type {
  LocationFilter, OrderReportPage, ProfileEmailFilter, ProfileNameFilter, ReportPageRequest, StateDatesFilter,
} from '../../domain/model/Report';
import {
  locationIssue, pageIssue, profileEmailIssue, profileNameIssue, stateDatesIssue, type ReportFilterIssue,
} from '../../domain/model/report-rules';
import type { UserProfile } from '../../domain/model/UserProfile';
import type { AccessTokenProvider } from '../../domain/ports/out/AccessTokenProvider';
import type { ReportGateway } from '../../domain/ports/out/ReportGateway';
import type { ReportUseCases } from '../ports/in/report-use-cases';
import { SessionAuthorizer, type SessionAuth } from './SessionAuthorizer';

// Los reportes solo leen: ante un 401 se repiten una vez con un token renovado de la misma cuenta
const READ = { retryAfterUnauthorized: true, requireSameSessionAfter: true } as const;

/**
 * Reportes sobre la API REST, con el mismo SessionAuthorizer que el perfil y los pedidos: sesión
 * vigente de la misma cuenta y resultados descartados si la sesión cambia durante la consulta.
 */
export class ReportService implements ReportUseCases {
  private readonly session: SessionAuthorizer;

  constructor(
    private readonly gateway: ReportGateway,
    tokens: AccessTokenProvider,
    auth: SessionAuth,
    now: () => number = () => Date.now(),
  ) {
    this.session = new SessionAuthorizer(tokens, auth, {
      create: (code) => new ReportError(code),
      isUnauthorized: (error) => isReportError(error) && error.code === 'SESSION_REQUIRED',
    }, now);
  }

  async ordersByStateAndDates(filter: StateDatesFilter, page: ReportPageRequest): Promise<OrderReportPage> {
    check(stateDatesIssue(filter) ?? pageIssue(page));
    return this.session.authorized((token) => this.gateway.ordersByStateAndDates(filter, page, token), READ);
  }

  async ordersByLocation(filter: LocationFilter, page: ReportPageRequest): Promise<OrderReportPage> {
    check(locationIssue(filter) ?? pageIssue(page));
    return this.session.authorized((token) => this.gateway.ordersByLocation(filter, page, token), READ);
  }

  async profileByNameOrUsername(filter: ProfileNameFilter): Promise<UserProfile | null> {
    check(profileNameIssue(filter));
    return this.ownProfile((token) => this.gateway.profileByNameOrUsername(filter, token));
  }

  async profileByEmail(filter: ProfileEmailFilter): Promise<UserProfile | null> {
    check(profileEmailIssue(filter));
    return this.ownProfile((token) => this.gateway.profileByEmail(filter, token));
  }

  // La API solo devuelve el perfil de la cuenta del JWT; otro perfil se rechaza (falla cerrada)
  private async ownProfile(query: (token: string) => Promise<UserProfile | null>): Promise<UserProfile | null> {
    const userId = this.session.usableUserId();
    const profile = await this.session.authorized(query, READ);
    if (profile !== null && profile.id !== userId) throw new ReportError('INVALID_RESPONSE');
    return profile;
  }
}

function check(issue: ReportFilterIssue | null): void {
  if (issue) throw new ReportError('INVALID_DATA');
}
