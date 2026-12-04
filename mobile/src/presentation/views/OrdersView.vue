<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonContent, IonFab, IonFabButton, IonHeader, IonIcon,
  IonPage, IonRefresher, IonRefresherContent, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter,
  type RefresherCustomEvent,
} from '@ionic/vue';
import { add, alertCircleOutline, checkmarkCircleOutline, receiptOutline, refreshOutline } from 'ionicons/icons';
import { HOME_PATH, NEW_ORDER_PATH, orderDetailPath } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import OrderStateBadge from '../orders/OrderStateBadge.vue';
import { formatDate, formatMoney } from '../orders/order-messages';
import { useOrderListViewModel } from '../orders/order-list-view-model';
import { takeOrderNotice } from '../orders/order-notices';

const { usable, signingOut } = useSessionAccess(useAuth());
const { status, items, busy, errorMessage, load, reset } = useOrderListViewModel(useOrders());
const notice = ref<string | null>(null);

let active = false;
onIonViewWillEnter(() => {
  active = true;
  notice.value = takeOrderNotice();
  if (usable.value) void load();
});
// Salir de la pantalla abandona lo pendiente y borra los datos de la memoria de la vista
onIonViewDidLeave(() => {
  active = false;
  notice.value = null;
  reset();
});
// La sesión pudo confirmarse después de entrar (arranque o renovación)
watch(usable, (now) => {
  if (now && active && status.value === 'loading' && busy.value === null) void load();
});

const summary = computed(() => {
  const count = items.value.length;
  return count === 1 ? '1 pedido' : `${count} pedidos`;
});

async function refresh(event: RefresherCustomEvent): Promise<void> {
  await load();
  await event.target.complete();
}
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="HOME_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Mis pedidos</IonTitle>
        <IonButtons slot="end">
          <IonButton :disabled="!usable || busy !== null" aria-label="Actualizar pedidos" @click="load">
            <IonIcon slot="icon-only" :icon="refreshOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonRefresher slot="fixed" :disabled="!usable || busy !== null" @ion-refresh="refresh">
        <IonRefresherContent />
      </IonRefresher>

      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout gp-layout--wide orders" :aria-busy="busy !== null">
        <p class="visually-hidden" role="status" aria-live="polite">{{ busy ? 'Cargando tus pedidos…' : '' }}</p>

        <div v-if="notice" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ notice }}</p>
        </div>
        <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <div v-if="status === 'loading'" class="verifying">
          <IonSpinner name="crescent" aria-hidden="true" />
          <p>Cargando tus pedidos…</p>
        </div>

        <IonCard v-else-if="status === 'loadError'" class="order-card">
          <IonCardContent>
            <p>No se pudieron cargar tus pedidos.</p>
            <IonButton expand="block" :disabled="busy !== null" @click="load">
              <IonSpinner v-if="busy" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </IonCardContent>
        </IonCard>

        <!-- Sin pedidos -->
        <div v-else-if="items.length === 0" class="empty">
          <IonIcon :icon="receiptOutline" aria-hidden="true" />
          <h2>Aún no tienes pedidos</h2>
          <p>Registra tu primer pedido para verlo aquí.</p>
          <IonButton :router-link="NEW_ORDER_PATH">
            <IonIcon slot="start" :icon="add" aria-hidden="true" />
            Nuevo pedido
          </IonButton>
        </div>

        <template v-else>
          <p class="count">{{ summary }}</p>
          <ul class="gp-grid list" aria-label="Pedidos">
            <li v-for="order in items" :key="order.id">
              <IonCard class="order-card" button :router-link="orderDetailPath(order.id)">
                <IonCardContent>
                  <div class="row">
                    <span class="id">Pedido #{{ order.id }}</span>
                    <OrderStateBadge :estado="order.estado" />
                  </div>
                  <h2 class="client">{{ order.cliente }}</h2>
                  <div class="row details">
                    <span class="amount">{{ formatMoney(order.valor) }}</span>
                    <span>Entrega: {{ formatDate(order.fechaEntrega) }}</span>
                  </div>
                  <p class="place">{{ order.ciudad }}, {{ order.departamento }}</p>
                </IonCardContent>
              </IonCard>
            </li>
          </ul>
        </template>
      </main>

      <IonFab v-if="usable && status === 'ready' && items.length > 0" slot="fixed" vertical="bottom" horizontal="end">
        <IonFabButton :router-link="NEW_ORDER_PATH" aria-label="Nuevo pedido">
          <IonIcon :icon="add" aria-hidden="true" />
        </IonFabButton>
      </IonFab>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.orders {
  padding-bottom: 80px;
}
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
.count {
  margin: 0 0 8px;
  color: var(--app-text-muted);
  font-size: 0.875rem;
}
.list {
  --gp-cell-min: 17rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.order-card {
  margin: 0;
  border-radius: 12px;
}
.list ion-card { height: 100%; }
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.id {
  color: var(--app-text-muted);
  font-size: 0.875rem;
}
.client {
  margin: 8px 0 4px;
  color: var(--app-text);
  font-size: 1.125rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.details {
  color: var(--app-text);
}
.amount {
  font-weight: 600;
}
.place {
  margin: 4px 0 0;
  color: var(--app-text-muted);
  overflow-wrap: anywhere;
}
</style>
