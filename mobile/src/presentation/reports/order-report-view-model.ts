import { computed, ref, shallowRef } from 'vue';
import type { Order } from '../../domain/model/Order';
import { REPORT_PAGE_SIZE, type OrderReportPage, type ReportPageRequest } from '../../domain/model/Report';
import { groupOrders, summarizeOrders } from '../../domain/model/report-rules';
import { useOperationFlow } from '../orders/order-flow';
import { reportErrorMessage } from './report-messages';

/**
 * Estado del reporte:
 * - idle: aún no se ha consultado.
 * - loading: primera página en curso.
 * - ready: hay resultados cargados (pueden ser cero).
 * - error: falló la primera página.
 */
export type OrderReportStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ReportMetric = 'count' | 'value';

// Cómo agrupar los resultados para la distribución, según el filtro aplicado
export interface ReportGrouping {
  readonly title: string;
  readonly key: (order: Order) => string;
}

type Query<F> = (filter: F, page: ReportPageRequest) => Promise<OrderReportPage>;

/**
 * ViewModel común a los dos reportes de pedidos. Carga páginas de la API y calcula los
 * indicadores solo sobre los pedidos cargados; `complete` indica si son todos los del filtro
 * (la API no informa totales, solo si hay otra página).
 */
export function useOrderReportViewModel<F>(query: Query<F>, grouping: (filter: F) => ReportGrouping) {
  const { busy, run, restart } = useOperationFlow<'search' | 'more'>();
  const status = ref<OrderReportStatus>('idle');
  const applied = shallowRef<F | null>(null);
  const items = shallowRef<Order[]>([]);
  const hasNext = ref(false);
  const nextPage = ref(0);
  const errorMessage = ref<string | null>(null);
  const selected = ref<string | null>(null);
  const metric = ref<ReportMetric>('count');

  const summary = computed(() => summarizeOrders(items.value));
  const activeGrouping = computed(() => (applied.value === null ? null : grouping(applied.value)));
  const groups = computed(() => (activeGrouping.value ? groupOrders(items.value, activeGrouping.value.key) : []));
  const visibleItems = computed(() => {
    const by = activeGrouping.value;
    return selected.value === null || !by ? items.value : items.value.filter((order) => by.key(order) === selected.value);
  });
  const complete = computed(() => status.value === 'ready' && !hasNext.value);

  async function search(filter: F): Promise<void> {
    restart();
    applied.value = filter;
    items.value = [];
    hasNext.value = false;
    nextPage.value = 0;
    selected.value = null;
    errorMessage.value = null;
    status.value = 'loading';
    const result = await run('search', () => query(filter, { pagina: 0, tamano: REPORT_PAGE_SIZE }));
    if (!result) return;
    if (!result.ok) {
      status.value = 'error';
      errorMessage.value = reportErrorMessage(result.error);
      return;
    }
    items.value = [...result.value.items];
    hasNext.value = result.value.haySiguiente;
    nextPage.value = 1;
    status.value = 'ready';
  }

  // Siguiente página del mismo filtro; un fallo conserva lo ya cargado
  async function loadMore(): Promise<void> {
    if (busy.value !== null || !hasNext.value || applied.value === null) return;
    errorMessage.value = null;
    const filter = applied.value;
    const result = await run('more', () => query(filter, { pagina: nextPage.value, tamano: REPORT_PAGE_SIZE }));
    if (!result) return;
    if (!result.ok) {
      errorMessage.value = reportErrorMessage(result.error);
      return;
    }
    // Las páginas no comparten instantánea: se descarta lo que ya estaba cargado
    const lastId = items.value.length > 0 ? items.value[items.value.length - 1].id : 0;
    items.value = [...items.value, ...result.value.items.filter((order) => order.id > lastId)];
    hasNext.value = result.value.haySiguiente;
    nextPage.value += 1;
  }

  function select(key: string | null): void {
    selected.value = key;
  }

  // Salir de la pantalla: lo pendiente ya no cuenta y no quedan datos en memoria
  function reset(): void {
    restart();
    status.value = 'idle';
    applied.value = null;
    items.value = [];
    hasNext.value = false;
    nextPage.value = 0;
    errorMessage.value = null;
    selected.value = null;
    metric.value = 'count';
  }

  return {
    status, applied, items, visibleItems, hasNext, busy, errorMessage, summary, groups, activeGrouping, selected,
    metric, complete, search, loadMore, select, reset,
  };
}
