import { ReportError } from '../../domain/exceptions/ReportError';
import type {
  LocationFilter, OrderReportPage, ProfileEmailFilter, ProfileNameFilter, ReportPageRequest, StateDatesFilter,
} from '../../domain/model/Report';
import type { UserProfile } from '../../domain/model/UserProfile';
import type { ReportGateway } from '../../domain/ports/out/ReportGateway';
import { ApiRequester } from './api-request';
import type { HttpClient } from './HttpClient';
import { toOrderReportPage, toProfileMatch } from './report-dto';

const ORDERS = '/api/v1/reportes/pedidos';
const PROFILE = '/api/v1/reportes/usuarios';

// Solo los parámetros documentados, una vez cada uno; los ausentes no se envían (vacíos dan 400)
function withQuery(path: string, params: Record<string, string | number | null>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== null) query.append(name, String(value));
  return `${path}?${query.toString()}`;
}

/**
 * Adaptador HTTP de los cuatro reportes. Ninguna petición lleva el propietario: la API lo toma
 * del JWT y rechaza usuario_id, usuarioId u otros parámetros.
 */
export class ReportHttpAdapter implements ReportGateway {
  private readonly api: ApiRequester;

  constructor(http: HttpClient) {
    this.api = new ApiRequester(http, (code) => new ReportError(code));
  }

  async ordersByStateAndDates(filter: StateDatesFilter, page: ReportPageRequest, accessToken: string): Promise<OrderReportPage> {
    const path = withQuery(`${ORDERS}/estado-fechas`, {
      estado: filter.estado, desde: filter.desde, hasta: filter.hasta, fechaBase: filter.fechaBase,
      pagina: page.pagina, tamano: page.tamano,
    });
    return toOrderReportPage(await this.get(path, accessToken), page);
  }

  async ordersByLocation(filter: LocationFilter, page: ReportPageRequest, accessToken: string): Promise<OrderReportPage> {
    const path = withQuery(`${ORDERS}/ubicacion`, {
      pais: filter.pais, departamento: filter.departamento, ciudad: filter.ciudad,
      pagina: page.pagina, tamano: page.tamano,
    });
    return toOrderReportPage(await this.get(path, accessToken), page);
  }

  async profileByNameOrUsername(filter: ProfileNameFilter, accessToken: string): Promise<UserProfile | null> {
    const path = withQuery(`${PROFILE}/nombre-username`, {
      campo: filter.campo, termino: filter.termino, coincidencia: filter.coincidencia,
    });
    return toProfileMatch(await this.get(path, accessToken));
  }

  async profileByEmail(filter: ProfileEmailFilter, accessToken: string): Promise<UserProfile | null> {
    return toProfileMatch(await this.get(withQuery(`${PROFILE}/correo`, { correo: filter.correo }), accessToken));
  }

  private async get(path: string, accessToken: string): Promise<unknown> {
    const response = await this.api.send('GET', path, { bearerToken: accessToken });
    return this.api.expect(response, [200]);
  }
}
