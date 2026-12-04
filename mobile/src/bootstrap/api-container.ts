import { Capacitor } from '@capacitor/core';
import { HttpClient } from '../adapters/http/HttpClient';
import { resolveApiBaseUrl } from './api-config';
import { readPublicEnv } from './public-env';

// Plazo de cada petición a la API (Render puede tardar en despertar el servicio)
export const API_REQUEST_TIMEOUT_MS = 30_000;

function createApiClient(): HttpClient | null {
  try {
    const baseUrl = resolveApiBaseUrl(Capacitor.isNativePlatform(), readPublicEnv());
    return new HttpClient(baseUrl, undefined, API_REQUEST_TIMEOUT_MS);
  } catch (error) {
    // Solo el nombre del error, nunca la configuración
    console.error('API REST sin configurar:', error instanceof Error ? error.name : 'Error');
    return null;
  }
}

// Cliente HTTP único de la API REST (perfil y pedidos); null si la app no la tiene configurada
export const apiClient: HttpClient | null = createApiClient();
