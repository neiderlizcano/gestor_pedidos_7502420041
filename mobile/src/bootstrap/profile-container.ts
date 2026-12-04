import { MisconfiguredProfileGateway } from '../adapters/http/MisconfiguredProfileGateway';
import { ProfileHttpAdapter } from '../adapters/http/ProfileHttpAdapter';
import type { ProfileUseCases } from '../application/ports/in/profile-use-cases';
import { ProfileService } from '../application/services/ProfileService';
import type { ProfileGateway } from '../domain/ports/out/ProfileGateway';
import { API_REQUEST_TIMEOUT_MS, apiClient } from './api-container';
import { accessTokens, authUseCases } from './auth-container';

// Plazo de cada petición a la API (Render puede tardar en despertar el servicio)
export const PROFILE_REQUEST_TIMEOUT_MS = API_REQUEST_TIMEOUT_MS;

const gateway: ProfileGateway = apiClient ? new ProfileHttpAdapter(apiClient) : new MisconfiguredProfileGateway();

export const profileUseCases: ProfileUseCases = new ProfileService(gateway, accessTokens, authUseCases);
