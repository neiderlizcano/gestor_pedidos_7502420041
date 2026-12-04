import type {
  LocationFilter, OrderReportPage, ProfileEmailFilter, ProfileNameFilter, ReportPageRequest, StateDatesFilter,
} from '../../model/Report';
import type { UserProfile } from '../../model/UserProfile';

/**
 * Puerto hacia la API REST de reportes (ReportesPedidosControlador y ReportesUsuariosControlador).
 * Cada consulta recibe el token de la sesión; la API solo considera los datos de esa cuenta. Los
 * fallos se lanzan como ReportError.
 */
export interface ReportGateway {
  ordersByStateAndDates(filter: StateDatesFilter, page: ReportPageRequest, accessToken: string): Promise<OrderReportPage>;
  ordersByLocation(filter: LocationFilter, page: ReportPageRequest, accessToken: string): Promise<OrderReportPage>;
  // Cero o un perfil: el propio, si coincide
  profileByNameOrUsername(filter: ProfileNameFilter, accessToken: string): Promise<UserProfile | null>;
  profileByEmail(filter: ProfileEmailFilter, accessToken: string): Promise<UserProfile | null>;
}
