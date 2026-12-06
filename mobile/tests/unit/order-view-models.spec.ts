import { describe, expect, it, vi } from 'vitest';
import type { OrderUseCases } from '../../src/application/ports/in/order-use-cases';
import { OrderError } from '../../src/domain/exceptions/OrderError';
import type { Order, OrderData } from '../../src/domain/model/Order';
import { parseOrderId } from '../../src/presentation/auth/navigation';
import { useOrderDetailViewModel } from '../../src/presentation/orders/order-detail-view-model';
import { emptyOrderData, useOrderFormViewModel } from '../../src/presentation/orders/order-form-view-model';
import { useOrderListViewModel } from '../../src/presentation/orders/order-list-view-model';
import {
  UNCERTAIN_CREATE_MESSAGE, UNCERTAIN_DELETE_MESSAGE, UNCERTAIN_UPDATE_MESSAGE,
} from '../../src/presentation/orders/order-messages';
import { setOrderNotice, takeOrderNotice } from '../../src/presentation/orders/order-notices';

const DATA: OrderData = {
  fecha: '2026-05-01',
  fechaEnvio: '2026-05-02',
  fechaEntrega: '2026-05-05',
  cliente: 'Cliente Prueba',
  proveedor: 'Proveedor Prueba',
  valor: '150000.50',
  estado: 'Pendiente',
  pais: 'Colombia',
  departamento: 'Cesar',
  ciudad: 'Valledupar',
  nomenclaturaVivienda: 'Calle 1 # 2-3',
  propina: '0.00',
};
const ORDER: Order = { id: 7, ...DATA };
const TODAY = '2026-05-01';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeOrders() {
  const orders: { [K in keyof OrderUseCases]: ReturnType<typeof vi.fn> } = {
    list: vi.fn(async () => [ORDER]),
    get: vi.fn(async () => ORDER),
    create: vi.fn(async () => ORDER),
    update: vi.fn(async () => ORDER),
    delete: vi.fn(async () => undefined),
  };
  return { orders, useCases: orders as unknown as OrderUseCases };
}

const fill = (vm: ReturnType<typeof useOrderFormViewModel>, data: OrderData) => {
  for (const [field, value] of Object.entries(data)) vm.set(field as keyof OrderData, value);
};

describe('lista de pedidos', () => {
  it('muestra coincidencias en singular o plural solo con filtros activos', async () => {
    const orders = { list: async () => [ORDER, { ...ORDER, id: 72 }] } as OrderUseCases;
    const vm = useOrderListViewModel(orders);
    await vm.load();
    expect(vm.matchesLabel.value).toBeNull();
    vm.search.value = ' ';
    expect(vm.matchesLabel.value).toBeNull();
    vm.selectedState.value = ORDER.estado;
    expect(vm.matchesLabel.value).toBe('2 coincidencias');
    vm.search.value = '#7';
    expect(vm.matchesLabel.value).toBe('1 coincidencia');
    vm.search.value = 'sin resultados';
    expect(vm.matchesLabel.value).toBe('0 coincidencias');
    vm.clearFilters();
    expect(vm.matchesLabel.value).toBeNull();
  });
  it('aplica filtros combinados sin modificar los indicadores de los pedidos cargados', async () => {
    const { orders, useCases } = fakeOrders();
    const other = { ...ORDER, id: 72, cliente: 'Otro cliente', valor: '30.10', estado: 'En ruta (histórico)' };
    orders.list.mockResolvedValueOnce([ORDER, other]);
    const vm = useOrderListViewModel(useCases);
    await vm.load();

    vm.search.value = 'OTRO';
    expect(vm.visibleItems.value).toEqual([other]);
    vm.selectedState.value = 'Pendiente';
    expect(vm.visibleItems.value).toEqual([]);
    expect(vm.loaded.value.summary).toMatchObject({ count: 2, valueCents: 15_003_060n });
    expect(vm.loaded.value.groups.map(({ key }) => key)).toEqual(['Pendiente', 'En ruta (histórico)']);
    vm.clearFilters();
    expect(vm.visibleItems.value).toEqual([ORDER, other]);
    expect(orders.list).toHaveBeenCalledTimes(1);
  });

  it('borra criterios y resultados al salir de la vista', async () => {
    const { useCases } = fakeOrders();
    const vm = useOrderListViewModel(useCases);
    await vm.load();
    vm.search.value = '#7';
    vm.selectedState.value = 'Pendiente';
    vm.reset();
    expect(vm.search.value).toBe('');
    expect(vm.selectedState.value).toBeNull();
    expect(vm.loaded.value.summary.count).toBe(0);
    expect(vm.visibleItems.value).toEqual([]);
  });

  it('pasa de cargando a lista', async () => {
    const { useCases } = fakeOrders();
    const vm = useOrderListViewModel(useCases);
    expect(vm.status.value).toBe('loading');
    const loading = vm.load();
    expect(vm.busy.value).toBe('list');
    await loading;
    expect(vm.status.value).toBe('ready');
    expect(vm.items.value).toEqual([ORDER]);
    expect(vm.busy.value).toBeNull();
  });

  it('lista vacía: estado listo sin elementos', async () => {
    const { orders, useCases } = fakeOrders();
    orders.list.mockResolvedValueOnce([]);
    const vm = useOrderListViewModel(useCases);
    await vm.load();
    expect(vm.status.value).toBe('ready');
    expect(vm.items.value).toEqual([]);
  });

  it('error en la primera consulta: loadError con mensaje específico; reintentar lo resuelve', async () => {
    const { orders, useCases } = fakeOrders();
    orders.list.mockRejectedValueOnce(new OrderError('NETWORK'));
    const vm = useOrderListViewModel(useCases);
    await vm.load();
    expect(vm.status.value).toBe('loadError');
    expect(vm.errorMessage.value).toMatch(/conexión/);
    await vm.load();
    expect(vm.status.value).toBe('ready');
    expect(vm.errorMessage.value).toBeNull();
  });

  it('un fallo al actualizar conserva la lista visible con el aviso', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderListViewModel(useCases);
    await vm.load();
    orders.list.mockRejectedValueOnce(new OrderError('TIMEOUT'));
    await vm.load();
    expect(vm.status.value).toBe('ready');
    expect(vm.items.value).toEqual([ORDER]);
    expect(vm.errorMessage.value).toMatch(/tardó/);
  });

  it('no repite la consulta mientras hay una en curso', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderListViewModel(useCases);
    const first = vm.load();
    await vm.load();
    await first;
    expect(orders.list).toHaveBeenCalledTimes(1);
  });

  it('al salir descarta la respuesta pendiente y los datos', async () => {
    const { orders, useCases } = fakeOrders();
    const pending = deferred<Order[]>();
    orders.list.mockReturnValueOnce(pending.promise);
    const vm = useOrderListViewModel(useCases);
    const load = vm.load();
    vm.reset();
    pending.resolve([ORDER]);
    await load;
    expect(vm.items.value).toEqual([]);
    expect(vm.status.value).toBe('loading');
    expect(vm.busy.value).toBeNull();
  });
});

describe('detalle y eliminación', () => {
  it('carga el pedido', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    expect(orders.get).toHaveBeenCalledWith(7);
    expect(vm.status.value).toBe('ready');
    expect(vm.order.value).toEqual(ORDER);
  });

  it('404 (inexistente o ajeno): notFound sin datos', async () => {
    const { orders, useCases } = fakeOrders();
    orders.get.mockRejectedValueOnce(new OrderError('NOT_FOUND'));
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(99);
    expect(vm.status.value).toBe('notFound');
    expect(vm.order.value).toBeNull();
  });

  it('id de ruta no válido: notFound sin llamar a la API', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(parseOrderId('abc'));
    expect(vm.status.value).toBe('notFound');
    expect(orders.get).not.toHaveBeenCalled();
    expect(parseOrderId('12')).toBe(12);
    for (const raw of ['0', '-1', '1.5', '01', '99999999999999999', ['1'], undefined]) expect(parseOrderId(raw)).toBeNull();
  });

  it('otro error de carga: loadError con mensaje', async () => {
    const { orders, useCases } = fakeOrders();
    orders.get.mockRejectedValueOnce(new OrderError('UNAVAILABLE'));
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    expect(vm.status.value).toBe('loadError');
    expect(vm.errorMessage.value).toMatch(/no está disponible/);
  });

  it('elimina solo tras confirmar', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    expect(await vm.confirmDelete()).toBe(false);
    expect(orders.delete).not.toHaveBeenCalled();
    vm.requestDelete();
    expect(vm.confirmingDelete.value).toBe(true);
    vm.cancelDelete();
    expect(await vm.confirmDelete()).toBe(false);
    vm.requestDelete();
    const deletion = vm.confirmDelete();
    expect(vm.busy.value).toBe('delete');
    expect(await deletion).toBe(true);
    expect(orders.delete).toHaveBeenCalledWith(7);
    expect(vm.order.value).toBeNull();
    expect(vm.canDelete.value).toBe(false);
  });

  it('eliminación incierta: aviso y bloqueo hasta volver a consultar', async () => {
    const { orders, useCases } = fakeOrders();
    orders.delete.mockRejectedValueOnce(new OrderError('TIMEOUT'));
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    vm.requestDelete();
    expect(await vm.confirmDelete()).toBe(false);
    expect(vm.uncertain.value).toBe(true);
    expect(vm.errorMessage.value).toBe(UNCERTAIN_DELETE_MESSAGE);
    expect(vm.canDelete.value).toBe(false);
    vm.requestDelete();
    expect(vm.confirmingDelete.value).toBe(false);
    await vm.load();
    expect(vm.uncertain.value).toBe(false);
    expect(vm.canDelete.value).toBe(true);
  });

  it('eliminar un pedido que ya no existe: notFound', async () => {
    const { orders, useCases } = fakeOrders();
    orders.delete.mockRejectedValueOnce(new OrderError('NOT_FOUND'));
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    vm.requestDelete();
    expect(await vm.confirmDelete()).toBe(false);
    expect(vm.status.value).toBe('notFound');
    expect(vm.uncertain.value).toBe(false);
  });

  it('un error definitivo al eliminar permite reintentar', async () => {
    const { orders, useCases } = fakeOrders();
    orders.delete.mockRejectedValueOnce(new OrderError('FORBIDDEN'));
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    vm.requestDelete();
    await vm.confirmDelete();
    expect(vm.errorMessage.value).toMatch(/no permitió/);
    expect(vm.canDelete.value).toBe(true);
  });

  it('cambiar de pedido no muestra el anterior', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderDetailViewModel(useCases);
    await vm.load(7);
    const pending = deferred<Order>();
    orders.get.mockReturnValueOnce(pending.promise);
    const next = vm.load(8);
    expect(vm.order.value).toBeNull();
    expect(vm.status.value).toBe('loading');
    pending.resolve({ ...ORDER, id: 8 });
    await next;
    expect(vm.order.value?.id).toBe(8);
  });
});

describe('formulario de pedido', () => {
  it('distingue cambios reales de la carga, el formato monetario y la edición revertida', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    vm.touch('cliente');
    expect(vm.hasUnsavedChanges.value).toBe(false);
    vm.set('cliente', 'Otro cliente');
    expect(vm.hasUnsavedChanges.value).toBe(true);
    vm.set('cliente', '');
    vm.set('propina', '0,00');
    expect(vm.hasUnsavedChanges.value).toBe(false);
    vm.set('valor', '.');
    expect(vm.hasUnsavedChanges.value).toBe(true);

    const pending = deferred<Order>();
    orders.get.mockReturnValueOnce(pending.promise);
    const loading = vm.startEdit(ORDER.id);
    expect(vm.hasUnsavedChanges.value).toBe(false);
    pending.resolve(ORDER);
    await loading;
    expect(vm.hasUnsavedChanges.value).toBe(false);
    vm.set('ciudad', 'Otro destino');
    expect(vm.hasUnsavedChanges.value).toBe(true);
    expect(await vm.save()).toEqual(ORDER);
    expect(vm.hasUnsavedChanges.value).toBe(false);
  });

  it('conserva el borrador si falla el guardado y lo limpia al recargar', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    await vm.startEdit(ORDER.id);
    vm.set('valor', '150001');
    orders.update.mockRejectedValueOnce(new OrderError('TIMEOUT'));
    expect(await vm.save()).toBeNull();
    expect(vm.hasUnsavedChanges.value).toBe(true);
    expect(vm.canSave.value).toBe(false);
    await vm.startEdit(ORDER.id);
    expect(vm.hasUnsavedChanges.value).toBe(false);
  });

  it('nuevo: fecha de hoy, propina 0 y catálogo de estados', () => {
    const { useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    expect({ ...vm.data }).toEqual(emptyOrderData(TODAY));
    expect(vm.data.fecha).toBe(TODAY);
    expect(vm.data.propina).toBe('0');
    expect(vm.creating.value).toBe(true);
    expect(vm.stateOptions.value).toEqual(['Pendiente', 'En preparación', 'Enviado', 'Entregado', 'Cancelado']);
  });

  it('los errores se muestran al salir del campo o al intentar guardar', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    expect(vm.visibleErrors.value).toEqual({});
    vm.touch('cliente');
    expect(vm.visibleErrors.value).toEqual({ cliente: 'Escribe cliente.' });
    expect(await vm.save()).toBeNull();
    expect(orders.create).not.toHaveBeenCalled();
    expect(vm.visibleErrors.value.estado).toBe('Elige un estado de la lista.');
    expect(vm.visibleErrors.value.fechaEnvio).toBe('Selecciona una fecha.');
  });

  it('valida fechas e importes como la API', () => {
    const { useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    fill(vm, { ...DATA, fechaEnvio: '2026-04-30', valor: '0', propina: '-1' });
    expect(vm.issues.value).toMatchObject({
      fechaEnvio: 'SHIPPING_BEFORE_ORDER', valor: 'VALUE_NOT_POSITIVE', propina: 'TIP_NEGATIVE',
    });
  });

  it('acepta coma decimal en valor y propina', () => {
    const { useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.set('valor', '1500,75');
    vm.set('propina', '2,5');
    vm.set('cliente', 'Uno, Dos');
    expect(vm.data.valor).toBe('1500.75');
    expect(vm.data.propina).toBe('2.5');
    expect(vm.data.cliente).toBe('Uno, Dos');
  });

  it('crea el pedido y devuelve el guardado', async () => {
    const { orders, useCases } = fakeOrders();
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    fill(vm, DATA);
    const saving = vm.save();
    expect(vm.busy.value).toBe('save');
    expect(vm.canSave.value).toBe(false);
    await expect(saving).resolves.toEqual(ORDER);
    expect(orders.create).toHaveBeenCalledWith(DATA);
  });

  it('400 del servidor al crear: mensaje específico y se puede corregir', async () => {
    const { orders, useCases } = fakeOrders();
    orders.create.mockRejectedValueOnce(new OrderError('INVALID_DATA'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    fill(vm, DATA);
    expect(await vm.save()).toBeNull();
    expect(vm.errorMessage.value).toMatch(/Revisa los campos/);
    expect(vm.canSave.value).toBe(true);
  });

  it('creación incierta: aviso y bloqueo de guardar (evita duplicados)', async () => {
    const { orders, useCases } = fakeOrders();
    orders.create.mockRejectedValueOnce(new OrderError('NETWORK'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    fill(vm, DATA);
    expect(await vm.save()).toBeNull();
    expect(vm.uncertain.value).toBe(true);
    expect(vm.errorMessage.value).toBe(UNCERTAIN_CREATE_MESSAGE);
    expect(vm.canSave.value).toBe(false);
    expect(await vm.save()).toBeNull();
    expect(orders.create).toHaveBeenCalledTimes(1);
  });

  it('editar: carga el pedido y conserva un estado fuera del catálogo', async () => {
    const { orders, useCases } = fakeOrders();
    orders.get.mockResolvedValueOnce({ ...ORDER, estado: 'En reparto' });
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    const loading = vm.startEdit(7);
    expect(vm.status.value).toBe('loading');
    await loading;
    expect(vm.status.value).toBe('ready');
    expect(vm.creating.value).toBe(false);
    expect(vm.data.estado).toBe('En reparto');
    expect(vm.stateOptions.value).toContain('En reparto');
    expect(vm.issues.value).toEqual({});
    await vm.save();
    expect(orders.update).toHaveBeenCalledWith(7, { ...DATA, estado: 'En reparto' }, 'En reparto');
  });

  it('editar un pedido inexistente o ajeno: notFound', async () => {
    const { orders, useCases } = fakeOrders();
    orders.get.mockRejectedValueOnce(new OrderError('NOT_FOUND'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    await vm.startEdit(99);
    expect(vm.status.value).toBe('notFound');
    expect(vm.canSave.value).toBe(false);
    await vm.startEdit(null);
    expect(vm.status.value).toBe('notFound');
  });

  it('error al cargar para editar: loadError', async () => {
    const { orders, useCases } = fakeOrders();
    orders.get.mockRejectedValueOnce(new OrderError('SESSION_REQUIRED'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    await vm.startEdit(7);
    expect(vm.status.value).toBe('loadError');
    expect(vm.errorMessage.value).toMatch(/sesión/);
  });

  it('actualizar un pedido borrado entretanto: notFound', async () => {
    const { orders, useCases } = fakeOrders();
    orders.update.mockRejectedValueOnce(new OrderError('NOT_FOUND'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    await vm.startEdit(7);
    expect(await vm.save()).toBeNull();
    expect(vm.status.value).toBe('notFound');
    expect(vm.errorMessage.value).toMatch(/no se guardaron/);
  });

  it('actualización incierta: bloqueo hasta recargar el pedido', async () => {
    const { orders, useCases } = fakeOrders();
    orders.update.mockRejectedValueOnce(new OrderError('SESSION_CHANGED'));
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    await vm.startEdit(7);
    vm.set('cliente', 'Otro');
    expect(await vm.save()).toBeNull();
    expect(vm.errorMessage.value).toBe(UNCERTAIN_UPDATE_MESSAGE);
    expect(vm.canSave.value).toBe(false);
    await vm.startEdit(7);
    expect(vm.uncertain.value).toBe(false);
    expect(vm.data.cliente).toBe(DATA.cliente);
    expect(vm.canSave.value).toBe(true);
  });

  it('al salir descarta la respuesta pendiente y los datos escritos', async () => {
    const { orders, useCases } = fakeOrders();
    const pending = deferred<Order>();
    orders.create.mockReturnValueOnce(pending.promise);
    const vm = useOrderFormViewModel(useCases, () => TODAY);
    vm.startCreate();
    fill(vm, DATA);
    const saving = vm.save();
    vm.reset();
    pending.resolve(ORDER);
    await expect(saving).resolves.toBeNull();
    expect({ ...vm.data }).toEqual(emptyOrderData(TODAY));
    expect(vm.busy.value).toBeNull();
  });
});

describe('avisos entre pantallas de pedidos', () => {
  it('se leen una sola vez', () => {
    setOrderNotice('Pedido creado.');
    expect(takeOrderNotice()).toBe('Pedido creado.');
    expect(takeOrderNotice()).toBeNull();
  });
});
