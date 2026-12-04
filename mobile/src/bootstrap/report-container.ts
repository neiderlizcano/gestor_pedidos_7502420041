import { MisconfiguredReportGateway } from '../adapters/http/MisconfiguredReportGateway';
import { ReportHttpAdapter } from '../adapters/http/ReportHttpAdapter';
import type { ReportUseCases } from '../application/ports/in/report-use-cases';
import { ReportService } from '../application/services/ReportService';
import type { ReportGateway } from '../domain/ports/out/ReportGateway';
import { apiClient } from './api-container';
import { accessTokens, authUseCases } from './auth-container';

// Mismo cliente HTTP, proveedor de token y sesión que el perfil y los pedidos
const gateway: ReportGateway = apiClient ? new ReportHttpAdapter(apiClient) : new MisconfiguredReportGateway();

export const reportUseCases: ReportUseCases = new ReportService(gateway, accessTokens, authUseCases);
