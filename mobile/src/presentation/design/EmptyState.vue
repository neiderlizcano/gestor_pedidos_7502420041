<script setup lang="ts">
import { IonIcon } from '@ionic/vue';

// Estado vacío: qué pasó y qué se puede hacer (las acciones van en el slot «actions»)
defineProps<{ icon: string; title: string }>();
</script>

<template>
  <div class="empty" role="status">
    <span class="mark" aria-hidden="true"><IonIcon :icon="icon" /></span>
    <h2>{{ title }}</h2>
    <div class="text"><slot /></div>
    <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
  </div>
</template>

<style scoped>
.empty {
  display: grid;
  justify-items: center;
  gap: var(--gp-space-2);
  padding: var(--gp-space-6) var(--gp-space-4);
  text-align: center;
}
.mark {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--gp-accent-soft);
  color: var(--gp-accent);
  font-size: 30px;
}
h2 {
  margin: var(--gp-space-2) 0 0;
  color: var(--gp-ink);
  font-size: var(--gp-text-l);
  font-weight: 650;
}
.text {
  max-width: 34ch;
  color: var(--gp-text-muted);
  line-height: 1.5;
}
.text :deep(p) {
  margin: 0;
}
.actions {
  margin-top: var(--gp-space-2);
}
</style>
