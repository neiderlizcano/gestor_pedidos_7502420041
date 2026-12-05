import { onScopeDispose, watch, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { confirmAction } from './confirm-action';

/** Protege el borrador únicamente mientras su vista Ionic está activa. */
export function useDraftExit(
  usable: Readonly<Ref<boolean>>,
  hasUnsavedChanges: Readonly<Ref<boolean>>,
  shouldGuardNavigation: () => boolean,
) {
  const route = useRoute();
  const router = useRouter();
  let activePath: string | null = null;
  let pendingExit: { abort: AbortController; result: Promise<boolean> } | undefined;

  function cancelPending(): void {
    pendingExit?.abort.abort();
  }

  function confirmDiscard(): Promise<boolean> {
    if (!usable.value || activePath === null) return Promise.resolve(false);
    if (!hasUnsavedChanges.value) return Promise.resolve(true);
    if (!pendingExit) {
      const abort = new AbortController();
      const result = confirmAction({
        header: '¿Descartar los cambios?',
        message: 'Se perderán los cambios que todavía no has guardado.',
        buttons: [
          { text: 'Seguir editando', role: 'cancel' },
          { text: 'Descartar cambios', role: 'discard' },
        ],
      }, 'discard', abort.signal).catch(() => false).finally(() => { pendingExit = undefined; });
      pendingExit = { abort, result };
    }
    return pendingExit.result;
  }

  const stop = router.beforeEach((to, from) => {
    if (from.path !== activePath || to.path === from.path || to.meta.access === 'guest') return true;
    if (!usable.value || !shouldGuardNavigation()) return true;
    return confirmDiscard();
  });
  onIonViewWillEnter(() => { activePath = route.path; });
  onIonViewDidLeave(() => {
    activePath = null;
    cancelPending();
  });
  watch(usable, (now) => { if (!now) cancelPending(); }, { flush: 'sync' });
  onScopeDispose(() => {
    activePath = null;
    stop();
    cancelPending();
  });
  return { confirmDiscard };
}
