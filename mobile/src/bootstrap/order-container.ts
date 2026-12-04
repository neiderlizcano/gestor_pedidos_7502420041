import { MisconfiguredOrderGateway } from '../adapters/http/MisconfiguredOrderGateway';
import { OrderHttpAdapter } from '../adapters/http/OrderHttpAdapter';
import type { OrderUseCases } from '../application/ports/in/order-use-cases';
import { OrderService } from '../application/services/OrderService';
import type { OrderGateway } from '../domain/ports/out/OrderGateway';
import { apiClient } from './api-container';
import { accessTokens, authUseCases } from './auth-container';

// Mismo cliente HTTP, proveedor de token y sesión que el perfil
const gateway: OrderGateway = apiClient ? new OrderHttpAdapter(apiClient) : new MisconfiguredOrderGateway();

export const orderUseCases: OrderUseCases = new OrderService(gateway, accessTokens, authUseCases);
