import { Capacitor } from '@capacitor/core';
import { HttpClient } from '../adapters/http/HttpClient';
import { MisconfiguredProfileGateway } from '../adapters/http/MisconfiguredProfileGateway';
import { ProfileHttpAdapter } from '../adapters/http/ProfileHttpAdapter';
import type { ProfileUseCases } from '../application/ports/in/profile-use-cases';
import { ProfileService } from '../application/services/ProfileService';
import type { ProfileGateway } from '../domain/ports/out/ProfileGateway';
import { resolveApiBaseUrl } from './api-config';
import { accessTokens, authUseCases } from './auth-container';
import { readPublicEnv } from './public-env';

// Plazo de cada petición a la API (Render puede tardar en despertar el servicio)
export const PROFILE_REQUEST_TIMEOUT_MS = 30_000;

function createProfileGateway(): ProfileGateway {
  try {
    const baseUrl = resolveApiBaseUrl(Capacitor.isNativePlatform(), readPublicEnv());
    return new ProfileHttpAdapter(new HttpClient(baseUrl, undefined, PROFILE_REQUEST_TIMEOUT_MS));
  } catch (error) {
    // Solo el nombre del error, nunca la configuración
    console.error('API de perfil sin configurar:', error instanceof Error ? error.name : 'Error');
    return new MisconfiguredProfileGateway();
  }
}

export const profileUseCases: ProfileUseCases = new ProfileService(createProfileGateway(), accessTokens, authUseCases);
