import { ref, shallowRef } from 'vue';
import type { UserProfile } from '../../domain/model/UserProfile';
import { useOperationFlow } from '../orders/order-flow';
import { reportErrorMessage } from './report-messages';

export type ProfileReportStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * ViewModel de los reportes del perfil propio: la API devuelve tu perfil si coincide con el
 * filtro o nada; nunca informa de perfiles de otras cuentas.
 */
export function useProfileReportViewModel<F>(query: (filter: F) => Promise<UserProfile | null>) {
  const { busy, run, restart } = useOperationFlow<'search'>();
  const status = ref<ProfileReportStatus>('idle');
  const applied = shallowRef<F | null>(null);
  const match = shallowRef<UserProfile | null>(null);
  const errorMessage = ref<string | null>(null);

  async function search(filter: F): Promise<void> {
    restart();
    applied.value = filter;
    match.value = null;
    errorMessage.value = null;
    status.value = 'loading';
    const result = await run('search', () => query(filter));
    if (!result) return;
    if (!result.ok) {
      status.value = 'error';
      errorMessage.value = reportErrorMessage(result.error);
      return;
    }
    match.value = result.value;
    status.value = 'ready';
  }

  function reset(): void {
    restart();
    status.value = 'idle';
    applied.value = null;
    match.value = null;
    errorMessage.value = null;
  }

  return { status, applied, match, busy, errorMessage, search, reset };
}
