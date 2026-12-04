import { computed, ref, shallowRef } from 'vue';
import type { OrderUseCases } from '../../application/ports/in/order-use-cases';
import { ORDER_STATES, type Order } from '../../domain/model/Order';
import { distinctValues } from '../../domain/model/report-rules';
import { useOperationFlow } from '../orders/order-flow';
import { orderErrorMessage } from '../orders/order-messages';

/**
 * Valores para los selectores de los filtros, tomados de los pedidos propios. La API compara
 * con coincidencia exacta (mayúsculas y acentos): elegir un valor real evita búsquedas vacías
 * por diferencias de escritura. Un valor que no aparece en tus pedidos no puede dar resultados.
 */
export function useFilterOptionsViewModel(orders: OrderUseCases) {
  const { busy, run, restart } = useOperationFlow<'load'>();
  const status = ref<'loading' | 'ready' | 'error'>('loading');
  const source = shallowRef<Order[]>([]);
  const errorMessage = ref<string | null>(null);

  // Catálogo de la app y, además, los estados que tengan tus pedidos aunque no estén en él
  const states = computed(() => [
    ...ORDER_STATES,
    ...distinctValues(source.value, (order) => order.estado).filter((estado) => !(ORDER_STATES as readonly string[]).includes(estado)),
  ]);
  const countries = computed(() => distinctValues(source.value, (order) => order.pais));
  const departments = (pais: string | null): string[] =>
    distinctValues(source.value.filter((order) => pais === null || order.pais === pais), (order) => order.departamento);
  const cities = (pais: string | null, departamento: string | null): string[] =>
    distinctValues(
      source.value.filter((order) => (pais === null || order.pais === pais) && (departamento === null || order.departamento === departamento)),
      (order) => order.ciudad,
    );
  const empty = computed(() => status.value === 'ready' && source.value.length === 0);

  async function load(): Promise<void> {
    if (busy.value !== null) return;
    errorMessage.value = null;
    if (status.value !== 'ready') status.value = 'loading';
    const result = await run('load', () => orders.list());
    if (!result) return;
    if (!result.ok) {
      if (status.value !== 'ready') status.value = 'error';
      errorMessage.value = orderErrorMessage(result.error, 'list');
      return;
    }
    source.value = result.value;
    status.value = 'ready';
  }

  function reset(): void {
    restart();
    status.value = 'loading';
    source.value = [];
    errorMessage.value = null;
  }

  return { status, busy, errorMessage, states, countries, departments, cities, empty, load, reset };
}
