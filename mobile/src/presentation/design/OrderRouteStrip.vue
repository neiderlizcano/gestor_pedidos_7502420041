<script setup lang="ts">
import { formatDate } from '../orders/order-messages';

// Recorrido del pedido: pedido → envío → entrega, como en una guía de transporte
defineProps<{ fecha: string; fechaEnvio: string; fechaEntrega: string }>();
</script>

<template>
  <ol class="route" aria-label="Fechas del pedido">
    <li><span class="dot" aria-hidden="true" /><span class="stop">Pedido</span><span class="date gp-num">{{ formatDate(fecha) }}</span></li>
    <li><span class="dot" aria-hidden="true" /><span class="stop">Envío</span><span class="date gp-num">{{ formatDate(fechaEnvio) }}</span></li>
    <li><span class="dot end" aria-hidden="true" /><span class="stop">Entrega</span><span class="date gp-num">{{ formatDate(fechaEntrega) }}</span></li>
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
</style>
