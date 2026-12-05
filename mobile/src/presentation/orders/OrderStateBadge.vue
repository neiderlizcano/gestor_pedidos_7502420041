<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ estado: string }>();

// Mismos colores que la Unidad 3; un estado fuera del catálogo usa el tono neutro
const TONES: Record<string, string> = {
  Pendiente: 'pending',
  'En preparación': 'preparing',
  Enviado: 'shipped',
  Entregado: 'delivered',
  Cancelado: 'cancelled',
};
const tone = computed(() => Object.hasOwn(TONES, props.estado) ? TONES[props.estado] : 'other');
</script>

<template>
  <span :class="['state', `state--${tone}`]">{{ estado }}</span>
</template>

<style scoped>
.state {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.5;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
}
.state--pending {
  background: #fef3c7;
  color: #92400e;
}
.state--preparing {
  background: #dbeafe;
  color: #1e40af;
}
.state--shipped {
  background: #e0e7ff;
  color: #3730a3;
}
.state--delivered {
  background: #dcfce7;
  color: #166534;
}
.state--cancelled {
  background: #fee2e2;
  color: #991b1b;
}
.state--other {
  background: var(--gp-track);
  color: var(--gp-text);
}
</style>
