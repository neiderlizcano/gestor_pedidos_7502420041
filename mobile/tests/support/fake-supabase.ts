// Servidor de Auth simulado para usar el SDK real sin red ni credenciales reales

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

export function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

let counter = 0;

// Sesión con el formato de GoTrue; los tokens son ficticios
export function fakeSession(userId: string, expiresInSeconds = 3600) {
  counter += 1;
  const now = Math.floor(Date.now() / 1000);
  const exp = now + expiresInSeconds;
  return {
    access_token: `${base64Url({ alg: 'HS256' })}.${base64Url({ sub: userId, exp, role: 'authenticated' })}.firma`,
    token_type: 'bearer',
    expires_in: expiresInSeconds,
    expires_at: exp,
    refresh_token: `refresh-${userId}-${counter}`,
    user: {
      id: userId,
      email: `${userId}@prueba.test`,
      aud: 'authenticated',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    },
  };
}

export type Route = 'password' | 'refresh' | 'logout' | 'signup' | 'recover' | 'verify' | 'user';
// Recuperación de contraseña: respuestas de /verify y de PUT /user
export type VerifyMode = 'ok' | 'expired' | 'unverifiable';
export type UpdateMode = 'ok' | 'weak' | 'same' | 'network' | 'server' | 'badJwt' | 'mismatch';

// Petición registrada (recuperación y logout): cuerpo y cabecera Authorization, sin la clave pública
export interface RecordedRequest {
  readonly route: Route;
  readonly body: Record<string, unknown> | null;
  readonly authorization: string | null;
}

const headerOf = (init: RequestInit | undefined, name: string): string | null => {
  const headers = init?.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) return headers.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null;
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry ? String(entry[1]) : null;
};

// sub del JWT ficticio de fakeSession
export const subjectOf = (authorization: string | null): string | null => {
  const token = authorization?.replace(/^Bearer /, '');
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    return (JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export type SignupMode = 'confirm' | 'session' | 'weakPassword' | 'userExists' | 'emailExists';

/**
 * fetch simulado. Por defecto responde al instante; `hold(route)` retiene la
 * siguiente petición de esa ruta hasta llamar a release().
 */
export function createFakeAuthServer() {
  const held = new Map<Route, Deferred<void>[]>();
  const calls: Route[] = [];
  // Respuesta de /logout: código HTTP de error o fallo de red
  let logoutFailure: number | 'network' | null = null;
  // Respuesta de /signup según la configuración del proyecto simulado
  let signupMode: SignupMode = 'confirm';
  // Respuesta de /token?grant_type=refresh_token: código HTTP de rechazo o fallo de red
  let refreshFailure: number | 'network' | null = null;
  // Vencimiento que devuelve cada refresh: válido, no comprobable ('unverifiable') o un número dado
  let refreshExpiry: 'valid' | 'unverifiable' | number = 'valid';
  // Vencimiento de la sesión que devuelve el login con contraseña (null: el normal)
  let passwordExpiry: unknown = null;
  // Recuperación de contraseña
  const recorded: RecordedRequest[] = [];
  let recoverFailure: number | 'network' | null = null;
  let verifyMode: VerifyMode = 'ok';
  let verifyExpiresIn = 3600;
  let updateMode: UpdateMode = 'ok';

  const routeOf = (url: string): Route | null => {
    if (url.includes('grant_type=password')) return 'password';
    if (url.includes('grant_type=refresh_token')) return 'refresh';
    if (url.includes('/logout')) return 'logout';
    if (url.includes('/signup')) return 'signup';
    if (url.includes('/recover')) return 'recover';
    if (url.includes('/verify')) return 'verify';
    if (/\/auth\/v1\/user(\?|$)/.test(url)) return 'user';
    return null;
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const route = routeOf(url);
    if (!route) return new Response('{}', { status: 404 });
    calls.push(route);
    const gate = held.get(route)?.shift();
    if (gate) await gate.promise;

    if (route === 'recover' || route === 'verify' || route === 'user' || route === 'logout') {
      const raw = init?.body ? String(init.body) : null;
      recorded.push({
        route,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
        authorization: headerOf(init, 'Authorization'),
      });
    }

    if (route === 'recover') {
      if (recoverFailure === 'network') throw new TypeError('Failed to fetch');
      if (typeof recoverFailure === 'number') {
        return json(recoverFailure, { code: recoverFailure, error_code: 'over_email_send_rate_limit', msg: 'fallo simulado' });
      }
      // GoTrue responde igual exista o no la cuenta
      return json(200, {});
    }
    if (route === 'verify') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string };
      if (verifyMode === 'expired') {
        return json(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      }
      const recoveryUser = String(body.email).split('@')[0];
      const session = fakeSession(recoveryUser, verifyExpiresIn);
      return json(200, verifyMode === 'unverifiable' ? { ...session, expires_at: 'pronto' } : session);
    }
    if (route === 'user') {
      const subject = subjectOf(headerOf(init, 'Authorization'));
      if (updateMode === 'network') throw new TypeError('Failed to fetch');
      if (updateMode === 'server') return json(500, { code: 500, error_code: 'unexpected_failure', msg: 'fallo simulado' });
      if (updateMode === 'weak') {
        return json(422, { code: 422, error_code: 'weak_password', msg: 'Password is too weak', weak_password: { reasons: ['length'] } });
      }
      if (updateMode === 'same') {
        return json(422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' });
      }
      if (updateMode === 'badJwt') return json(403, { code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' });
      const id = updateMode === 'mismatch' ? 'otro' : subject;
      return json(200, { id, aud: 'authenticated', role: 'authenticated', email: `${String(id)}@prueba.test`, app_metadata: {}, user_metadata: {} });
    }

    if (route === 'logout') {
      if (logoutFailure === 'network') throw new TypeError('Failed to fetch');
      if (typeof logoutFailure === 'number') {
        const codes: Record<number, string> = {
          401: 'bad_jwt',
          403: 'session_not_found',
          404: 'user_not_found',
          429: 'over_request_rate_limit',
        };
        const body = { code: logoutFailure, error_code: codes[logoutFailure] ?? 'unexpected_failure', msg: 'fallo simulado' };
        return new Response(JSON.stringify(body), { status: logoutFailure, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(null, { status: 204 });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string; refresh_token?: string };

    if (route === 'signup') {
      const userId = String(body.email).split('@')[0];
      if (signupMode === 'weakPassword') {
        const error = { code: 422, error_code: 'weak_password', msg: 'Password is too weak', weak_password: { reasons: ['length'] } };
        return new Response(JSON.stringify(error), { status: 422, headers: { 'Content-Type': 'application/json' } });
      }
      if (signupMode === 'userExists' || signupMode === 'emailExists') {
        const errorCode = signupMode === 'userExists' ? 'user_already_exists' : 'email_exists';
        const error = { code: 422, error_code: errorCode, msg: 'User already registered' };
        return new Response(JSON.stringify(error), { status: 422, headers: { 'Content-Type': 'application/json' } });
      }
      // Con confirmación por correo GoTrue devuelve solo el usuario (también si ya existía)
      const payload = signupMode === 'session' ? fakeSession(userId) : { ...fakeSession(userId).user, identities: [] };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (route === 'refresh' && refreshFailure !== null) {
      if (refreshFailure === 'network') throw new TypeError('Failed to fetch');
      const error = { code: refreshFailure, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' };
      return new Response(JSON.stringify(error), { status: refreshFailure, headers: { 'Content-Type': 'application/json' } });
    }

    const userId = route === 'password' ? String(body.email).split('@')[0] : String(body.refresh_token).split('-')[1];
    if (route === 'password' && passwordExpiry !== null) {
      const odd = { ...fakeSession(userId), expires_at: passwordExpiry };
      return new Response(JSON.stringify(odd), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (route === 'refresh' && refreshExpiry !== 'valid') {
      // Cede el turno al bucle de eventos: un ciclo de renovaciones no bloquea los temporizadores
      await new Promise((resolve) => setTimeout(resolve, 0));
      // expires_in válido (el SDK acepta la sesión) y expires_at no comprobable o el número indicado
      const odd = { ...fakeSession(userId), expires_at: refreshExpiry === 'unverifiable' ? 'pronto' : refreshExpiry };
      return new Response(JSON.stringify(odd), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify(fakeSession(userId)), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return {
    fetch: fetchImpl,
    calls,
    // Peticiones de recuperación y logout (cuerpo y Authorization)
    recorded,
    failRecover(failure: number | 'network' | null) {
      recoverFailure = failure;
    },
    setVerifyMode(mode: VerifyMode, expiresInSeconds = 3600) {
      verifyMode = mode;
      verifyExpiresIn = expiresInSeconds;
    },
    setUpdateMode(mode: UpdateMode) {
      updateMode = mode;
    },
    failLogout(failure: number | 'network' | null) {
      logoutFailure = failure;
    },
    failRefresh(failure: number | 'network' | null) {
      refreshFailure = failure;
    },
    setRefreshExpiry(mode: 'valid' | 'unverifiable' | number) {
      refreshExpiry = mode;
    },
    setPasswordExpiry(value: unknown) {
      passwordExpiry = value;
    },
    setSignupMode(mode: SignupMode) {
      signupMode = mode;
    },
    // Retiene la siguiente petición de la ruta; devuelve la función para soltarla
    hold(route: Route): () => void {
      const gate = deferred<void>();
      held.set(route, [...(held.get(route) ?? []), gate]);
      return () => gate.resolve();
    },
  };
}

// Espera a que se procesen las promesas pendientes
export const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
