import { computed, reactive, ref, shallowRef } from 'vue';
import type { OrderUseCases } from '../../application/ports/in/order-use-cases';
import { isUncertainOutcome } from '../../domain/exceptions/ApiError';
import { isOrderError } from '../../domain/exceptions/OrderError';
import { ORDER_FIELDS, ORDER_STATES, isCatalogState, type Order, type OrderData, type OrderField } from '../../domain/model/Order';
import { normalizeOrderData, validateOrderData } from '../../domain/model/order-rules';
import { useOperationFlow } from './order-flow';
import {
  UNCERTAIN_CREATE_MESSAGE, UNCERTAIN_UPDATE_MESSAGE, issueMessage, orderErrorMessage, todayIso,
} from './order-messages';

/**
 * Estado del formulario:
 * - loading: cargando el pedido a editar.
 * - ready: formulario disponible.
 * - notFound: el pedido a editar no existe o no es de la cuenta.
 * - loadError: no se pudo cargar el pedido a editar.
 */
export type OrderFormStatus = 'loading' | 'ready' | 'notFound' | 'loadError';

type FormOperation = 'load' | 'save';

// Borrador editable del formulario (los datos del dominio son de solo lectura)
export type OrderDraft = { -readonly [K in keyof OrderData]: string };

// Pedido nuevo: fecha de hoy y propina 0; el resto lo completa el usuario
export function emptyOrderData(today: string = todayIso()): OrderDraft {
  return {
    fecha: today, fechaEnvio: '', fechaEntrega: '', cliente: '', proveedor: '', valor: '', estado: '',
    pais: '', departamento: '', ciudad: '', nomenclaturaVivienda: '', propina: '0',
  };
}

const toData = (order: Order): OrderData => {
  const { id: _id, ...data } = order;
  return data;
};

const DECIMAL_FIELDS: ReadonlySet<OrderField> = new Set<OrderField>(['valor', 'propina']);

const isNotFound = (error: unknown): boolean => isOrderError(error) && error.code === 'NOT_FOUND';

/**
 * ViewModel del formulario de pedido, para crear (id null) o editar. Valida con las mismas reglas
 * que la API y muestra los errores de un campo al salir de él o al intentar guardar. Tras una
 * escritura de resultado incierto se bloquea guardar: al crear, hasta revisar la lista; al editar,
 * hasta recargar el pedido.
 */
export function useOrderFormViewModel(orders: OrderUseCases, today: () => string = todayIso) {
  const { busy, run, restart } = useOperationFlow<FormOperation>();
  const editingId = ref<number | null>(null);
  const status = ref<OrderFormStatus>('ready');
  const data = reactive<OrderDraft>(emptyOrderData(today()));
  const baseline = shallowRef<OrderData>({ ...data });
  // Estado recibido al editar: se admite aunque no esté en el catálogo
  const originalState = ref<string | null>(null);
  const touched = reactive<Partial<Record<OrderField, boolean>>>({});
  const submitted = ref(false);
  const errorMessage = ref<string | null>(null);
  const uncertain = ref(false);

  const creating = computed(() => editingId.value === null);
  const issues = computed(() => validateOrderData(data, originalState.value));
  const visibleErrors = computed(() => {
    const errors: Partial<Record<OrderField, string>> = {};
    for (const field of ORDER_FIELDS) {
      const issue = issues.value[field];
      if (issue && (touched[field] || submitted.value)) errors[field] = issueMessage(field, issue);
    }
    return errors;
  });
  // Opciones del selector: el catálogo y, al editar, el estado recibido si no está en él
  const stateOptions = computed<string[]>(() =>
    originalState.value && !isCatalogState(originalState.value) ? [...ORDER_STATES, originalState.value] : [...ORDER_STATES],
  );
  const canSave = computed(() => busy.value === null && status.value === 'ready' && !uncertain.value);
  const hasUnsavedChanges = computed(() => {
    if (status.value !== 'ready') return false;
    const current = normalizeOrderData(data);
    const original = normalizeOrderData(baseline.value);
    return ORDER_FIELDS.some((field) => (
      DECIMAL_FIELDS.has(field) && issues.value[field]
        ? data[field].trim() !== baseline.value[field].trim()
        : current[field] !== original[field]
    ));
  });

  function fill(source: OrderData): void {
    Object.assign(data, source);
    baseline.value = { ...source };
    for (const field of ORDER_FIELDS) touched[field] = false;
    submitted.value = false;
  }

  // Pedido nuevo
  function startCreate(): void {
    restart();
    editingId.value = null;
    originalState.value = null;
    status.value = 'ready';
    errorMessage.value = null;
    uncertain.value = false;
    fill(emptyOrderData(today()));
  }

  // Carga (o recarga) el pedido a editar; recargar descarta los cambios sin guardar
  async function startEdit(id: number | null): Promise<void> {
    if (busy.value !== null) return;
    if (id !== editingId.value || status.value !== 'ready') {
      editingId.value = id;
      status.value = 'loading';
    }
    errorMessage.value = null;
    if (id === null) {
      status.value = 'notFound';
      return;
    }
    const result = await run('load', () => orders.get(id));
    if (!result) return;
    if (!result.ok) {
      status.value = isNotFound(result.error) ? 'notFound' : 'loadError';
      if (!isNotFound(result.error)) errorMessage.value = orderErrorMessage(result.error, 'load');
      return;
    }
    uncertain.value = false;
    originalState.value = result.value.estado;
    fill(toData(result.value));
    status.value = 'ready';
  }

  function touch(field: OrderField): void {
    touched[field] = true;
  }

  // Los teclados decimales en español escriben coma: el contrato usa punto
  function set(field: OrderField, value: string): void {
    data[field] = DECIMAL_FIELDS.has(field) ? value.replace(',', '.') : value;
  }

  // Devuelve el pedido guardado, o null si no se guardó
  async function save(): Promise<Order | null> {
    if (!canSave.value) return null;
    submitted.value = true;
    if (Object.keys(issues.value).length > 0) return null;
    const id = editingId.value;
    const snapshot: OrderData = { ...data };
    const operation = id === null ? 'create' : 'update';
    errorMessage.value = null;
    const result = await run('save', () =>
      id === null ? orders.create(snapshot) : orders.update(id, snapshot, originalState.value),
    );
    if (!result) return null;
    if (!result.ok) {
      if (operation === 'update' && isNotFound(result.error)) status.value = 'notFound';
      if (isOrderError(result.error) && isUncertainOutcome(result.error.code)) {
        uncertain.value = true;
        errorMessage.value = operation === 'create' ? UNCERTAIN_CREATE_MESSAGE : UNCERTAIN_UPDATE_MESSAGE;
      } else {
        errorMessage.value = orderErrorMessage(result.error, operation);
      }
      return null;
    }
    baseline.value = snapshot;
    return result.value;
  }

  // Salir de la pantalla: las respuestas pendientes ya no cuentan y no quedan datos en memoria
  function reset(): void {
    restart();
    editingId.value = null;
    originalState.value = null;
    status.value = 'ready';
    errorMessage.value = null;
    uncertain.value = false;
    fill(emptyOrderData(today()));
  }

  return {
    editingId, status, data, creating, issues, visibleErrors, stateOptions, busy, errorMessage, uncertain, canSave, hasUnsavedChanges,
    startCreate, startEdit, touch, set, save, reset,
  };
}
