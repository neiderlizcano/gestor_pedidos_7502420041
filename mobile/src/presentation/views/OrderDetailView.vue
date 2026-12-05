<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonRefresher,
  IonRefresherContent, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter, useIonRouter,
  type RefresherCustomEvent,
} from '@ionic/vue';
import {
  alertCircleOutline, checkmarkCircleOutline, createOutline, cubeOutline, locationOutline, peopleOutline,
  refreshOutline, searchOutline, trashOutline, walletOutline,
} from 'ionicons/icons';
import { ORDERS_PATH, orderEditPath, parseOrderId } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import EmptyState from '../design/EmptyState.vue';
import OrderRouteStrip from '../design/OrderRouteStrip.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import OrderStateBadge from '../orders/OrderStateBadge.vue';
import { describeOrderMilestones } from '../orders/order-dashboard';
import { confirmOrderAction } from '../orders/order-dialog';
import { useOrderDetailViewModel } from '../orders/order-detail-view-model';
import { ORDER_DELETED_MESSAGE, formatMoney } from '../orders/order-messages';
import { setOrderNotice, takeOrderNotice } from '../orders/order-notices';

const route = useRoute();
const router = useRouter();
const ionRouter = useIonRouter();
const { usable, signingOut } = useSessionAccess(useAuth());
const {
  id, status, order, busy, errorMessage, uncertain, canDelete,
  load, requestDelete, cancelDelete, confirmDelete, reset,
} = useOrderDetailViewModel(useOrders());
const notice = ref<string | null>(null);
let deleteDialog: AbortController | undefined;

const routeId = (): number | null => parseOrderId(route.params.id);
const title = computed(() => (id.value !== null ? `Pedido #${id.value}` : 'Pedido'));

let active = false;
onIonViewWillEnter(() => {
  active = true;
  notice.value = takeOrderNotice();
  if (usable.value) void load(routeId());
});
onIonViewDidLeave(() => {
  active = false;
  notice.value = null;
  closeDeleteDialog();
  reset();
});
onScopeDispose(closeDeleteDialog);
watch(usable, (now) => {
  if (!now) closeDeleteDialog();
  if (now && active && status.value === 'loading' && busy.value === null) void load(routeId());
});

async function refresh(event: RefresherCustomEvent): Promise<void> {
  await load();
  await event.target.complete();
}

async function deleteOrder(): Promise<void> {
  if (!(await confirmDelete())) return;
  setOrderNotice(ORDER_DELETED_MESSAGE);
  if (ionRouter.canGoBack()) ionRouter.back();
  else await router.replace(ORDERS_PATH);
}

function closeDeleteDialog(): void {
  deleteDialog?.abort();
  deleteDialog = undefined;
  cancelDelete();
}

async function askDelete(): Promise<void> {
  if (deleteDialog || !usable.value || !canDelete.value) return;
  requestDelete();
  const abort = new AbortController();
  deleteDialog = abort;
  try {
    const confirmed = await confirmOrderAction({
      header: '¿Eliminar este pedido?',
      message: `Se eliminará el pedido #${id.value ?? ''}. Esta acción no se puede deshacer.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Eliminar pedido', role: 'destructive' },
      ],
    }, 'destructive', abort.signal).catch(() => false);
    if (confirmed && !abort.signal.aborted && usable.value) await deleteOrder();
  } finally {
    if (deleteDialog === abort) closeDeleteDialog();
  }
}
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="ORDERS_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">{{ title }}</IonTitle>
        <IonButtons slot="end">
          <IonButton :disabled="!usable || busy !== null || id === null" aria-label="Actualizar pedido" @click="load()">
            <IonIcon slot="icon-only" :icon="refreshOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonRefresher slot="fixed" :disabled="!usable || busy !== null || id === null" @ion-refresh="refresh">
        <IonRefresherContent />
      </IonRefresher>

      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout gp-layout--wide">
        <p v-if="busy === 'load' && status === 'ready'" class="visually-hidden" role="status">Actualizando pedido…</p>
        <div v-if="notice" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ notice }}</p>
        </div>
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

        <EmptyState v-else-if="status === 'loadError'" class="gp-panel" :icon="alertCircleOutline" title="No se pudo cargar el pedido">
          <template #actions>
            <IonButton :disabled="busy !== null" @click="load()">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </template>
        </EmptyState>

        <template v-else-if="order">
          <header class="detail-heading">
            <span class="detail-icon"><IonIcon :icon="cubeOutline" aria-hidden="true" /></span>
            <div>
              <h1>Pedido #{{ order.id }}</h1>
              <p>{{ order.cliente }} · {{ order.ciudad }}</p>
            </div>
            <OrderStateBadge :estado="order.estado" />
          </header>

          <section class="gp-panel tracking" aria-labelledby="tracking-title">
            <h2 id="tracking-title">Fechas y seguimiento</h2>
            <OrderRouteStrip
              :fecha="order.fecha"
              :fecha-envio="order.fechaEnvio"
              :fecha-entrega="order.fechaEntrega"
              :milestones="describeOrderMilestones(order.estado)"
            />
            <p class="gp-muted">El estado confirma los hitos. Las fechas registradas sirven de referencia.</p>
          </section>

          <div class="gp-grid detail-sections">
            <section class="gp-panel" aria-labelledby="people-title">
              <h2 id="people-title"><IonIcon :icon="peopleOutline" aria-hidden="true" /> Cliente y proveedor</h2>
              <dl>
                <div><dt>Cliente</dt><dd>{{ order.cliente }}</dd></div>
                <div><dt>Proveedor</dt><dd>{{ order.proveedor }}</dd></div>
              </dl>
            </section>
            <section class="gp-panel" aria-labelledby="address-title">
              <h2 id="address-title"><IonIcon :icon="locationOutline" aria-hidden="true" /> Ubicación de entrega</h2>
              <dl>
                <div><dt>Dirección</dt><dd>{{ order.nomenclaturaVivienda }}</dd></div>
                <div><dt>Ciudad</dt><dd>{{ order.ciudad }}</dd></div>
                <div><dt>Departamento</dt><dd>{{ order.departamento }}</dd></div>
                <div><dt>País</dt><dd>{{ order.pais }}</dd></div>
              </dl>
            </section>
            <section class="gp-panel" aria-labelledby="amount-title">
              <h2 id="amount-title"><IonIcon :icon="walletOutline" aria-hidden="true" /> Información económica</h2>
              <dl>
                <div><dt>Valor del pedido</dt><dd class="gp-num">{{ formatMoney(order.valor) }}</dd></div>
                <div><dt>Propina</dt><dd class="gp-num">{{ formatMoney(order.propina) }}</dd></div>
              </dl>
            </section>
          </div>

          <section class="gp-panel actions" aria-labelledby="actions-title">
            <h2 id="actions-title">Acciones del pedido</h2>
            <div>
              <IonButton color="secondary" :router-link="orderEditPath(order.id)" :disabled="!canDelete">
                <IonIcon slot="start" :icon="createOutline" aria-hidden="true" />
                Editar pedido
              </IonButton>
              <IonButton fill="outline" color="danger" :disabled="!canDelete" @click="askDelete">
                <IonSpinner v-if="busy === 'delete'" slot="start" name="crescent" aria-hidden="true" />
                <IonIcon v-else slot="start" :icon="trashOutline" aria-hidden="true" />
                {{ busy === 'delete' ? 'Eliminando…' : 'Eliminar pedido' }}
              </IonButton>
            </div>
          </section>
        </template>
      </main>

    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying { display: grid; justify-items: center; gap: var(--gp-space-3); padding-top: var(--gp-space-6); color: var(--gp-text-muted); }
.detail-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gp-space-3);
  margin-bottom: var(--gp-space-4);
  padding: clamp(1rem, 3vw, 1.75rem);
  border-radius: var(--gp-radius-m);
  background: var(--gp-toolbar);
  color: var(--gp-on-toolbar);
}
.detail-heading > div { min-inline-size: 0; flex: 1 1 12rem; }
.detail-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: var(--gp-radius-s);
  background: #ffffff20;
  font-size: var(--gp-text-l);
}
h1 { margin: 0; font-size: clamp(1.4rem, 3vw, 2rem); font-weight: 750; }
.detail-heading p { margin: var(--gp-space-1) 0 0; color: #e0edfa; }
h2 {
  display: flex;
  align-items: center;
  gap: var(--gp-space-2);
  margin: 0 0 var(--gp-space-3);
  color: var(--gp-ink);
  font-size: var(--gp-text-m);
  font-weight: 700;
}
h2 ion-icon { flex: none; color: var(--gp-accent); }
.tracking { margin-bottom: var(--gp-space-4); }
.tracking p { margin: var(--gp-space-3) 0 0; font-size: var(--gp-text-s); }
.detail-sections { --gp-cell-min: 15rem; }
dl { display: grid; gap: var(--gp-space-3); margin: 0; }
dt { color: var(--gp-text-muted); font-size: var(--gp-text-xs); }
dd { margin: var(--gp-space-1) 0 0; font-weight: 650; color: var(--gp-ink); }
.actions { margin-top: var(--gp-space-4); }
.actions > div { display: flex; flex-wrap: wrap; gap: var(--gp-space-2); }
ion-button[color='danger'] { --color: var(--app-danger-text); --border-color: var(--app-danger-text); }
</style>
