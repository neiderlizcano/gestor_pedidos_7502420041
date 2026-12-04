<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonContent, IonDatetime, IonHeader, IonIcon, IonInput,
  IonModal, IonPage, IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave,
  onIonViewWillEnter, useIonRouter,
} from '@ionic/vue';
import { alertCircleOutline, calendarOutline, refreshOutline, saveOutline, searchOutline } from 'ionicons/icons';
import { isIsoDate } from '../../domain/model/order-rules';
import type { OrderField } from '../../domain/model/Order';
import { ORDERS_PATH, orderDetailPath, parseOrderId } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import { useOrderFormViewModel } from '../orders/order-form-view-model';
import { FIELD_LABELS, ORDER_CREATED_MESSAGE, ORDER_UPDATED_MESSAGE, formatDate } from '../orders/order-messages';
import { setOrderNotice } from '../orders/order-notices';

type DateField = 'fecha' | 'fechaEnvio' | 'fechaEntrega';
interface TextField {
  readonly field: Exclude<OrderField, DateField | 'estado'>;
  readonly autocomplete?: string;
  readonly decimal?: boolean;
}

const COMMERCIAL: readonly TextField[] = [
  { field: 'cliente', autocomplete: 'name' },
  { field: 'proveedor', autocomplete: 'organization' },
  { field: 'valor', decimal: true },
  { field: 'propina', decimal: true },
];
const ADDRESS: readonly TextField[] = [
  { field: 'pais', autocomplete: 'country-name' },
  { field: 'departamento', autocomplete: 'address-level1' },
  { field: 'ciudad', autocomplete: 'address-level2' },
  { field: 'nomenclaturaVivienda', autocomplete: 'street-address' },
];
const DATES: readonly DateField[] = ['fecha', 'fechaEnvio', 'fechaEntrega'];

const route = useRoute();
const router = useRouter();
const ionRouter = useIonRouter();
const { usable, signingOut } = useSessionAccess(useAuth());
const {
  editingId, status, data, creating, visibleErrors, stateOptions, busy, errorMessage, uncertain, canSave,
  startCreate, startEdit, touch, set, save, reset,
} = useOrderFormViewModel(useOrders());

// La misma vista atiende /pedidos/nuevo (sin id) y /pedidos/:id/editar
const editRoute = (): boolean => route.params.id !== undefined;
function start(): void {
  if (editRoute()) void startEdit(parseOrderId(route.params.id));
  else startCreate();
}

let active = false;
let started = false;
onIonViewWillEnter(() => {
  active = true;
  if (usable.value) {
    started = true;
    start();
  }
});
onIonViewDidLeave(() => {
  active = false;
  started = false;
  picking.value = null;
  reset();
});
watch(usable, (now) => {
  if (now && active && !started) {
    started = true;
    start();
  }
});

const title = computed(() => (creating.value ? 'Nuevo pedido' : `Editar pedido #${editingId.value ?? ''}`));
const busyLabel = computed(() =>
  busy.value === 'load' ? 'Cargando el pedido…' : busy.value === 'save' ? 'Guardando el pedido…' : '',
);
const disabled = computed(() => busy.value !== null);

// Selector de fecha en un modal; envío no puede ser anterior al pedido, ni entrega anterior al envío
const picking = ref<DateField | null>(null);
const pickerMin = computed(() => {
  const min = picking.value === 'fechaEnvio' ? data.fecha : picking.value === 'fechaEntrega' ? data.fechaEnvio : '';
  return isIsoDate(min) ? min : undefined;
});
const pickerValue = computed(() => {
  const value = picking.value ? data[picking.value] : '';
  return isIsoDate(value) ? value : undefined;
});

function openPicker(field: DateField): void {
  if (!disabled.value) picking.value = field;
}
function closePicker(): void {
  if (picking.value) touch(picking.value);
  picking.value = null;
}
function pickDate(value: string | string[] | null | undefined): void {
  if (!picking.value || typeof value !== 'string') return;
  // IonDatetime puede incluir la hora: el contrato solo usa yyyy-MM-dd
  set(picking.value, value.slice(0, 10));
  closePicker();
}

async function submit(): Promise<void> {
  const wasCreating = creating.value;
  const saved = await save();
  if (!saved) return;
  if (wasCreating) {
    setOrderNotice(ORDER_CREATED_MESSAGE);
    await router.replace(orderDetailPath(saved.id));
    return;
  }
  setOrderNotice(ORDER_UPDATED_MESSAGE);
  if (ionRouter.canGoBack()) ionRouter.back();
  else await router.replace(orderDetailPath(saved.id));
}

const inputClass = (field: OrderField) => ({
  'ion-invalid': Boolean(visibleErrors.value[field]),
  'ion-touched': Boolean(visibleErrors.value[field]),
});
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton
            :default-href="editingId !== null ? orderDetailPath(editingId) : ORDERS_PATH"
            text="Volver"
            aria-label="Volver"
          />
        </IonButtons>
        <IonTitle size="small">{{ title }}</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout" :aria-busy="busy !== null">
        <p class="visually-hidden" role="status" aria-live="polite">{{ busyLabel }}</p>

        <div v-if="errorMessage" :class="['app-banner', uncertain ? 'app-banner--warning' : 'app-banner--error']" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <div v-if="status === 'loading'" class="verifying">
          <IonSpinner name="crescent" aria-hidden="true" />
          <p>Cargando el pedido…</p>
        </div>

        <div v-else-if="status === 'notFound'" class="empty">
          <IonIcon :icon="searchOutline" aria-hidden="true" />
          <h2>Pedido no encontrado</h2>
          <p>Este pedido no existe o no pertenece a tu cuenta.</p>
          <IonButton :router-link="ORDERS_PATH" router-direction="root">Ver mis pedidos</IonButton>
        </div>

        <IonCard v-else-if="status === 'loadError'" class="form-card">
          <IonCardContent>
            <p>No se pudo cargar el pedido para editarlo.</p>
            <IonButton expand="block" :disabled="busy !== null" @click="start">
              <IonSpinner v-if="busy === 'load'" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </IonCardContent>
        </IonCard>

        <form v-else novalidate @submit.prevent="submit">
          <!-- Escritura de resultado incierto: se revisa el estado real antes de volver a guardar -->
          <div v-if="uncertain" class="uncertain-actions">
            <IonButton v-if="creating" fill="outline" :router-link="ORDERS_PATH" router-direction="root">
              Ver mis pedidos
            </IonButton>
            <IonButton v-else fill="outline" :disabled="busy !== null" @click="start">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Recargar pedido
            </IonButton>
          </div>

          <fieldset class="gp-grid form-fields">
            <legend>Fechas</legend>
            <div v-for="field in DATES" :key="field" class="date-field">
              <span :id="`label-${field}`" class="date-label">{{ FIELD_LABELS[field] }}</span>
              <IonButton
                expand="block"
                fill="outline"
                :class="['date-button', { invalid: visibleErrors[field] }]"
                :aria-labelledby="`label-${field}`"
                :aria-describedby="visibleErrors[field] ? `error-${field}` : undefined"
                :disabled="disabled"
                @click="openPicker(field)"
              >
                <IonIcon slot="start" :icon="calendarOutline" aria-hidden="true" />
                {{ isIsoDate(data[field]) ? formatDate(data[field]) : 'Seleccionar fecha' }}
              </IonButton>
              <p v-if="visibleErrors[field]" :id="`error-${field}`" class="field-error">{{ visibleErrors[field] }}</p>
            </div>
          </fieldset>

          <fieldset class="gp-grid form-fields">
            <legend>Datos comerciales</legend>
            <IonInput
              v-for="item in COMMERCIAL"
              :key="item.field"
              :value="data[item.field]"
              :label="FIELD_LABELS[item.field]"
              label-placement="stacked"
              fill="outline"
              :inputmode="item.decimal ? 'decimal' : 'text'"
              :autocomplete="(item.autocomplete as never) ?? 'off'"
              :class="inputClass(item.field)"
              :error-text="visibleErrors[item.field] ?? undefined"
              :helper-text="item.decimal ? 'Hasta 2 decimales, sin separadores de miles.' : undefined"
              :disabled="disabled"
              required
              @ion-input="set(item.field, String($event.detail.value ?? ''))"
              @ion-blur="touch(item.field)"
            />
            <IonSelect
              v-model="data.estado"
              label="Estado"
              label-placement="stacked"
              fill="outline"
              interface="action-sheet"
              placeholder="Seleccione un estado"
              cancel-text="Cancelar"
              :class="inputClass('estado')"
              :disabled="disabled"
              @ion-dismiss="touch('estado')"
            >
              <IonSelectOption v-for="option in stateOptions" :key="option" :value="option">{{ option }}</IonSelectOption>
            </IonSelect>
            <p v-if="visibleErrors.estado" class="field-error" role="alert">{{ visibleErrors.estado }}</p>
          </fieldset>

          <fieldset class="gp-grid form-fields">
            <legend>Dirección de entrega</legend>
            <IonInput
              v-for="item in ADDRESS"
              :key="item.field"
              v-model="data[item.field]"
              :label="FIELD_LABELS[item.field]"
              label-placement="stacked"
              fill="outline"
              :autocomplete="(item.autocomplete as never) ?? 'off'"
              :class="inputClass(item.field)"
              :error-text="visibleErrors[item.field] ?? undefined"
              :disabled="disabled"
              required
              @ion-blur="touch(item.field)"
            />
          </fieldset>

          <IonButton type="submit" expand="block" :disabled="!canSave">
            <IonSpinner v-if="busy === 'save'" slot="start" name="crescent" aria-hidden="true" />
            <IonIcon v-else slot="start" :icon="saveOutline" aria-hidden="true" />
            {{ busy === 'save' ? 'Guardando…' : creating ? 'Crear pedido' : 'Guardar cambios' }}
          </IonButton>
        </form>
      </main>

      <IonModal :is-open="picking !== null" class="date-modal" @did-dismiss="closePicker">
        <IonDatetime
          v-if="picking"
          presentation="date"
          locale="es-CO"
          :first-day-of-week="1"
          :value="pickerValue"
          :min="pickerMin"
          show-default-buttons
          done-text="Aceptar"
          cancel-text="Cancelar"
          @ion-change="pickDate($event.detail.value)"
          @ion-cancel="closePicker"
        >
          <span slot="title">{{ FIELD_LABELS[picking] }}</span>
        </IonDatetime>
      </IonModal>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding-top: 64px;
  color: var(--app-text-muted);
}
.empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding-top: 48px;
  text-align: center;
  color: var(--app-text);
}
.empty ion-icon {
  font-size: 56px;
  color: var(--app-text-muted);
}
.empty h2 {
  margin: 0;
  font-size: 1.25rem;
}
.empty p {
  margin: 0 0 8px;
  color: var(--app-text-muted);
}
.form-card {
  margin: 0 0 16px;
  border-radius: 12px;
}
form {
  display: grid;
  gap: 16px;
  padding-bottom: 24px;
}
.form-fields {
  --gp-cell-min: 14rem;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 12px;
  padding: 0;
  color: var(--app-text-muted);
  font-size: 0.875rem;
  font-weight: 600;
}
.form-fields > .field-error { grid-column: 1 / -1; }
.date-field {
  display: grid;
  gap: 4px;
}
.date-label {
  color: var(--app-text);
  font-size: 0.875rem;
}
.date-button {
  --color: var(--app-text);
  text-transform: none;
  margin: 0;
}
.date-button.invalid {
  --border-color: var(--app-danger-text);
}
.field-error {
  margin: 0;
  color: var(--app-danger-text);
  font-size: 0.8125rem;
}
.uncertain-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.date-modal {
  --width: min(100%, 22rem);
  --height: fit-content;
  --border-radius: 12px;
}
.date-modal ion-datetime { max-inline-size: 100%; }
</style>
