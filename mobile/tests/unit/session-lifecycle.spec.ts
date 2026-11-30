import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, effectScope } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MemorySessionStore } from '../../src/adapters/storage/MemorySessionStore';
import { createAuthFetch } from '../../src/adapters/supabase/auth-fetch';
import { authStorageKey, createSupabaseClient } from '../../src/adapters/supabase/createSupabaseClient';
import { SupabaseAuthGateway } from '../../src/adapters/supabase/SupabaseAuthGateway';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { AuthError } from '../../src/domain/exceptions/AuthError';
import { SIGN_OUT_FAILED_MESSAGE } from '../../src/presentation/auth/auth-messages';
import { useRegisterForm, useSignOut } from '../../src/presentation/auth/forms';
import { takeNotice, useNoticeConsumer } from '../../src/presentation/auth/notices';
import { followSessionChanges, installAuthGuard } from '../../src/presentation/auth/route-guard';
import { useSessionAccess } from '../../src/presentation/auth/session-state';
import { createFakeAuthServer, fakeSession, flush } from '../support/fake-supabase';

// SDK real + servidor de Auth simulado + router en memoria con las guardas de la app
const CONFIG = { url: 'https://proyectoprueba.supabase.co', publishableKey: 'sb_publishable_prueba123', projectRef: 'proyectoprueba' };
const KEY = authStorageKey(CONFIG.projectRef);
const T0 = Date.UTC(2026, 10, 26, 12, 0, 0);
const HOUR = 3_600_000;
// Más que la ventana de reintentos del SDK (30 s) y que su espera tras un fallo (60 s)
const BEYOND_SDK_RETRY = 61_000;

const Empty = defineComponent({ render: () => null });
const clients: SupabaseClient[] = [];

function memoryRouter(service: AuthApplicationService): Router {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/inicio', component: Empty, meta: { access: 'private' } },
      { path: '/pedidos', component: Empty, meta: { access: 'private' } },
      { path: '/login', component: Empty, meta: { access: 'guest' } },
      { path: '/registro', component: Empty, meta: { access: 'guest' } },
      { path: '/diagnostico', component: Empty, meta: { access: 'public' } },
    ],
  });
  installAuthGuard(router, service);
  return router;
}

/**
 * Montaje completo. `transport` decide qué fetch usa el SDK: por defecto el servidor simulado;
 * se puede envolver para simular cortes de red o peticiones que no terminan.
 */
function setup(
  options: {
    transport?: (server: ReturnType<typeof createFakeAuthServer>) => typeof fetch;
    operationTimeoutMs?: number;
    store?: MemorySessionStore;
  } = {},
) {
  const server = createFakeAuthServer();
  const store = options.store ?? new MemorySessionStore();
  const client = createSupabaseClient(CONFIG, store, {
    storageKey: KEY,
    fetch: options.transport ? options.transport(server) : server.fetch,
  });
  clients.push(client);
  const service = new AuthApplicationService(new SupabaseAuthGateway(client.auth), {
    operationTimeoutMs: options.operationTimeoutMs ?? 0,
  });
  const router = memoryRouter(service);
  const stop = followSessionChanges(router, service);
  return { server, store, client, service, router, stop };
}

const storedRefreshToken = async (store: MemorySessionStore) => {
  const raw = await store.getItem(KEY);
  return raw ? (JSON.parse(raw) as { refresh_token: string }).refresh_token : null;
};
const storedUserId = async (store: MemorySessionStore) => {
  const raw = await store.getItem(KEY);
  return raw ? (JSON.parse(raw) as { user: { id: string } }).user.id : null;
};
const refreshCalls = (calls: string[]) => calls.filter((route) => route === 'refresh').length;
const passwordCalls = (calls: string[]) => calls.filter((route) => route === 'password').length;

// Almacén cuyo borrado puede fallar, como un disco o un Keystore con problemas
class FailingRemoveStore extends MemorySessionStore {
  failRemove = false;

  override async removeItem(key: string): Promise<void> {
    if (this.failRemove) throw new AuthError('STORAGE');
    return super.removeItem(key);
  }
}

beforeEach(() => {
  // Solo se simula la fecha: los temporizadores siguen siendo reales
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(async () => {
  vi.useRealTimers();
  // Los avisos son globales: no se arrastran de una prueba a otra
  takeNotice();
  await Promise.all(clients.splice(0).map((client) => client.auth.dispose()));
});

async function signedInAt(ctx: ReturnType<typeof setup>, path = '/inicio') {
  await ctx.service.initialize();
  await ctx.service.signIn('a@prueba.test', 'x');
  await ctx.router.push(path);
  expect(ctx.router.currentRoute.value.fullPath).toBe(path);
}

describe('sesión vencida y navegación (SDK real, reloj simulado)', () => {
  it('token vencido sin eventos del SDK: oculta lo privado, renueva y luego deja entrar', async () => {
    const ctx = setup();
    await signedInAt(ctx);

    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');
    let arrived = false;
    const navigation = ctx.router.push('/pedidos').then(() => (arrived = true));
    await flush();

    // Renovación pendiente: sin acceso privado y sin navegar todavía
    expect(ctx.service.state.status).toBe('refreshing');
    expect(arrived).toBe(false);

    release();
    await navigation;
    expect(ctx.router.currentRoute.value.fullPath).toBe('/pedidos');
    expect(ctx.service.state.status).toBe('signedIn');
    if (ctx.service.state.status === 'signedIn') expect(ctx.service.state.session.expiresAt).toBeGreaterThan(Date.now());
    expect(refreshCalls(ctx.server.calls)).toBe(1);
  });

  it('refresh fallido por red: sin acceso privado, conserva el refresh token y se recupera', async () => {
    let networkDown = false;
    const ctx = setup({
      transport: (server) => async (input, init) => {
        if (networkDown && String(input).includes('grant_type=refresh_token')) {
          // Corte de red prolongado: el SDK agota su ventana de reintentos
          vi.setSystemTime(Date.now() + BEYOND_SDK_RETRY);
          throw new TypeError('Failed to fetch');
        }
        return server.fetch(input, init);
      },
    });
    await signedInAt(ctx);
    const tokenBefore = await storedRefreshToken(ctx.store);

    vi.setSystemTime(T0 + 2 * HOUR);
    networkDown = true;
    await ctx.router.push('/pedidos');

    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'NETWORK' });
    expect(ctx.router.currentRoute.value.fullPath).toBe('/login?redirect=/pedidos');
    // Vencer el token de acceso no borra el refresh token
    expect(await storedRefreshToken(ctx.store)).toBe(tokenBefore);

    networkDown = false;
    vi.setSystemTime(Date.now() + BEYOND_SDK_RETRY);
    await ctx.service.revalidate();
    await flush();
    expect(ctx.service.state.status).toBe('signedIn');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/pedidos');
  });

  it('refresh rechazado por el servidor: el SDK descarta la sesión y se va al login', async () => {
    const ctx = setup();
    await signedInAt(ctx);

    vi.setSystemTime(T0 + 2 * HOUR);
    ctx.server.failRefresh(400);
    await ctx.router.push('/pedidos');

    expect(ctx.service.state.status).toBe('signedOut');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/login?redirect=/pedidos');
    expect(await ctx.store.getItem(KEY)).toBeNull();
  });

  it('al volver al primer plano con el token vencido, la vista privada pasa a renovación', async () => {
    const ctx = setup();
    await signedInAt(ctx);
    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');

    // Lo que hace auth-container al recibir appStateChange / visibilitychange
    const resumed = ctx.service.revalidate();
    await flush();
    expect(ctx.service.state.status).toBe('refreshing');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/inicio');

    release();
    await resumed;
    expect(ctx.service.state.status).toBe('signedIn');
  });
});

describe('plazos de Auth (SDK real + transporte con cancelación)', () => {
  it('refresh que no termina: TIMEOUT recuperable, sin borrar la sesión ni reintentar por su cuenta', async () => {
    let hang = false;
    let refreshRequests = 0;
    const ctx = setup({
      transport: (server) =>
        createAuthFetch({
          timeoutMs: 100,
          baseFetch: (input, init) => {
            if (hang && String(input).includes('grant_type=refresh_token')) {
              refreshRequests += 1;
              return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                  // Abortado por el plazo: se simula que pasó el tiempo de la ventana del SDK
                  vi.setSystemTime(Date.now() + BEYOND_SDK_RETRY);
                  reject(new DOMException('aborted', 'AbortError'));
                });
              });
            }
            return server.fetch(input, init);
          },
        }),
    });
    await signedInAt(ctx);
    const tokenBefore = await storedRefreshToken(ctx.store);

    vi.setSystemTime(T0 + 2 * HOUR);
    hang = true;
    await ctx.router.push('/pedidos');

    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });
    expect(ctx.router.currentRoute.value.fullPath).toBe('/login?redirect=/pedidos');
    expect(await storedRefreshToken(ctx.store)).toBe(tokenBefore);
    expect(refreshRequests).toBe(1);

    // El diagnóstico sigue disponible
    await ctx.router.push('/diagnostico');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/diagnostico');
  });
});

describe('avisos tras cerrar sesión con vistas reutilizadas', () => {
  it('login → registro con sesión → inicio → logout HTTP 429 → login con aviso que se consume', async () => {
    const ctx = setup();
    ctx.server.setSignupMode('session');
    await ctx.service.initialize();

    // La vista de login se crea una sola vez (Ionic la reutiliza): un único consumidor
    const scope = effectScope();
    const loginNotice = scope.run(() => useNoticeConsumer())!;
    ctx.router.afterEach((to, from) => {
      if (to.path === '/login') loginNotice.enter();
      else if (from.path === '/login') loginNotice.leave();
    });

    await ctx.router.push('/login');
    expect(loginNotice.notice.value).toBeNull();

    await ctx.router.push('/registro');
    const register = useRegisterForm(ctx.service);
    register.email.value = 'nuevo@prueba.test';
    register.password.value = 'clave-segura-1';
    register.confirmation.value = 'clave-segura-1';
    expect(await register.submit()).toBe(true);
    await flush();
    expect(ctx.router.currentRoute.value.fullPath).toBe('/inicio');

    ctx.server.failLogout(429);
    const { signOut, errorMessage } = useSignOut(ctx.service);
    expect(await signOut()).toBe(true);
    await flush();
    expect(errorMessage.value).toBeNull();
    expect(ctx.router.currentRoute.value.fullPath).toBe('/login');
    // Llega aunque la vista ya estuviera creada y aunque el aviso se fije después de navegar
    expect(loginNotice.notice.value).toMatch(/No se pudo confirmar el cierre en el servidor/);

    // Se consume: al volver a entrar ya no aparece
    await ctx.router.push('/diagnostico');
    await ctx.router.push('/login');
    expect(loginNotice.notice.value).toBeNull();
    scope.stop();
  });
});

describe('cola con plazos: operaciones vencidas (SDK real + HTTP simulado)', () => {
  it('refresh retenido y login que vence en la cola: no se envían credenciales y luego se recupera', async () => {
    const ctx = setup({ operationTimeoutMs: 100 });
    await signedInAt(ctx);
    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');

    await expect(ctx.service.revalidate()).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });

    // El login espera detrás del refresh retenido y vence antes de empezar: se cancela
    await expect(ctx.service.signIn('b@prueba.test', 'clave-b')).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: expect.stringMatching(/no se ejecutó/),
    });
    release();
    await flush();
    await flush();

    // Tras liberar la cola, las credenciales nunca se envían (solo el login inicial de a)
    expect(passwordCalls(ctx.server.calls)).toBe(1);
    // La renovación que gestiona el SDK se conserva, pero ni la operación vencida ni el aviso
    // TOKEN_REFRESHED restablecen el acceso: hace falta una recuperación explícita
    expect(refreshCalls(ctx.server.calls)).toBe(1);
    expect(await storedUserId(ctx.store)).toBe('a');
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'TIMEOUT' });

    // Recuperación: «Reintentar» lee lo guardado y la navegación privada vuelve a funcionar
    await ctx.service.recover();
    expect(ctx.service.state.status).toBe('signedIn');
    await ctx.router.push('/pedidos');
    expect(refreshCalls(ctx.server.calls)).toBe(1);
    expect(ctx.router.currentRoute.value.fullPath).toBe('/pedidos');
  });

  it('login ya enviado que vence: la sesión que llega tarde se descarta y no se adopta', async () => {
    const ctx = setup({ operationTimeoutMs: 100 });
    await ctx.service.initialize();
    await ctx.router.push('/login');
    const release = ctx.server.hold('password');

    await expect(ctx.service.signIn('a@prueba.test', 'x')).rejects.toMatchObject({ code: 'TIMEOUT' });
    // Ya había empezado: una única petición, sin reintentos
    expect(passwordCalls(ctx.server.calls)).toBe(1);

    release();
    await flush();
    await flush();
    // El SDK la guardó al llegar tarde; el servicio la borra y la revoca en lugar de adoptarla
    expect(await ctx.store.getItem(KEY)).toBeNull();
    expect(ctx.server.calls).toContain('logout');
    expect(ctx.service.state.status).toBe('signedOut');
    expect(ctx.router.currentRoute.value.path).toBe('/login');

    // Recuperación: un login nuevo, pedido por la persona usuaria
    await ctx.service.signIn('a@prueba.test', 'x');
    expect(ctx.service.state.status).toBe('signedIn');
    expect(passwordCalls(ctx.server.calls)).toBe(2);
  });
});

describe('sesión guardada sin vencimiento válido (SDK real)', () => {
  // Sesión con el formato del SDK y el vencimiento sustituido tal cual en el JSON guardado
  const storedWithExpiry = (json: string) =>
    JSON.stringify(fakeSession('a')).replace(/"expires_at":\d+/, `"expires_at":${json}`);

  it.each([
    ['null', 'null'],
    ['Infinity (1e400)', '1e400'],
    ['texto', '"pronto"'],
  ])('vencimiento %s: sin acceso privado hasta renovar; la renovación lo restablece', async (_name, json) => {
    const ctx = setup();
    await ctx.store.setItem(KEY, storedWithExpiry(json));
    const release = ctx.server.hold('refresh');

    const starting = ctx.service.initialize();
    let arrived = false;
    const navigation = ctx.router.push('/inicio').then(() => (arrived = true));
    await flush();
    expect(ctx.service.state.status).not.toBe('signedIn');
    expect(arrived).toBe(false);

    release();
    await starting;
    await navigation;
    expect(ctx.router.currentRoute.value.fullPath).toBe('/inicio');
    expect(ctx.service.state.status).toBe('signedIn');
    if (ctx.service.state.status === 'signedIn') {
      expect(Number.isFinite(ctx.service.state.session.expiresAt)).toBe(true);
      expect(ctx.service.state.session.expiresAt).toBeGreaterThan(Date.now());
    }
    expect(refreshCalls(ctx.server.calls)).toBe(1);
  });

  it('sin vencimiento y sin red: acceso bloqueado y el refresh token se conserva', async () => {
    const ctx = setup({
      transport: (server) => async (input, init) => {
        if (String(input).includes('grant_type=refresh_token')) {
          vi.setSystemTime(Date.now() + BEYOND_SDK_RETRY);
          throw new TypeError('Failed to fetch');
        }
        return server.fetch(input, init);
      },
    });
    const raw = storedWithExpiry('null');
    await ctx.store.setItem(KEY, raw);

    await expect(ctx.service.initialize()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'NETWORK' });
    await ctx.router.push('/inicio');
    expect(ctx.router.currentRoute.value.path).toBe('/login');
    expect(await storedRefreshToken(ctx.store)).toBe((JSON.parse(raw) as { refresh_token: string }).refresh_token);
  });

  it('sin vencimiento y refresh rechazado: no hay sesión y el SDK la descarta', async () => {
    const ctx = setup();
    await ctx.store.setItem(KEY, storedWithExpiry('null'));
    ctx.server.failRefresh(400);
    await ctx.service.initialize();
    expect(ctx.service.state.status).toBe('signedOut');
    expect(await ctx.store.getItem(KEY)).toBeNull();
  });
});

describe('cierre de sesión: contenido privado oculto desde el inicio (SDK real)', () => {
  it('logout retenido: oculta lo privado al instante y mantiene el bloqueo hasta verificar', async () => {
    const ctx = setup();
    await signedInAt(ctx);
    const scope = effectScope();
    const access = scope.run(() => useSessionAccess(ctx.service))!;
    expect(access.usable.value).toBe(true);
    const release = ctx.server.hold('logout');

    const { signOut } = useSignOut(ctx.service);
    const closing = signOut();
    // En el acto, antes de cualquier respuesta
    expect(ctx.service.state.status).toBe('signingOut');
    expect(access.usable.value).toBe(false);
    expect(access.signingOut.value).toBe(true);

    await flush();
    // El SDK ya borró lo local, pero /logout sigue pendiente: el bloqueo se mantiene
    expect(await ctx.store.getItem(KEY)).toBeNull();
    expect(ctx.service.state.status).toBe('signingOut');
    expect(ctx.router.currentRoute.value.fullPath).toBe('/inicio');

    release();
    expect(await closing).toBe(true);
    await flush();
    expect(ctx.service.state.status).toBe('signedOut');
    expect(ctx.router.currentRoute.value.path).toBe('/login');
    scope.stop();
  });

  it('fallo remoto 429: cierre local verificado, revocación no confirmada y nunca vuelve lo privado', async () => {
    const ctx = setup();
    await signedInAt(ctx);
    const seen: string[] = [];
    ctx.service.subscribe((state) => seen.push(state.status));
    ctx.server.failLogout(429);

    await expect(ctx.service.signOut()).resolves.toEqual({ localSession: 'closedAndVerified', remoteSignOut: 'unconfirmed' });
    await flush();
    expect(seen).toEqual(['signedIn', 'signingOut', 'signedOut']);
    expect(await ctx.store.getItem(KEY)).toBeNull();
  });

  it('fallo local: STORAGE con mensaje preciso, sin mostrar lo privado; reintentar completa el cierre', async () => {
    const store = new FailingRemoveStore();
    const ctx = setup({ store });
    await signedInAt(ctx);
    const seen: string[] = [];
    ctx.service.subscribe((state) => seen.push(state.status));
    store.failRemove = true;

    const { signOut, errorMessage } = useSignOut(ctx.service);
    expect(await signOut()).toBe(false);
    expect(errorMessage.value).toBe(SIGN_OUT_FAILED_MESSAGE);
    expect(ctx.service.state).toEqual({ status: 'unavailable', reason: 'STORAGE' });
    expect(seen.slice(seen.indexOf('signingOut'))).not.toContain('signedIn');
    await flush();
    expect(ctx.router.currentRoute.value.path).toBe('/login');

    store.failRemove = false;
    await ctx.service.revalidate();
    expect(ctx.service.state.status).toBe('signedOut');
    expect(await ctx.store.getItem(KEY)).toBeNull();
  });

  it('respuesta tardía: un refresh que termina durante el cierre no vuelve a mostrar lo privado', async () => {
    const ctx = setup();
    await signedInAt(ctx);
    const seen: string[] = [];
    ctx.service.subscribe((state) => seen.push(state.status));
    vi.setSystemTime(T0 + 2 * HOUR);
    const release = ctx.server.hold('refresh');

    const refreshing = ctx.service.revalidate();
    await flush();
    expect(ctx.service.state.status).toBe('refreshing');
    const closing = ctx.service.signOut();
    expect(ctx.service.state.status).toBe('signingOut');

    // La renovación llega con el cierre ya pedido
    release();
    await refreshing;
    await expect(closing).resolves.toMatchObject({ localSession: 'closedAndVerified' });
    await flush();

    expect(seen.slice(seen.indexOf('signingOut'))).not.toContain('signedIn');
    expect(ctx.service.state.status).toBe('signedOut');
    expect(await ctx.store.getItem(KEY)).toBeNull();
    expect(ctx.router.currentRoute.value.path).toBe('/login');
  });
});
