<script setup lang="ts">
import { computed } from 'vue';

/**
 * Distribución en barras horizontales, sin librerías de gráficos. Cada barra es un botón:
 * tocarla filtra los resultados por ese grupo y tocarla de nuevo quita el filtro. La cifra
 * siempre se muestra en texto, así que la barra no es la única fuente de información.
 */
export interface BarItem {
  readonly key: string;
  readonly label: string;
  readonly amount: number;
  readonly display: string;
}

const props = defineProps<{ items: readonly BarItem[]; selected: string | null; caption: string }>();
const emit = defineEmits<{ select: [key: string | null] }>();

const max = computed(() => Math.max(...props.items.map((item) => item.amount), 0));
const width = (amount: number): string => (max.value > 0 ? `${Math.max((amount / max.value) * 100, 2)}%` : '0%');
</script>

<template>
  <figure class="bars">
    <figcaption class="visually-hidden">{{ caption }}</figcaption>
    <ul>
      <li v-for="item in items" :key="item.key">
        <button
          type="button"
          :class="['bar', 'gp-focusable', { active: selected === item.key, dimmed: selected !== null && selected !== item.key }]"
          :aria-pressed="selected === item.key"
          @click="emit('select', selected === item.key ? null : item.key)"
        >
          <span class="row">
            <span class="name">{{ item.label }}</span>
            <span class="figure gp-num">{{ item.display }}</span>
          </span>
          <span class="track" aria-hidden="true"><span class="fill" :style="{ width: width(item.amount) }" /></span>
        </button>
      </li>
    </ul>
  </figure>
</template>

<style scoped>
.bars {
  margin: 0;
}
ul {
  display: grid;
  gap: var(--gp-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.bar {
  display: grid;
  gap: 6px;
  width: 100%;
  min-height: 48px;
  padding: var(--gp-space-2) var(--gp-space-3);
  border: 0;
  border-radius: var(--gp-radius-s);
  background: transparent;
  color: var(--gp-text);
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--gp-motion), opacity var(--gp-motion);
}
.bar:active,
.bar.active {
  background: var(--gp-accent-soft);
}
.bar.dimmed {
  opacity: 0.55;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: var(--gp-space-3);
}
.name {
  overflow-wrap: anywhere;
}
.figure {
  flex: none;
  font-weight: 600;
  color: var(--gp-ink);
}
.track {
  display: block;
  height: 8px;
  border-radius: 4px;
  background: var(--gp-track);
  overflow: hidden;
}
.fill {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--gp-brand);
  transition: width var(--gp-motion);
}
.active .fill {
  background: var(--gp-accent);
}
</style>
