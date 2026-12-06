import { computed, ref, shallowRef } from 'vue';
import type { OrderUseCases } from '../../application/ports/in/order-use-cases';
import type { Order } from '../../domain/model/Order';
import { describeLoadedOrders, searchOrders } from './order-dashboard';
import { useOperationFlow } from './order-flow';
import { orderErrorMessage } from './order-messages';

/**
 * Estado de la lista:
 * - loading: primera consulta en curso.
 * - ready: lista consultada (puede estar vacía).
 * - loadError: no se pudo consultar y no hay datos que mostrar.
 */
export type OrderListStatus = 'loading' | 'ready' | 'loadError';

// ViewModel de «Mis pedidos»: consulta la lista de pedidos propios
export function useOrderListViewModel(orders: OrderUseCases) {
  const { busy, run, restart } = useOperationFlow<'list'>();
  const status = ref<OrderListStatus>('loading');
  const items = shallowRef<Order[]>([]);
  const errorMessage = ref<string | null>(null);
  const search = ref('');
  const selectedState = ref<string | null>(null);
  const loaded = computed(() => describeLoadedOrders(items.value));
  const visibleItems = computed(() => searchOrders(items.value, search.value, selectedState.value));
  const matchesLabel = computed(() => {
    if (!search.value.trim() && selectedState.value === null) return null;
    const count = visibleItems.value.length;
    return count === 1 ? '1 coincidencia' : `${count.toLocaleString('es-CO')} coincidencias`;
  });

  function clearFilters(): void {
    search.value = '';
    selectedState.value = null;
  }

  async function load(): Promise<void> {
    if (busy.value !== null) return;
    errorMessage.value = null;
    const result = await run('list', () => orders.list());
    if (!result) return;
    if (!result.ok) {
      // Si ya había una lista se conserva a la vista, con el aviso del fallo
      if (status.value !== 'ready') status.value = 'loadError';
      errorMessage.value = orderErrorMessage(result.error, 'list');
      return;
    }
    items.value = result.value;
    status.value = 'ready';
  }

  // Salir de la pantalla: las respuestas pendientes ya no cuentan y no quedan datos en memoria
  function reset(): void {
    restart();
    status.value = 'loading';
    items.value = [];
    errorMessage.value = null;
    clearFilters();
  }

  return { status, items, busy, errorMessage, search, selectedState, loaded, visibleItems, matchesLabel, clearFilters, load, reset };
}
