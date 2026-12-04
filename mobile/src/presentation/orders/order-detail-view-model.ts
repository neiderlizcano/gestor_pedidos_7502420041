import { computed, ref, shallowRef } from 'vue';
import type { OrderUseCases } from '../../application/ports/in/order-use-cases';
import { isOrderError } from '../../domain/exceptions/OrderError';
import { isUncertainOutcome } from '../../domain/exceptions/ApiError';
import type { Order } from '../../domain/model/Order';
import { useOperationFlow } from './order-flow';
import { UNCERTAIN_DELETE_MESSAGE, orderErrorMessage } from './order-messages';

/**
 * Estado del detalle:
 * - loading: consulta en curso.
 * - ready: hay pedido.
 * - notFound: no existe o no es de la cuenta (la API no distingue ambos casos).
 * - loadError: no se pudo consultar.
 */
export type OrderDetailStatus = 'loading' | 'ready' | 'notFound' | 'loadError';

const isNotFound = (error: unknown): boolean => isOrderError(error) && error.code === 'NOT_FOUND';

/**
 * ViewModel del detalle de un pedido y de su eliminación (solo tras confirmar). Tras una
 * eliminación de resultado incierto se bloquea repetirla hasta volver a consultar.
 */
export function useOrderDetailViewModel(orders: OrderUseCases) {
  const { busy, run, restart } = useOperationFlow<'load' | 'delete'>();
  const id = ref<number | null>(null);
  const status = ref<OrderDetailStatus>('loading');
  const order = shallowRef<Order | null>(null);
  const errorMessage = ref<string | null>(null);
  const uncertain = ref(false);
  const confirmingDelete = ref(false);
  const deleted = ref(false);

  const canDelete = computed(
    () => busy.value === null && status.value === 'ready' && !uncertain.value && !deleted.value,
  );

  async function load(orderId: number | null = id.value): Promise<void> {
    if (busy.value !== null || deleted.value) return;
    if (orderId !== id.value) {
      // Otro pedido: no se muestra nada del anterior
      id.value = orderId;
      order.value = null;
      status.value = 'loading';
    }
    errorMessage.value = null;
    if (orderId === null) {
      status.value = 'notFound';
      return;
    }
    const result = await run('load', () => orders.get(orderId));
    if (!result) return;
    if (!result.ok) {
      if (isNotFound(result.error)) {
        order.value = null;
        status.value = 'notFound';
      } else if (order.value === null) {
        status.value = 'loadError';
      }
      errorMessage.value = isNotFound(result.error) ? null : orderErrorMessage(result.error, 'load');
      return;
    }
    // Una consulta correcta muestra el estado real: se levanta el bloqueo por resultado incierto
    uncertain.value = false;
    order.value = result.value;
    status.value = 'ready';
  }

  function requestDelete(): void {
    if (canDelete.value) confirmingDelete.value = true;
  }

  function cancelDelete(): void {
    confirmingDelete.value = false;
  }

  // Solo tras confirmar en el diálogo; true si el pedido se eliminó
  async function confirmDelete(): Promise<boolean> {
    if (!confirmingDelete.value || !canDelete.value || id.value === null) return false;
    confirmingDelete.value = false;
    const orderId = id.value;
    errorMessage.value = null;
    const result = await run('delete', () => orders.delete(orderId));
    if (!result) return false;
    if (!result.ok) {
      if (isNotFound(result.error)) {
        order.value = null;
        status.value = 'notFound';
        errorMessage.value = orderErrorMessage(result.error, 'delete');
      } else if (isOrderError(result.error) && isUncertainOutcome(result.error.code)) {
        uncertain.value = true;
        errorMessage.value = UNCERTAIN_DELETE_MESSAGE;
      } else {
        errorMessage.value = orderErrorMessage(result.error, 'delete');
      }
      return false;
    }
    deleted.value = true;
    order.value = null;
    return true;
  }

  // Salir de la pantalla: las respuestas pendientes ya no cuentan y no quedan datos en memoria
  function reset(): void {
    restart();
    id.value = null;
    status.value = 'loading';
    order.value = null;
    errorMessage.value = null;
    uncertain.value = false;
    confirmingDelete.value = false;
    deleted.value = false;
  }

  return {
    id, status, order, busy, errorMessage, uncertain, confirmingDelete, canDelete,
    load, requestDelete, cancelDelete, confirmDelete, reset,
  };
}
