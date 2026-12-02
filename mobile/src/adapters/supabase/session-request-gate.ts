import { AUTH_NOT_SENT_MESSAGE } from './auth-fetch';

type FetchFn = typeof fetch;

// Rutas de Auth que emiten o renuevan una sesión (login, refresh, registro). /logout no está
const SESSION_ISSUING_PATH = /\/auth\/v1\/(token|signup)$/;

const pathOf = (input: Parameters<FetchFn>[0]): string => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/**
 * I3 para las renovaciones internas del SDK: mientras una operación de la app espera al proveedor,
 * la primera petición que emita una sesión se comprueba contra el plazo de esa operación justo
 * antes de enviarse. Vencido, no se envía: se rechaza como error de red, que el SDK trata como
 * reintentable y con el que conserva la sesión guardada (uno no reintentable la borraría).
 *
 * Si esa primera petición salió en plazo, la renovación empezó en plazo: los reintentos del SDK
 * dentro de la misma lectura (su ventana de unos 30 s) forman parte de ella y sí se envían. Así,
 * si la red vuelve durante esa ventana, la renovación se completa; su resultado llega tarde y no
 * concede acceso (lo decide el servicio, que exige recover() tras el TIMEOUT).
 *
 * Fuera de una operación de la app (renovación automática del SDK) no hay plazo de la app que
 * aplicar: esas renovaciones tampoco conceden acceso.
 */
export class SessionRequestGate {
  private window: { readonly permit: () => boolean; startedInTime: boolean } | null = null;

  // Ejecuta una llamada al proveedor de una operación de la app con su permiso de red
  async during<T>(permit: (() => boolean) | undefined, task: () => Promise<T>): Promise<T> {
    if (!permit) return task();
    const previous = this.window;
    this.window = { permit, startedInTime: false };
    try {
      return await task();
    } finally {
      this.window = previous;
    }
  }

  wrap(base: FetchFn): FetchFn {
    return (input, init) => {
      const window = this.window;
      if (window && SESSION_ISSUING_PATH.test(pathOf(input)) && !window.startedInTime) {
        if (!window.permit()) return Promise.reject(new TypeError(AUTH_NOT_SENT_MESSAGE));
        window.startedInTime = true;
      }
      return base(input, init);
    };
  }
}
