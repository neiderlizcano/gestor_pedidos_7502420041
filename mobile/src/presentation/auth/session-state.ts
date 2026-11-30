import { computed, getCurrentScope, onScopeDispose, readonly, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { AuthUseCases } from '../../application/ports/in/auth-use-cases';
import { hasUsableSession, hasVerifiableExpiry, type SessionState } from '../../domain/model/AuthSession';
import { isPendingState } from './navigation';

// Estado de sesión reactivo para las vistas; se desuscribe al destruir el componente
export function useSessionState(auth: AuthUseCases): Readonly<Ref<SessionState>> {
  const state = shallowRef<SessionState>(auth.state);
  const unsubscribe = auth.subscribe((next) => {
    state.value = next;
  });
  if (getCurrentScope()) onScopeDispose(unsubscribe);
  return readonly(state);
}

export interface SessionAccess {
  readonly state: Readonly<Ref<SessionState>>;
  // Hay sesión vigente: se puede mostrar contenido privado
  readonly usable: ComputedRef<boolean>;
  // Inicializando, renovando o cerrando sesión: se muestra un indicador en lugar del contenido
  readonly pending: ComputedRef<boolean>;
  // Cierre de sesión en curso (el contenido privado ya está oculto)
  readonly signingOut: ComputedRef<boolean>;
}

/**
 * Acceso a contenido privado según el estado y el reloj. Al llegar el vencimiento del token
 * se vuelve a evaluar, aunque el servicio aún no haya cambiado de estado.
 */
export function useSessionAccess(auth: AuthUseCases, now: () => number = () => Date.now()): SessionAccess {
  const state = useSessionState(auth);
  const tick = shallowRef(0);
  let cancelTimer: (() => void) | null = null;

  const stopWatch = watch(
    state,
    (current) => {
      cancelTimer?.();
      cancelTimer = null;
      if (current.status !== 'signedIn' || !hasVerifiableExpiry(current.session)) return;
      const delay = Math.max((current.session.expiresAt as number) - now(), 0);
      const id = setTimeout(() => (tick.value += 1), Math.min(delay, 2_147_483_647));
      cancelTimer = () => clearTimeout(id);
    },
    { immediate: true },
  );
  if (getCurrentScope()) {
    onScopeDispose(() => {
      stopWatch();
      cancelTimer?.();
    });
  }

  const usable = computed(() => {
    void tick.value;
    return hasUsableSession(state.value, now());
  });
  const pending = computed(() => isPendingState(state.value) || (state.value.status === 'signedIn' && !usable.value));
  const signingOut = computed(() => state.value.status === 'signingOut');
  return { state, usable, pending, signingOut };
}

// Espera a que termine la inicialización, la renovación o el cierre; evita decidir antes de tiempo
export function waitForSettled(auth: AuthUseCases): Promise<SessionState> {
  if (!isPendingState(auth.state)) return Promise.resolve(auth.state);
  return new Promise((resolve) => {
    let unsubscribe: (() => void) | null = null;
    let done = false;
    unsubscribe = auth.subscribe((state) => {
      if (done || isPendingState(state)) return;
      done = true;
      resolve(state);
      // subscribe notifica de inmediato: la baja puede llegar antes de tener la función
      queueMicrotask(() => unsubscribe?.());
    });
  });
}
