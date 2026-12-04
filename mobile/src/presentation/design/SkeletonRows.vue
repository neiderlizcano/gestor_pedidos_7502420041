<script setup lang="ts">
import { IonSkeletonText } from '@ionic/vue';

// Marcador de carga con la forma de los resultados; se anuncia una sola vez
withDefaults(defineProps<{ rows?: number; label?: string }>(), { rows: 4, label: 'Cargando…' });
</script>

<template>
  <div class="skeleton" aria-busy="true">
    <p class="visually-hidden" role="status">{{ label }}</p>
    <div v-for="row in rows" :key="row" class="row" aria-hidden="true">
      <IonSkeletonText animated class="line short" />
      <IonSkeletonText animated class="line" />
      <IonSkeletonText animated class="line track" />
    </div>
  </div>
</template>

<style scoped>
.skeleton {
  display: grid;
  gap: var(--gp-space-3);
}
.row {
  display: grid;
  gap: var(--gp-space-2);
  padding: var(--gp-space-4);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-m);
  background: var(--gp-surface);
}
.line {
  height: 14px;
  margin: 0;
  border-radius: 4px;
  --background-rgb: 31, 78, 121;
}
.short {
  width: 35%;
}
.track {
  width: 80%;
  height: 8px;
}
@media (prefers-reduced-motion: reduce) {
  .line {
    animation: none;
  }
}
</style>
