import { OrderError, isOrderError } from '../../domain/exceptions/OrderError';
import type { Order, OrderData } from '../../domain/model/Order';
import { hasIssues, normalizeOrderData, validateOrderData } from '../../domain/model/order-rules';
import type { AccessTokenProvider } from '../../domain/ports/out/AccessTokenProvider';
import type { OrderGateway } from '../../domain/ports/out/OrderGateway';
import type { OrderUseCases } from '../ports/in/order-use-cases';
import { SessionAuthorizer, type SessionAuth } from './SessionAuthorizer';

const READ = { retryAfterUnauthorized: true, requireSameSessionAfter: true } as const;
// Las escrituras no se reenvían tras un 401: pudieron aplicarse
const WRITE = { requireSameSessionAfter: true } as const;

// Identificadores que acepta la API (@Positive Long); otro valor no puede ser un pedido propio
const isOrderId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;

/**
 * Pedidos propios sobre la API REST, ligados a la sesión de Auth mediante SessionAuthorizer
 * (el mismo mecanismo que el perfil): sesión vigente de la misma cuenta, resultados descartados
 * si la sesión cambia, revalidación ante un 401 y reintento solo de las consultas.
 */
export class OrderService implements OrderUseCases {
  private readonly session: SessionAuthorizer;

  constructor(
    private readonly gateway: OrderGateway,
    tokens: AccessTokenProvider,
    auth: SessionAuth,
    now: () => number = () => Date.now(),
  ) {
    this.session = new SessionAuthorizer(tokens, auth, {
      create: (code) => new OrderError(code),
      isUnauthorized: (error) => isOrderError(error) && error.code === 'SESSION_REQUIRED',
    }, now);
  }

  list(): Promise<Order[]> {
    return this.session.authorized((token) => this.gateway.list(token), READ);
  }

  get(id: number): Promise<Order> {
    if (!isOrderId(id)) return Promise.reject(new OrderError('NOT_FOUND'));
    return this.session.authorized((token) => this.gateway.get(id, token), READ);
  }

  // async: los datos inválidos se rechazan como promesa, igual que los demás fallos
  async create(data: OrderData): Promise<Order> {
    const valid = this.validated(data, null);
    return this.session.authorized((token) => this.gateway.create(valid, token), WRITE);
  }

  async update(id: number, data: OrderData, originalState: string | null): Promise<Order> {
    if (!isOrderId(id)) throw new OrderError('NOT_FOUND');
    const valid = this.validated(data, originalState);
    return this.session.authorized((token) => this.gateway.update(id, valid, token), WRITE);
  }

  delete(id: number): Promise<void> {
    if (!isOrderId(id)) return Promise.reject(new OrderError('NOT_FOUND'));
    return this.session.authorized((token) => this.gateway.delete(id, token), WRITE);
  }

  // Los datos que no cumplen las reglas de la API no se envían
  private validated(data: OrderData, originalState: string | null): OrderData {
    if (hasIssues(validateOrderData(data, originalState))) throw new OrderError('INVALID_DATA');
    return normalizeOrderData(data);
  }
}
