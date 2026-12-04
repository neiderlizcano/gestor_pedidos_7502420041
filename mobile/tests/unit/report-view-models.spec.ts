import { describe, expect, it, vi } from 'vitest';
import type { OrderUseCases } from '../../src/application/ports/in/order-use-cases';
import { OrderError } from '../../src/domain/exceptions/OrderError';
import { ReportError } from '../../src/domain/exceptions/ReportError';
import type { Order } from '../../src/domain/model/Order';
import type { OrderReportPage, ReportPageRequest } from '../../src/domain/model/Report';
import { useFilterOptionsViewModel } from '../../src/presentation/reports/filter-options-view-model';
import { useOrderReportViewModel } from '../../src/presentation/reports/order-report-view-model';
import { useProfileReportViewModel } from '../../src/presentation/reports/profile-report-view-model';

const order = (id: number, patch: Partial<Order> = {}): Order => ({
  id, fecha: '2026-05-01', fechaEnvio: '2026-05-02', fechaEntrega: '2026-05-05', cliente: `Cliente ${id}`,
  proveedor: 'Proveedor', valor: '100.00', estado: 'Pendiente', pais: 'Colombia', departamento: 'Bolívar',
  ciudad: 'Cartagena', nomenclaturaVivienda: 'Calle 1', propina: '1.00', ...patch,
});
const page = (items: Order[], haySiguiente: boolean, pagina = 0): OrderReportPage => ({ items, pagina, tamano: 50, haySiguiente });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Filter = { estado: string | null };
const byState = (filter: Filter) => (filter.estado === null ? { title: 'Por estado', key: (o: Order) => o.estado } : { title: 'Por ciudad', key: (o: Order) => o.ciudad });

describe('ViewModel de reportes de pedidos', () => {
  it('consulta la primera página y calcula los indicadores de lo cargado', async () => {
    const query = vi.fn(async () => page([order(1), order(2, { estado: 'Enviado', valor: '50.50' })], false));
    const vm = useOrderReportViewModel<Filter>(query, byState);
    expect(vm.status.value).toBe('idle');
    const search = vm.search({ estado: null });
    expect(vm.status.value).toBe('loading');
    await search;
    expect(query).toHaveBeenCalledWith({ estado: null }, { pagina: 0, tamano: 50 });
    expect(vm.status.value).toBe('ready');
    expect(vm.summary.value).toMatchObject({ count: 2, valueCents: 15050n, tipCents: 200n });
    expect(vm.complete.value).toBe(true);
    expect(vm.activeGrouping.value?.title).toBe('Por estado');
    expect(vm.groups.value.map((g) => g.key)).toEqual(['Enviado', 'Pendiente']);
  });

  it('con más páginas los indicadores no se presentan como completos; cargar más los amplía', async () => {
    const query = vi.fn(async (_f: Filter, request: ReportPageRequest) =>
      request.pagina === 0 ? page([order(1), order(2)], true) : page([order(2), order(3)], false, 1),
    );
    const vm = useOrderReportViewModel<Filter>(query, byState);
    await vm.search({ estado: 'Pendiente' });
    expect(vm.complete.value).toBe(false);
    expect(vm.hasNext.value).toBe(true);
    await vm.loadMore();
    expect(query).toHaveBeenLastCalledWith({ estado: 'Pendiente' }, { pagina: 1, tamano: 50 });
    // El pedido repetido entre páginas no se cuenta dos veces
    expect(vm.items.value.map((o) => o.id)).toEqual([1, 2, 3]);
    expect(vm.summary.value.count).toBe(3);
    expect(vm.complete.value).toBe(true);
  });

  it('error en la primera página: estado de error con mensaje; reintentar consulta de nuevo', async () => {
    const query = vi.fn().mockRejectedValueOnce(new ReportError('INVALID_DATA')).mockResolvedValueOnce(page([], false));
    const vm = useOrderReportViewModel<Filter>(query, byState);
    await vm.search({ estado: null });
    expect(vm.status.value).toBe('error');
    expect(vm.errorMessage.value).toMatch(/filtros/);
    await vm.search({ estado: null });
    expect(vm.status.value).toBe('ready');
    expect(vm.items.value).toEqual([]);
    expect(vm.summary.value.averageCents).toBeNull();
  });

  it('un fallo al cargar más conserva lo cargado', async () => {
    const query = vi.fn().mockResolvedValueOnce(page([order(1)], true)).mockRejectedValueOnce(new ReportError('NETWORK'));
    const vm = useOrderReportViewModel<Filter>(query, byState);
    await vm.search({ estado: null });
    await vm.loadMore();
    expect(vm.items.value).toHaveLength(1);
    expect(vm.hasNext.value).toBe(true);
    expect(vm.errorMessage.value).toMatch(/conexión/);
  });

  it('seleccionar un grupo filtra la lista sin cambiar los indicadores', async () => {
    const vm = useOrderReportViewModel<Filter>(async () => page([order(1), order(2, { estado: 'Enviado' })], false), byState);
    await vm.search({ estado: null });
    vm.select('Enviado');
    expect(vm.visibleItems.value.map((o) => o.id)).toEqual([2]);
    expect(vm.summary.value.count).toBe(2);
    vm.select(null);
    expect(vm.visibleItems.value).toHaveLength(2);
  });

  it('una consulta nueva descarta la respuesta de la anterior; salir borra los datos', async () => {
    const first = deferred<OrderReportPage>();
    const query = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(page([order(9)], false));
    const vm = useOrderReportViewModel<Filter>(query, byState);
    const stale = vm.search({ estado: null });
    await vm.search({ estado: 'Enviado' });
    first.resolve(page([order(1)], false));
    await stale;
    expect(vm.items.value.map((o) => o.id)).toEqual([9]);
    vm.reset();
    expect(vm.status.value).toBe('idle');
    expect(vm.items.value).toEqual([]);
  });
});

describe('opciones de los filtros', () => {
  const orders = (list: Order[] | Error) => ({
    list: vi.fn(async () => {
      if (list instanceof Error) throw list;
      return list;
    }),
  }) as unknown as OrderUseCases;

  it('estados del catálogo más los propios fuera de él; ubicaciones encadenadas', async () => {
    const vm = useFilterOptionsViewModel(orders([
      order(1, { estado: 'En reparto' }),
      order(2, { pais: 'Colombia', departamento: 'Antioquia', ciudad: 'Medellín' }),
      order(3, { pais: 'Perú', departamento: 'Lima', ciudad: 'Lima' }),
    ]));
    await vm.load();
    expect(vm.states.value).toEqual(['Pendiente', 'En preparación', 'Enviado', 'Entregado', 'Cancelado', 'En reparto']);
    expect(vm.countries.value).toEqual(['Colombia', 'Perú']);
    expect(vm.departments('Colombia')).toEqual(['Antioquia', 'Bolívar']);
    expect(vm.cities('Colombia', 'Antioquia')).toEqual(['Medellín']);
    expect(vm.cities(null, null)).toEqual(['Cartagena', 'Lima', 'Medellín']);
    expect(vm.empty.value).toBe(false);
  });

  it('sin pedidos: vacío; con error: mensaje y catálogo disponible', async () => {
    const empty = useFilterOptionsViewModel(orders([]));
    await empty.load();
    expect(empty.empty.value).toBe(true);
    const failing = useFilterOptionsViewModel(orders(new OrderError('NETWORK')));
    await failing.load();
    expect(failing.status.value).toBe('error');
    expect(failing.errorMessage.value).toMatch(/conexión/);
    expect(failing.states.value).toHaveLength(5);
  });
});

describe('ViewModel de reportes de perfil', () => {
  it('coincidencia, sin coincidencia y error', async () => {
    const profile = { id: 'x', username: 'ana', nombre: 'Ana', email: 'ana@prueba.test' };
    const query = vi.fn()
      .mockResolvedValueOnce(profile)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new ReportError('TIMEOUT'));
    const vm = useProfileReportViewModel<{ correo: string }>(query);
    await vm.search({ correo: 'ana@prueba.test' });
    expect(vm.match.value).toEqual(profile);
    expect(vm.applied.value).toEqual({ correo: 'ana@prueba.test' });
    await vm.search({ correo: 'otra@prueba.test' });
    expect(vm.status.value).toBe('ready');
    expect(vm.match.value).toBeNull();
    await vm.search({ correo: 'ana@prueba.test' });
    expect(vm.status.value).toBe('error');
    expect(vm.errorMessage.value).toMatch(/tardó/);
    vm.reset();
    expect(vm.status.value).toBe('idle');
  });
});
