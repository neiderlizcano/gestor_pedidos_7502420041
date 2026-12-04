import { OrderError } from '../../domain/exceptions/OrderError';
import type { Order, OrderData } from '../../domain/model/Order';
import type { OrderGateway } from '../../domain/ports/out/OrderGateway';
import { ApiRequester } from './api-request';
import type { HttpClient } from './HttpClient';
import { toOrder, toOrderList, toPedidoSolicitud } from './order-dto';

const ORDERS_PATH = '/api/v1/pedidos';
const orderPath = (id: number): string => `${ORDERS_PATH}/${encodeURIComponent(String(id))}`;

/**
 * Adaptador HTTP de los pedidos propios (PedidosControlador del backend). Ninguna petición lleva
 * el propietario: la API lo toma del JWT y responde 404 tanto si el pedido no existe como si es
 * de otra cuenta.
 */
export class OrderHttpAdapter implements OrderGateway {
  private readonly api: ApiRequester;

  constructor(http: HttpClient) {
    this.api = new ApiRequester(http, (code) => new OrderError(code));
  }

  async list(accessToken: string): Promise<Order[]> {
    const response = await this.api.send('GET', ORDERS_PATH, { bearerToken: accessToken });
    return toOrderList(this.api.expect(response, [200]));
  }

  async get(id: number, accessToken: string): Promise<Order> {
    const response = await this.api.send('GET', orderPath(id), { bearerToken: accessToken });
    return this.sameOrder(id, toOrder(this.api.expect(response, [200])));
  }

  async create(data: OrderData, accessToken: string): Promise<Order> {
    const response = await this.api.send('POST', ORDERS_PATH, { bearerToken: accessToken, json: toPedidoSolicitud(data) });
    return toOrder(this.api.expect(response, [201]));
  }

  async update(id: number, data: OrderData, accessToken: string): Promise<Order> {
    const response = await this.api.send('PUT', orderPath(id), { bearerToken: accessToken, json: toPedidoSolicitud(data) });
    return this.sameOrder(id, toOrder(this.api.expect(response, [200])));
  }

  async delete(id: number, accessToken: string): Promise<void> {
    // Sin cuerpo ni Content-Type
    const response = await this.api.send('DELETE', orderPath(id), { bearerToken: accessToken });
    this.api.expect(response, [204]);
  }

  // La respuesta debe ser del pedido pedido
  private sameOrder(id: number, order: Order): Order {
    if (order.id !== id) throw new OrderError('INVALID_RESPONSE');
    return order;
  }
}
