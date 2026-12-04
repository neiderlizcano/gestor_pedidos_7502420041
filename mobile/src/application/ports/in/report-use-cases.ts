import type {
  LocationFilter, OrderReportPage, ProfileEmailFilter, ProfileNameFilter, ReportPageRequest, StateDatesFilter,
} from '../../../domain/model/Report';
import type { UserProfile } from '../../../domain/model/UserProfile';

/**
 * Los cuatro reportes de la cuenta con sesión iniciada. Los filtros inválidos se rechazan con
 * ReportError('INVALID_DATA') sin llamar a la API.
 */
export interface ReportUseCases {
  ordersByStateAndDates(filter: StateDatesFilter, page: ReportPageRequest): Promise<OrderReportPage>;
  ordersByLocation(filter: LocationFilter, page: ReportPageRequest): Promise<OrderReportPage>;
  profileByNameOrUsername(filter: ProfileNameFilter): Promise<UserProfile | null>;
  profileByEmail(filter: ProfileEmailFilter): Promise<UserProfile | null>;
}
