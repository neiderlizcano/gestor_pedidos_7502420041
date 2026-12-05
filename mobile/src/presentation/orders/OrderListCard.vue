<script setup lang="ts">
import { IonIcon } from '@ionic/vue';
import { arrowForwardOutline, calendarOutline, locationOutline } from 'ionicons/icons';
import type { Order } from '../../domain/model/Order';
import { orderDetailPath } from '../auth/navigation';
import OrderStateBadge from './OrderStateBadge.vue';
import { formatDate, formatMoney } from './order-messages';

defineProps<{ order: Order }>();
</script>

<template>
  <RouterLink class="gp-panel order-list-card" :to="orderDetailPath(order.id)" :aria-label="`Ver pedido #${order.id}, ${order.cliente}`">
    <div class="card-top">
      <span class="reference gp-num">Pedido #{{ order.id }}</span>
      <OrderStateBadge :estado="order.estado" />
    </div>
    <h3>{{ order.cliente }}</h3>
    <p class="card-line gp-muted">
      <IonIcon :icon="locationOutline" aria-hidden="true" />
      <span>{{ order.ciudad }}, {{ order.departamento }}</span>
    </p>
    <p class="card-line gp-muted">
      <IonIcon :icon="calendarOutline" aria-hidden="true" />
      <span>Fecha de entrega: {{ formatDate(order.fechaEntrega) }}</span>
    </p>
    <div class="card-bottom">
      <strong class="gp-num">{{ formatMoney(order.valor) }}</strong>
      <IonIcon :icon="arrowForwardOutline" aria-hidden="true" />
    </div>
  </RouterLink>
</template>

<style scoped>
.order-list-card {
  display: flex;
  flex-direction: column;
  gap: var(--gp-space-2);
  height: 100%;
  min-inline-size: 0;
  color: var(--gp-ink);
  text-decoration: none;
  transition: border-color var(--gp-motion);
}
.order-list-card:hover, .order-list-card:active { border-color: var(--gp-accent); }
.card-top, .card-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--gp-space-2);
}
.reference { color: var(--gp-brand); font-size: var(--gp-text-xs); font-weight: 700; }
h3 { margin: 0; font-size: var(--gp-text-m); line-height: 1.3; overflow-wrap: anywhere; }
.card-line { display: flex; align-items: flex-start; gap: var(--gp-space-2); margin: 0; font-size: var(--gp-text-s); }
ion-icon { flex: none; margin-block-start: .12em; color: var(--gp-brand); }
.card-bottom {
  margin-top: auto;
  padding-top: var(--gp-space-3);
  border-top: 1px solid var(--gp-line);
  font-size: var(--gp-text-m);
}
</style>
