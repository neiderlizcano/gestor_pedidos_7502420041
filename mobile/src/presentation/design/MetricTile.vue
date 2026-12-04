<script setup lang="ts">
// Indicador: cifra grande con su etiqueta; `accent` destaca el indicador principal
withDefaults(defineProps<{ label: string; value: string; caption?: string | null; accent?: boolean }>(), {
  caption: null,
  accent: false,
});
</script>

<template>
  <div :class="['metric', { accent }]">
    <span class="label">{{ label }}</span>
    <span class="value gp-num">{{ value }}</span>
    <span v-if="caption" class="caption">{{ caption }}</span>
  </div>
</template>

<style scoped>
.metric {
  display: grid;
  align-content: start;
  gap: 2px;
  padding: var(--gp-space-3) var(--gp-space-4);
  border-radius: var(--gp-radius-s);
  background: var(--gp-surface);
  border: 1px solid var(--gp-line);
  min-width: 0;
}
.metric.accent {
  background: var(--gp-ink);
  border-color: var(--gp-ink);
}
.label {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
.value {
  color: var(--gp-ink);
  font-size: var(--gp-text-l);
  font-weight: 700;
  overflow-wrap: anywhere;
}
.caption {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
.accent .label,
.accent .caption {
  color: #c9d7e6;
}
.accent .value {
  color: #ffffff;
}
:global(.ion-palette-dark) .accent .value {
  color: var(--gp-canvas);
}
:global(.ion-palette-dark) .accent .label,
:global(.ion-palette-dark) .accent .caption {
  color: #2a3b4f;
}
</style>
