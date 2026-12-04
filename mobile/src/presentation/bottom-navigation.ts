import { onScopeDispose, readonly, shallowRef } from 'vue';
import type { RouteLocationNormalized } from 'vue-router';
import { HOME_PATH, ORDERS_PATH, PROFILE_PATH, REPORTS_PATH } from './auth/navigation';

export type BottomDestination = typeof HOME_PATH | typeof ORDERS_PATH | typeof REPORTS_PATH | typeof PROFILE_PATH;

declare module 'vue-router' {
  interface RouteMeta {
    bottomDestination?: BottomDestination;
    hideBottomNavigation?: boolean;
  }
}

export function visibleBottomDestination(
  { meta }: Pick<RouteLocationNormalized, 'meta'>,
  usableSession: boolean,
  keyboardOpen: boolean,
): BottomDestination | undefined {
  if (meta.access === 'private' && usableSession && !keyboardOpen && !meta.hideBottomNavigation) {
    return meta.bottomDestination;
  }
}

/** Android puede redimensionar todo el WebView con el IME, sin emitir ionKeyboardDidShow. */
export function useAndroidKeyboardResize(
  viewport: Pick<Window, 'innerHeight' | 'innerWidth' | 'addEventListener' | 'removeEventListener'>,
  editing: () => boolean,
) {
  const visible = shallowRef(false);
  let width = viewport.innerWidth;
  let fullHeight = viewport.innerHeight;

  function update(): void {
    const height = viewport.innerHeight;
    const hasInput = editing();
    if (viewport.innerWidth !== width || (!hasInput && !visible.value)) {
      width = viewport.innerWidth;
      fullHeight = height;
    } else {
      fullHeight = Math.max(fullHeight, height);
    }
    // Ignora cambios pequeños de barras del sistema y desplazamiento de la página.
    visible.value = (hasInput || visible.value) && fullHeight - height >= 120;
  }

  viewport.addEventListener('resize', update);
  onScopeDispose(() => viewport.removeEventListener('resize', update));
  return readonly(visible);
}
