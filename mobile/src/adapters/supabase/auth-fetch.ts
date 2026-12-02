/**
 * Transporte HTTP solo para Supabase Auth, con plazo total y cancelación real.
 *
 * Por qué no se usa el fetch global en Android: CapacitorHttp lo reemplaza por un puente
 * nativo (GET por un interceptor de la WebView y el resto por el puente de plugins) que no
 * propaga el AbortSignal a la petición nativa. Capacitor guarda el fetch original de la
 * WebView en `window.CapacitorWebFetch`; ese sí pasa por la pila de red de Chromium, donde
 * abortar cierra la conexión. En el navegador se usa el fetch normal.
 */

// Mensaje con el que el SDK envuelve el error; supabase-errors lo traduce a TIMEOUT
export const AUTH_TIMEOUT_MESSAGE = 'AUTH_REQUEST_TIMEOUT';
// Petición que emitiría una sesión y no se envió porque la operación de la app ya venció
export const AUTH_NOT_SENT_MESSAGE = 'AUTH_REQUEST_NOT_SENT';

type FetchFn = typeof fetch;

// fetch de la WebView sin CapacitorHttp; en el navegador, el fetch global
export function resolveCancellableFetch(scope: object = globalThis): FetchFn {
  const candidate = (scope as { CapacitorWebFetch?: FetchFn }).CapacitorWebFetch;
  const base = typeof candidate === 'function' ? candidate : (scope as { fetch: FetchFn }).fetch;
  return (input, init) => base.call(scope, input, init);
}

export interface AuthFetchOptions {
  readonly baseFetch: FetchFn;
  // Plazo total por petición: conexión, cabeceras y cuerpo
  readonly timeoutMs: number;
}

/**
 * Cada petición lleva su propio AbortController: se aborta al agotar el plazo o si quien
 * llama aborta. El cuerpo se lee completo dentro del mismo plazo, así una respuesta que
 * se queda a medias también se corta.
 *
 * El plazo agotado se lanza como error de red: el SDK lo trata como reintentable y
 * conserva la sesión guardada (un error no reintentable en un refresh la borraría).
 * Esta capa no reintenta nada.
 */
export function createAuthFetch({ baseFetch, timeoutMs }: AuthFetchOptions): FetchFn {
  return async (input, init = {}) => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const upstream = init.signal;
    const forwardAbort = () => controller.abort(upstream?.reason);
    if (upstream?.aborted) forwardAbort();
    else upstream?.addEventListener('abort', forwardAbort, { once: true });

    try {
      const response = await baseFetch(input, { ...init, signal: controller.signal });
      const body = await response.arrayBuffer();
      // Respuesta ya completa: el SDK la lee sin depender de la red
      const status = response.status;
      return new Response(status === 204 || status === 205 || status === 304 ? null : body, {
        status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (error) {
      if (timedOut) throw new TypeError(AUTH_TIMEOUT_MESSAGE);
      throw error;
    } finally {
      clearTimeout(timer);
      upstream?.removeEventListener('abort', forwardAbort);
    }
  };
}
