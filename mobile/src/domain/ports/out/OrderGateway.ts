import type { Order, OrderData } from '../../model/Order';

/**
 * Puerto hacia la API REST de pedidos (PedidosControlador). Cada operación recibe el token de la
 * sesión actual; la API solo opera sobre los pedidos de esa cuenta. Los fallos se lanzan como
 * OrderError; un pedido inexistente o ajeno es NOT_FOUND.
 */
export interface OrderGateway {
  // GET /api/v1/pedidos: pedidos propios ordenados por id (posiblemente ninguno)
  list(accessToken: string): Promise<Order[]>;
  // GET /api/v1/pedidos/{id}
  get(id: number, accessToken: string): Promise<Order>;
  // POST /api/v1/pedidos
  create(data: OrderData, accessToken: string): Promise<Order>;
  // PUT /api/v1/pedidos/{id}: reemplazo completo de los datos editables
  update(id: number, data: OrderData, accessToken: string): Promise<Order>;
  // DELETE /api/v1/pedidos/{id}
  delete(id: number, accessToken: string): Promise<void>;
}
