<script setup lang="ts">
import { IonIcon, useIonRouter } from '@ionic/vue';
import { chevronForward, locationOutline } from 'ionicons/icons';
import type { Order } from '../../domain/model/Order';
import OrderRouteStrip from '../design/OrderRouteStrip.vue';
import { orderDetailPath } from '../auth/navigation';
import OrderStateBadge from '../orders/OrderStateBadge.vue';
import { formatMoney } from '../orders/order-messages';

// Fila de resultado de un reporte de pedidos; abre el detalle del pedido
defineProps<{ order: Order }>();
// Navegación de Ionic: conserva la pila y el botón Volver
const ionRouter = useIonRouter();
</script>

<template>
  <button type="button" class="card gp-focusable" :aria-label="`Ver pedido ${order.id} de ${order.cliente}`" @click="ionRouter.push(orderDetailPath(order.id))">
    <span class="head">
      <span class="who">
        <span class="id gp-num">Pedido #{{ order.id }}</span>
        <span class="client">{{ order.cliente }}</span>
      </span>
      <span class="amount gp-num">{{ formatMoney(order.valor) }}</span>
    </span>
    <span class="meta">
      <OrderStateBadge :estado="order.estado" />
      <span class="place"><IonIcon :icon="locationOutline" aria-hidden="true" />{{ order.ciudad }}, {{ order.departamento }}</span>
    </span>
    <OrderRouteStrip :fecha="order.fecha" :fecha-envio="order.fechaEnvio" :fecha-entrega="order.fechaEntrega" />
    <IonIcon class="go" :icon="chevronForward" aria-hidden="true" />
  </button>
</template>

<style scoped>
.card {
  position: relative;
  width: 100%;
  font: inherit;
  text-align: start;
  cursor: pointer;
  display: grid;
  gap: var(--gp-space-3);
  padding: var(--gp-space-4) calc(var(--gp-space-4) + 20px) var(--gp-space-4) var(--gp-space-4);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-m);
  background: var(--gp-surface);
  color: inherit;
  text-decoration: none;
  transition: border-color var(--gp-motion), transform var(--gp-motion);
}
.card:active {
  border-color: var(--gp-accent);
  transform: scale(0.99);
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--gp-space-3);
}
.who {
  display: grid;
  min-width: 0;
}
.id {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
.client {
  color: var(--gp-ink);
  font-size: var(--gp-text-m);
  font-weight: 650;
  overflow-wrap: anywhere;
}
.amount {
  flex: none;
  color: var(--gp-ink);
  font-weight: 700;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gp-space-2) var(--gp-space-3);
}
.place {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-s);
  overflow-wrap: anywhere;
}
.go {
  position: absolute;
  top: 50%;
  right: var(--gp-space-3);
  transform: translateY(-50%);
  color: var(--gp-text-muted);
}
</style>
