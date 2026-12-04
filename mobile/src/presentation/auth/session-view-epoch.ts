import { readonly, shallowRef, watch, type Ref } from 'vue';
import type { SessionState } from '../../domain/model/AuthSession';

/** Invalida la caché visual de Ionic al perder la cuenta o cambiar de propietario. */
export function useSessionViewEpoch(state: Readonly<Ref<SessionState>>): Readonly<Ref<number>> {
  const epoch = shallowRef(0);
  let owner: string | undefined;

  watch(state, (current) => {
    // Una renovación no cambia de propietario. Las vistas ya ocultan datos durante la espera.
    if (current.status === 'refreshing') return;
    const nextOwner = current.status === 'signedIn' ? current.session.user.id : undefined;
    if (owner !== undefined && nextOwner !== owner) epoch.value++;
    owner = nextOwner;
  }, { immediate: true, flush: 'sync' });

  return readonly(epoch);
}
