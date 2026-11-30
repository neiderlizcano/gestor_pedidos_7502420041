import { describe, expect, it } from 'vitest';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { AuthUseCases, SessionStateListener } from '../../src/application/ports/in/auth-use-cases';
import type { AuthSession, SessionState } from '../../src/domain/model/AuthSession';
import { followSessionChanges, installAuthGuard } from '../../src/presentation/auth/route-guard';

// Vencimiento lejano: una sesión vigente (sin vencimiento comprobable no daría acceso)
const session: AuthSession = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt: 4_102_444_800_000 };
const Empty = defineComponent({ render: () => null });

// Casos de uso con estado controlable por la prueba
function controllableAuth(initial: SessionState) {
  let state = initial;
  const listeners = new Set<SessionStateListener>();
  const auth = {
    get state() {
      return state;
    },
    subscribe(listener: SessionStateListener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  } as unknown as AuthUseCases;
  const emit = (next: SessionState) => {
    state = next;
    listeners.forEach((listener) => listener(next));
  };
  return { auth, emit };
}

// Mismas rutas y accesos que la app, con un router en memoria
function routerWith(auth: AuthUseCases) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/inicio' },
      { path: '/inicio', component: Empty, meta: { access: 'private' } },
      { path: '/pedidos', component: Empty, meta: { access: 'private' } },
      { path: '/login', component: Empty, meta: { access: 'guest' } },
      { path: '/registro', component: Empty, meta: { access: 'guest' } },
      { path: '/diagnostico', component: Empty, meta: { access: 'public' } },
    ],
  });
  installAuthGuard(router, auth);
  return router;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('guarda de navegación', () => {
  it('no redirige mientras la sesión se inicializa; espera y luego decide', async () => {
    const { auth, emit } = controllableAuth({ status: 'initializing' });
    const router = routerWith(auth);
    let finished = false;
    const navigation = router.push('/pedidos').then(() => (finished = true));
    await tick();
    // Sigue esperando: ni login ni la ruta privada
    expect(finished).toBe(false);
    expect(router.currentRoute.value.matched).toHaveLength(0);

    emit({ status: 'signedIn', session });
    await navigation;
    expect(router.currentRoute.value.fullPath).toBe('/pedidos');
  });

  it('si la inicialización termina sin sesión, lleva al login recordando el destino', async () => {
    const { auth, emit } = controllableAuth({ status: 'initializing' });
    const router = routerWith(auth);
    const navigation = router.push('/pedidos');
    await tick();
    emit({ status: 'signedOut' });
    await navigation;
    expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/pedidos');
  });

  it('el diagnóstico se abre sin esperar a la sesión', async () => {
    const { auth } = controllableAuth({ status: 'initializing' });
    const router = routerWith(auth);
    await router.push('/diagnostico');
    expect(router.currentRoute.value.fullPath).toBe('/diagnostico');
  });

  it('con sesión, login y registro llevan al inicio', async () => {
    const { auth } = controllableAuth({ status: 'signedIn', session });
    const router = routerWith(auth);
    await router.push('/registro');
    expect(router.currentRoute.value.fullPath).toBe('/inicio');
  });
});

describe('cambios de sesión con la vista abierta', () => {
  it('login correcto: del login al destino guardado', async () => {
    const { auth, emit } = controllableAuth({ status: 'signedOut' });
    const router = routerWith(auth);
    await router.push('/login?redirect=/pedidos');
    const stop = followSessionChanges(router, auth);

    emit({ status: 'signedIn', session });
    await tick();
    expect(router.currentRoute.value.fullPath).toBe('/pedidos');
    stop();
  });

  it('cierre de sesión o almacenamiento no disponible: de la zona privada al login', async () => {
    const { auth, emit } = controllableAuth({ status: 'signedIn', session });
    const router = routerWith(auth);
    await router.push('/inicio');
    const stop = followSessionChanges(router, auth);

    emit({ status: 'unavailable', reason: 'STORAGE' });
    await tick();
    expect(router.currentRoute.value.fullPath).toBe('/login');
    stop();
  });

  it('el diagnóstico no se mueve al cambiar la sesión', async () => {
    const { auth, emit } = controllableAuth({ status: 'signedIn', session });
    const router = routerWith(auth);
    await router.push('/diagnostico');
    const stop = followSessionChanges(router, auth);
    emit({ status: 'signedOut' });
    await tick();
    expect(router.currentRoute.value.fullPath).toBe('/diagnostico');
    stop();
  });
});
