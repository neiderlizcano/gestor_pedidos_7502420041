import type { Order, OrderData } from '../../../domain/model/Order';

/**
 * Pedidos de la cuenta con sesión iniciada. Solo opera sobre los pedidos propios. Los fallos se
 * lanzan como OrderError. Crear y actualizar validan los datos antes de enviarlos
 * (INVALID_DATA sin llamar a la API); `originalState` admite al actualizar el estado recibido.
 */
export interface OrderUseCases {
  list(): Promise<Order[]>;
  get(id: number): Promise<Order>;
  create(data: OrderData): Promise<Order>;
  update(id: number, data: OrderData, originalState: string | null): Promise<Order>;
  delete(id: number): Promise<void>;
}
