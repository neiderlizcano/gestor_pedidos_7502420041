<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  IonAlert, IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle,
  IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonPage, IonRefresher, IonRefresherContent, IonSpinner,
  IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter, useIonRouter, type RefresherCustomEvent,
} from '@ionic/vue';
import {
  alertCircleOutline, checkmarkCircleOutline, createOutline, refreshOutline, searchOutline, trashOutline,
} from 'ionicons/icons';
import { ORDERS_PATH, orderEditPath, parseOrderId } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import OrderStateBadge from '../orders/OrderStateBadge.vue';
import { useOrderDetailViewModel } from '../orders/order-detail-view-model';
import { ORDER_DELETED_MESSAGE, formatDate, formatMoney } from '../orders/order-messages';
import { setOrderNotice, takeOrderNotice } from '../orders/order-notices';

const route = useRoute();
const router = useRouter();
const ionRouter = useIonRouter();
const { usable, signingOut } = useSessionAccess(useAuth());
const {
  id, status, order, busy, errorMessage, uncertain, confirmingDelete, canDelete,
  load, requestDelete, cancelDelete, confirmDelete, reset,
} = useOrderDetailViewModel(useOrders());
const notice = ref<string | null>(null);

const routeId = (): number | null => parseOrderId(route.params.id);

let active = false;
onIonViewWillEnter(() => {
  active = true;
  notice.value = takeOrderNotice();
  if (usable.value) void load(routeId());
});
onIonViewDidLeave(() => {
  active = false;
  notice.value = null;
  reset();
});
watch(usable, (now) => {
  if (now && active && status.value === 'loading' && busy.value === null) void load(routeId());
});

const busyLabel = computed(() =>
  busy.value === 'load' ? 'Cargando el pedido…' : busy.value === 'delete' ? 'Eliminando el pedido…' : '',
);
const title = computed(() => (id.value !== null ? `Pedido #${id.value}` : 'Pedido'));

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

const deleteButtons = [
  { text: 'Cancelar', role: 'cancel' },
  { text: 'Eliminar pedido', role: 'destructive', handler: () => void deleteOrder() },
];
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
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout gp-layout--wide" :aria-busy="busy !== null">
        <p class="visually-hidden" role="status" aria-live="polite">{{ busyLabel }}</p>

        <div v-if="notice" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ notice }}</p>
        </div>
        <div v-if="errorMessage" :class="['app-banner', uncertain ? 'app-banner--warning' : 'app-banner--error']" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <div v-if="status === 'loading'" class="verifying">
          <IonSpinner name="crescent" aria-hidden="true" />
          <p>Cargando el pedido…</p>
        </div>

        <!-- La API responde igual si no existe o si es de otra cuenta -->
        <div v-else-if="status === 'notFound'" class="empty">
          <IonIcon :icon="searchOutline" aria-hidden="true" />
          <h2>Pedido no encontrado</h2>
          <p>Este pedido no existe o no pertenece a tu cuenta.</p>
          <IonButton :router-link="ORDERS_PATH" router-direction="root">Ver mis pedidos</IonButton>
        </div>

        <IonCard v-else-if="status === 'loadError'" class="order-card">
          <IonCardContent>
            <p>No se pudo cargar el pedido.</p>
            <IonButton expand="block" :disabled="busy !== null" @click="load()">
              <IonSpinner v-if="busy === 'load'" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </IonCardContent>
        </IonCard>

        <template v-else-if="order">
          <IonCard class="order-card">
            <IonCardHeader>
              <IonCardSubtitle>Cliente</IonCardSubtitle>
              <IonCardTitle class="client">{{ order.cliente }}</IonCardTitle>
              <div class="state-row">
                <OrderStateBadge :estado="order.estado" />
                <span class="amount">{{ formatMoney(order.valor) }}</span>
              </div>
            </IonCardHeader>
            <IonCardContent>
              <div class="gp-grid detail-sections">
                <section>
                  <h3 class="section">Fechas</h3>
                  <IonList lines="full" class="data">
                    <IonItem>
                      <IonLabel><p>Fecha del pedido</p><h2>{{ formatDate(order.fecha) }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Fecha de envío</p><h2>{{ formatDate(order.fechaEnvio) }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Fecha de entrega</p><h2>{{ formatDate(order.fechaEntrega) }}</h2></IonLabel>
                    </IonItem>
                  </IonList>
                </section>

                <section>
                  <h3 class="section">Comercial</h3>
                  <IonList lines="full" class="data">
                    <IonItem>
                      <IonLabel><p>Proveedor</p><h2>{{ order.proveedor }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Valor</p><h2>{{ formatMoney(order.valor) }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Propina</p><h2>{{ formatMoney(order.propina) }}</h2></IonLabel>
                    </IonItem>
                  </IonList>
                </section>

                <section>
                  <h3 class="section">Entrega</h3>
                  <IonList lines="full" class="data">
                    <IonItem>
                      <IonLabel><p>País</p><h2>{{ order.pais }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Departamento</p><h2>{{ order.departamento }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Ciudad</p><h2>{{ order.ciudad }}</h2></IonLabel>
                    </IonItem>
                    <IonItem>
                      <IonLabel><p>Nomenclatura de vivienda</p><h2>{{ order.nomenclaturaVivienda }}</h2></IonLabel>
                    </IonItem>
                  </IonList>
                </section>
              </div>

              <div class="gp-grid actions">
                <IonButton expand="block" :router-link="orderEditPath(order.id)" :disabled="!canDelete">
                  <IonIcon slot="start" :icon="createOutline" aria-hidden="true" />
                  Editar pedido
                </IonButton>
                <IonButton expand="block" fill="outline" color="danger" :disabled="!canDelete" @click="requestDelete">
                  <IonSpinner v-if="busy === 'delete'" slot="start" name="crescent" aria-hidden="true" />
                  <IonIcon v-else slot="start" :icon="trashOutline" aria-hidden="true" />
                  {{ busy === 'delete' ? 'Eliminando…' : 'Eliminar pedido' }}
                </IonButton>
              </div>
            </IonCardContent>
          </IonCard>
        </template>
      </main>

      <IonAlert
        :is-open="confirmingDelete"
        header="¿Eliminar este pedido?"
        :message="`Se eliminará el pedido #${id ?? ''}. Esta acción no se puede deshacer.`"
        :buttons="deleteButtons"
        @did-dismiss="cancelDelete"
      />
    </IonContent>
  </IonPage>
</template>

<style scoped>
.detail-sections { --gp-cell-min: 15rem; }
.detail-sections ion-label { white-space: normal; }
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
.order-card {
  margin: 0 0 16px;
  border-radius: 12px;
}
.client {
  color: var(--app-text);
  overflow-wrap: anywhere;
}
.state-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}
.amount {
  color: var(--app-text);
  font-size: 1.125rem;
  font-weight: 600;
}
.section {
  margin: 8px 0 0;
  color: var(--app-text-muted);
  font-size: 0.875rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.data {
  margin-bottom: 8px;
}
.data h2 {
  overflow-wrap: anywhere;
}
.actions {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}
/* El rojo de Ionic no alcanza 4.5:1 en texto: se usa el tono oscuro de la app */
ion-button[color='danger'] {
  --color: var(--app-danger-text);
  --border-color: var(--app-danger-text);
}
</style>
