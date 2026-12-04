import { defineComponent, effectScope, shallowRef } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { describe, expect, it } from 'vitest';
import type { AuthUseCases, SessionStateListener } from '../../src/application/ports/in/auth-use-cases';
import type { SessionState } from '../../src/domain/model/AuthSession';
import { followSessionChanges } from '../../src/presentation/auth/route-guard';
import { useSessionViewEpoch } from '../../src/presentation/auth/session-view-epoch';
import { useAndroidKeyboardResize, visibleBottomDestination } from '../../src/presentation/bottom-navigation';
import { useOperationFlow } from '../../src/presentation/orders/order-flow';
import { createAppRouter } from '../../src/presentation/router';

const signedIn = (id = 'account-a'): SessionState => ({
  status: 'signedIn', session: { user: { id, email: null }, expiresAt: 4_102_444_800_000 },
});

describe('teclado en WebView de Android', () => {
  it('distingue el IME de los cambios pequeños y la rotación', () => {
    const events = new EventTarget();
    const viewport = Object.assign(events, { innerHeight: 800, innerWidth: 360 });
    let editing = true;
    const scope = effectScope();
    const visible = scope.run(() => useAndroidKeyboardResize(viewport, () => editing))!;
    function resize(height: number, width = 360) {
      viewport.innerHeight = height;
      viewport.innerWidth = width;
      events.dispatchEvent(new Event('resize'));
    }
    resize(776);
    expect(visible.value).toBe(false);
    resize(497);
    expect(visible.value).toBe(true);
    editing = false;
    resize(600);
    expect(visible.value).toBe(true);
    resize(800);
    expect(visible.value).toBe(false);
    editing = true;
    resize(360, 800);
    expect(visible.value).toBe(false);
    scope.stop();
    resize(190, 800);
    expect(visible.value).toBe(false);
  });
});

// Conserva los registros reales del router. La prueba de navegación no necesita renderizar sus vistas.
function testRouter(auth: AuthUseCases) {
  const router = createAppRouter(auth, createMemoryHistory());
  const page = defineComponent({ render: () => null });
  for (const record of router.getRoutes()) {
    if (record.components) record.components.default = page;
  }
  return router;
}

function session(initial: SessionState) {
  let state = initial;
  const listeners = new Set<SessionStateListener>();
  const auth = {
    get state() { return state; },
    subscribe(listener: SessionStateListener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  } as unknown as AuthUseCases;
  return {
    auth,
    emit(next: SessionState) {
      state = next;
      listeners.forEach((listener) => listener(next));
    },
  };
}

describe('navegación inferior sobre las rutas de la app', () => {
  it.each([
    ['/inicio', '/inicio'], ['/pedidos', '/pedidos'], ['/pedidos/42', '/pedidos'],
    ['/reportes', '/reportes'], ['/reportes/pedidos/ubicacion', '/reportes'],
    ['/reportes/pedidos/estado-fechas', '/reportes'], ['/reportes/perfil/nombre', '/reportes'],
    ['/reportes/perfil/correo', '/reportes'], ['/perfil', '/perfil'], ['/perfil/apariencia', '/perfil'],
  ])('asocia %s a %s con una sesión utilizable', (path, expected) => {
    const router = createAppRouter(session(signedIn()).auth, createMemoryHistory());
    const route = router.resolve(path);
    expect(route.path).toBe(path);
    expect(route.matched).toHaveLength(1);
    expect(visibleBottomDestination(route, true, false)).toBe(expected);
    expect(visibleBottomDestination(route, false, false)).toBeUndefined();
    expect(visibleBottomDestination(route, true, true)).toBeUndefined();
  });

  it.each(['/login', '/registro', '/recuperar', '/diagnostico', '/acerca', '/pedidos/nuevo', '/pedidos/42/editar'])(
    'oculta la barra en %s', (path) => {
      const router = createAppRouter(session(signedIn()).auth, createMemoryHistory());
      expect(visibleBottomDestination(router.resolve(path), true, false)).toBeUndefined();
    },
  );

  it('restaura un enlace privado y conserva Atrás entre raíz, detalle y formulario', async () => {
    const { auth, emit } = session({ status: 'initializing' });
    const router = testRouter(auth);
    const navigation = router.push('/pedidos');
    await Promise.resolve();
    expect(router.currentRoute.value.matched).toHaveLength(0);
    emit(signedIn());
    await navigation;
    await router.push('/pedidos/42');
    await router.push('/pedidos/42/editar');
    async function backTo(expected: string) {
      await new Promise<void>((done) => {
        const stop = router.afterEach(() => { stop(); done(); });
        router.back();
      });
      expect(router.currentRoute.value.path).toBe(expected);
    }
    await backTo('/pedidos/42');
    await backTo('/pedidos');
  });

  it('conserva el destino tras login y vuelve a protegerlo tras logout', async () => {
    const { auth, emit } = session({ status: 'signedOut' });
    const router = testRouter(auth);
    await router.push('/perfil/apariencia');
    expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/perfil/apariencia');
    const stop = followSessionChanges(router, auth);
    async function changeTo(state: SessionState, expected: string) {
      await new Promise<void>((done) => {
        const stopChange = router.afterEach(() => { stopChange(); done(); });
        emit(state);
      });
      expect(router.currentRoute.value.path).toBe(expected);
    }
    await changeTo(signedIn(), '/perfil/apariencia');
    await changeTo({ status: 'signedOut' }, '/login');
    await router.push('/reportes');
    expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/reportes');
    stop();
  });
});

describe('caché visual por sesión', () => {
  it('descarta el resultado pendiente de una vista destruida antes de que pueda navegar', async () => {
    const scope = effectScope();
    const flow = scope.run(() => useOperationFlow<'save'>())!;
    let resolve!: (value: string) => void;
    const slowSave = new Promise<string>((done) => { resolve = done; });
    const pending = flow.run('save', () => slowSave);
    scope.stop();
    resolve('saved');
    await expect(pending).resolves.toBeUndefined();
    expect(flow.busy.value).toBeNull();
  });

  it('conserva el outlet durante la renovación de la misma cuenta y lo cambia para otra cuenta', () => {
    const scope = effectScope();
    const state = shallowRef(signedIn());
    const epoch = scope.run(() => useSessionViewEpoch(state))!;
    state.value = { status: 'refreshing' };
    state.value = signedIn();
    expect(epoch.value).toBe(0);
    state.value = { status: 'refreshing' };
    state.value = signedIn('account-b');
    expect(epoch.value).toBe(1);
    scope.stop();
  });

  it('invalida la caché al empezar el cierre aunque la misma cuenta se autentique enseguida', () => {
    const scope = effectScope();
    const state = shallowRef(signedIn());
    const epoch = scope.run(() => useSessionViewEpoch(state))!;
    state.value = { status: 'signingOut' };
    state.value = { status: 'signedOut' };
    state.value = signedIn();
    expect(epoch.value).toBe(1);
    state.value = { status: 'unavailable', reason: 'STORAGE' };
    expect(epoch.value).toBe(2);
    scope.stop();
  });
});
