<script setup lang="ts">
import { computed, onScopeDispose, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonPage, IonSelect,
  IonSelectOption, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter, useIonRouter,
} from '@ionic/vue';
import { alertCircleOutline, refreshOutline, saveOutline, searchOutline } from 'ionicons/icons';
import type { OrderField } from '../../domain/model/Order';
import { ORDERS_PATH, orderDetailPath, parseOrderId } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import DateField from '../design/DateField.vue';
import EmptyState from '../design/EmptyState.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import { confirmOrderAction } from '../orders/order-dialog';
import { useOrderFormViewModel } from '../orders/order-form-view-model';
import { FIELD_LABELS, ORDER_CREATED_MESSAGE, ORDER_UPDATED_MESSAGE } from '../orders/order-messages';
import { setOrderNotice } from '../orders/order-notices';

const DATES = ['fecha', 'fechaEnvio', 'fechaEntrega'] as const;
type DateKey = typeof DATES[number];
interface TextField {
  readonly field: Exclude<OrderField, DateKey | 'estado'>;
  readonly autocomplete?: string;
  readonly decimal?: boolean;
}

const TEXT_GROUPS: readonly { title: string; fields: readonly TextField[] }[] = [
  { title: 'Cliente y proveedor', fields: [
    { field: 'cliente', autocomplete: 'name' }, { field: 'proveedor', autocomplete: 'organization' },
  ] },
  { title: 'Ubicación de entrega', fields: [
    { field: 'pais', autocomplete: 'country-name' }, { field: 'departamento', autocomplete: 'address-level1' },
    { field: 'ciudad', autocomplete: 'address-level2' }, { field: 'nomenclaturaVivienda', autocomplete: 'street-address' },
  ] },
  { title: 'Valor y propina', fields: [{ field: 'valor', decimal: true }, { field: 'propina', decimal: true }] },
];

const route = useRoute();
const router = useRouter();
const ionRouter = useIonRouter();
const { usable, signingOut } = useSessionAccess(useAuth());
const {
  editingId, status, data, creating, visibleErrors, stateOptions, busy, errorMessage, uncertain, canSave, hasUnsavedChanges,
  startCreate, startEdit, touch, set, save, reset,
} = useOrderFormViewModel(useOrders());

const title = computed(() => creating.value ? 'Nuevo pedido' : `Editar pedido #${editingId.value}`);
const cancelPath = computed(() => (editingId.value === null ? ORDERS_PATH : orderDetailPath(editingId.value)));
const disabled = computed(() => busy.value !== null);
const minimums = computed(() => ({ fecha: null, fechaEnvio: data.fecha, fechaEntrega: data.fechaEnvio }));

let activePath: string | null = null;
let started = false;
function start(): void {
  if (route.params.id !== undefined) void startEdit(parseOrderId(route.params.id));
  else startCreate();
}

let pendingExit: { abort: AbortController; result: Promise<boolean> } | undefined;

function cancelExit(): void {
  pendingExit?.abort.abort();
}

function guardExit(to: RouteLocationNormalized): boolean | Promise<boolean> {
  // La sesión y las acciones de reconciliación tienen prioridad sobre el borrador local.
  if (!usable.value || to.meta.access === 'guest' || uncertain.value || disabled.value || !hasUnsavedChanges.value) {
    return true;
  }
  if (!pendingExit) {
    const abort = new AbortController();
    const result = confirmOrderAction({
      header: '¿Descartar los cambios?',
      message: 'Salir del formulario descartará los cambios sin guardar.',
      buttons: [
        { text: 'Seguir editando', role: 'cancel' },
        { text: 'Descartar cambios', role: 'discard' },
      ],
    }, 'discard', abort.signal).catch(() => false).finally(() => { pendingExit = undefined; });
    pendingExit = { abort, result };
  }
  return pendingExit.result;
}

const stopExitGuard = router.beforeEach((to, from) => (
  from.path === activePath && to.path !== from.path ? guardExit(to) : true
));
onScopeDispose(() => {
  stopExitGuard();
  cancelExit();
});

onIonViewWillEnter(() => {
  activePath = route.path;
  if (usable.value) {
    started = true;
    start();
  }
});
onIonViewDidLeave(() => {
  activePath = null;
  started = false;
  cancelExit();
  reset();
});
watch(usable, (now) => {
  if (!now) cancelExit();
  if (now && activePath && !started) {
    started = true;
    start();
  }
});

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
          <IonBackButton :default-href="cancelPath" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">{{ title }}</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout">
        <header class="form-heading">
          <h1>{{ creating ? 'Registrar un pedido' : 'Datos del pedido' }}</h1>
          <p class="gp-muted">Completa las fechas, la entrega y la información comercial.</p>
        </header>
        <div v-if="errorMessage" :class="['app-banner', uncertain ? 'app-banner--warning' : 'app-banner--error']" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <SkeletonRows v-if="status === 'loading'" :rows="3" label="Cargando el pedido…" />

        <EmptyState v-else-if="status === 'notFound'" class="gp-panel" :icon="searchOutline" title="Pedido no encontrado">
          <p>Este pedido no existe o no pertenece a tu cuenta.</p>
          <template #actions>
            <IonButton :router-link="ORDERS_PATH" router-direction="root">Ver mis pedidos</IonButton>
          </template>
        </EmptyState>

        <EmptyState v-else-if="status === 'loadError'" class="gp-panel" :icon="alertCircleOutline" title="No se pudo cargar el pedido para editarlo">
          <template #actions>
            <IonButton :disabled="disabled" @click="start">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </template>
        </EmptyState>

        <form v-else novalidate :aria-busy="disabled" @submit.prevent="submit">
          <div v-if="uncertain" class="form-actions">
            <IonButton v-if="creating" fill="outline" :router-link="ORDERS_PATH" router-direction="root">Ver mis pedidos</IonButton>
            <IonButton v-else fill="outline" :disabled="disabled" @click="start">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Recargar pedido
            </IonButton>
          </div>

          <fieldset class="gp-panel">
            <legend>Fechas del pedido</legend>
            <div class="gp-grid form-fields">
              <DateField
                v-for="field in DATES"
                :key="field"
                :label="FIELD_LABELS[field]"
                :model-value="data[field] || null"
                :min="minimums[field]"
                :error="visibleErrors[field]"
                :disabled="disabled"
                @update:model-value="set(field, $event ?? '')"
                @dismiss="touch(field)"
              />
            </div>
          </fieldset>

          <fieldset v-for="group in TEXT_GROUPS" :key="group.title" class="gp-panel">
            <legend>{{ group.title }}</legend>
            <div class="gp-grid form-fields">
              <IonInput
                v-for="item in group.fields"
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
            </div>
          </fieldset>

          <fieldset class="gp-panel">
            <legend>Estado</legend>
            <IonSelect
              :value="data.estado"
              label="Estado del pedido"
              label-placement="stacked"
              fill="outline"
              interface="action-sheet"
              placeholder="Selecciona un estado"
              cancel-text="Cancelar"
              :class="inputClass('estado')"
              :disabled="disabled"
              @ion-change="set('estado', String($event.detail.value ?? ''))"
              @ion-dismiss="touch('estado')"
            >
              <IonSelectOption v-for="option in stateOptions" :key="option" :value="option">{{ option }}</IonSelectOption>
            </IonSelect>
            <p v-if="visibleErrors.estado" class="field-error" role="alert">{{ visibleErrors.estado }}</p>
          </fieldset>

          <div class="form-actions">
            <IonButton color="secondary" type="submit" :disabled="!canSave">
              <IonSpinner v-if="busy === 'save'" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="saveOutline" aria-hidden="true" />
              {{ busy === 'save' ? 'Guardando…' : creating ? 'Crear pedido' : 'Guardar cambios' }}
            </IonButton>
            <IonButton fill="outline" :router-link="cancelPath" router-direction="back">Cancelar</IonButton>
          </div>
          <p v-if="hasUnsavedChanges && !uncertain" class="draft-status gp-muted" role="status">Cambios sin guardar</p>
        </form>
      </main>

    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying { display: grid; justify-items: center; gap: var(--gp-space-3); padding-top: var(--gp-space-6); color: var(--gp-text-muted); }
.form-heading { margin-bottom: var(--gp-space-4); }
.form-heading h1 { margin: 0; font-size: clamp(1.4rem, 3vw, 2rem); font-weight: 750; color: var(--gp-ink); }
.form-heading p { margin: var(--gp-space-1) 0 0; }
form { display: grid; gap: var(--gp-space-4); }
fieldset { margin: 0; min-inline-size: 0; }
legend { padding: 0 var(--gp-space-2); color: var(--gp-ink); font-size: var(--gp-text-m); font-weight: 700; }
.form-fields { --gp-cell-min: 14rem; }
ion-select::part(text) { white-space: normal; overflow-wrap: anywhere; }
.field-error { margin: var(--gp-space-2) 0 0; color: var(--app-danger-text); font-size: var(--gp-text-s); }
.form-actions { display: flex; flex-wrap: wrap; gap: var(--gp-space-2); }
.draft-status { margin: calc(-1 * var(--gp-space-1)) 0 0; font-size: var(--gp-text-s); }
ion-button { margin: 0; }
@media (max-width: 36rem) {
  .form-fields { grid-template-columns: minmax(0, 1fr); }
  .form-actions > ion-button { flex: 1 1 100%; }
}
</style>
