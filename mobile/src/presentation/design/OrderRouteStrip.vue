<script setup lang="ts">
import { computed } from 'vue';
import type { OrderMilestone } from '../orders/order-dashboard';
import { formatDate } from '../orders/order-messages';

const props = defineProps<{
  fecha: string;
  fechaEnvio: string;
  fechaEntrega: string;
  milestones?: readonly [OrderMilestone, OrderMilestone, OrderMilestone];
}>();

const stops = computed(() => [
  { label: 'Pedido', date: props.fecha, status: props.milestones?.[0] },
  { label: 'Envío', date: props.fechaEnvio, status: props.milestones?.[1] },
  { label: 'Entrega', date: props.fechaEntrega, status: props.milestones?.[2] },
]);
const labels: Record<OrderMilestone, string> = {
  confirmed: 'Confirmado', planned: 'Fecha prevista', unknown: 'Sin confirmar',
};
</script>

<template>
  <ol class="route" :aria-label="milestones ? 'Seguimiento del pedido' : 'Fechas del pedido'">
    <li v-for="stop in stops" :key="stop.label">
      <span :class="['dot', { end: stop.status === 'confirmed' || (!milestones && stop.label === 'Entrega') }]" aria-hidden="true" />
      <span class="stop">{{ stop.label }}</span>
      <span class="date gp-num">{{ formatDate(stop.date) }}</span>
      <span v-if="stop.status" class="milestone-label">{{ labels[stop.status] }}</span>
    </li>
  </ol>
</template>

<style scoped>
.route {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0;
  padding: 0;
  list-style: none;
}
/* Línea que une las tres paradas */
.route::before {
  content: '';
  position: absolute;
  top: 5px;
  left: 6px;
  right: calc(33.33% - 6px);
  height: 2px;
  background: var(--gp-line);
}
li {
  position: relative;
  display: grid;
  gap: 2px;
  min-width: 0;
}
.dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid var(--gp-brand);
  background: var(--gp-surface);
}
.dot.end {
  border-color: var(--gp-accent);
  background: var(--gp-accent);
}
.stop {
  margin-top: 4px;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
.date {
  color: var(--gp-text);
  font-size: var(--gp-text-s);
  overflow-wrap: anywhere;
}
.milestone-label { color: var(--gp-text-muted); font-size: var(--gp-text-xs); overflow-wrap: anywhere; }
</style>
