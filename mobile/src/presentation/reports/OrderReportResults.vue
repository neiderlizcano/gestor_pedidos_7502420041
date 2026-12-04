<script setup lang="ts">
import { computed } from 'vue';
import { IonButton, IonIcon, IonLabel, IonSegment, IonSegmentButton, IonSpinner } from '@ionic/vue';
import { alertCircleOutline, filterOutline, refreshOutline, searchOutline } from 'ionicons/icons';
import type { Order } from '../../domain/model/Order';
import type { OrderGroup, OrderSummary } from '../../domain/model/report-rules';
import BarBreakdown, { type BarItem } from '../design/BarBreakdown.vue';
import EmptyState from '../design/EmptyState.vue';
import MetricTile from '../design/MetricTile.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import ReportOrderCard from './ReportOrderCard.vue';
import type { OrderReportStatus, ReportMetric } from './order-report-view-model';
import { countLabel, formatCents } from './report-messages';

/**
 * Resultados de un reporte de pedidos. Los indicadores dicen siempre su alcance: los pedidos
 * cargados o, si no quedan páginas, todos los que cumplen el filtro.
 */
const props = defineProps<{
  status: OrderReportStatus;
  items: readonly Order[];
  loaded: number;
  summary: OrderSummary;
  groups: readonly OrderGroup[];
  groupingTitle: string | null;
  selected: string | null;
  metric: ReportMetric;
  hasNext: boolean;
  complete: boolean;
  busy: 'search' | 'more' | null;
  errorMessage: string | null;
  emptyHint: string;
}>();

const emit = defineEmits<{ select: [key: string | null]; metric: [metric: ReportMetric]; more: []; retry: [] }>();

const scope = computed(() =>
  props.complete
    ? `Indicadores sobre ${props.loaded === 1 ? 'el único pedido' : `los ${countLabel(props.loaded)}`} que cumplen el filtro.`
    : `Indicadores sobre los ${countLabel(props.loaded)} cargados. Hay más resultados: carga más para incluirlos.`,
);

const bars = computed<BarItem[]>(() =>
  props.groups.map((group) => ({
    key: group.key,
    label: group.key,
    amount: props.metric === 'count' ? group.count : Number(group.valueCents),
    display: props.metric === 'count' ? countLabel(group.count) : formatCents(group.valueCents),
  })),
);

const shownLabel = computed(() =>
  props.selected === null ? null : `Mostrando ${countLabel(props.items.length)} de «${props.selected}».`,
);
</script>

<template>
  <section class="results" aria-labelledby="results-title" :aria-busy="busy !== null">
    <h2 id="results-title" class="gp-section-title">Resultados</h2>

    <SkeletonRows v-if="status === 'loading'" :rows="3" label="Consultando el reporte…" />

    <div v-else-if="status === 'error'" class="app-banner app-banner--error" role="alert">
      <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
      <div class="error-body">
        <p>{{ errorMessage }}</p>
        <IonButton size="small" fill="outline" :disabled="busy !== null" @click="emit('retry')">
          <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
          Reintentar
        </IonButton>
      </div>
    </div>

    <EmptyState v-else-if="status === 'ready' && loaded === 0" :icon="searchOutline" title="Sin pedidos para este filtro">
      <p>{{ emptyHint }}</p>
    </EmptyState>

    <template v-else-if="status === 'ready'">
      <p class="scope" role="status">{{ scope }}</p>

      <div class="metrics">
        <MetricTile accent label="Pedidos" :value="String(summary.count)" :caption="complete ? 'del filtro' : 'cargados'" />
        <MetricTile label="Valor total" :value="formatCents(summary.valueCents)" />
        <MetricTile label="Propinas" :value="formatCents(summary.tipCents)" />
        <MetricTile label="Valor promedio" :value="summary.averageCents === null ? '—' : formatCents(summary.averageCents)" caption="por pedido" />
      </div>

      <div v-if="groupingTitle && groups.length > 1" class="gp-panel breakdown">
        <div class="breakdown-head">
          <h3>{{ groupingTitle }}</h3>
          <IonSegment
            :value="metric"
            class="metric-switch"
            aria-label="Medir por"
            @ion-change="emit('metric', ($event.detail.value as ReportMetric) ?? 'count')"
          >
            <IonSegmentButton value="count"><IonLabel>Pedidos</IonLabel></IonSegmentButton>
            <IonSegmentButton value="value"><IonLabel>Valor</IonLabel></IonSegmentButton>
          </IonSegment>
        </div>
        <BarBreakdown :items="bars" :selected="selected" :caption="`${groupingTitle} de los pedidos cargados`" @select="emit('select', $event)" />
        <p class="hint">Toca una barra para ver solo esos pedidos.</p>
      </div>

      <div v-if="shownLabel" class="selection" role="status">
        <IonIcon :icon="filterOutline" aria-hidden="true" />
        <span>{{ shownLabel }}</span>
        <IonButton size="small" fill="clear" @click="emit('select', null)">Ver todos</IonButton>
      </div>

      <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
        <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
        <p>{{ errorMessage }}</p>
      </div>

      <ul class="list" aria-label="Pedidos del reporte">
        <li v-for="order in items" :key="order.id"><ReportOrderCard :order="order" /></li>
      </ul>

      <IonButton v-if="hasNext" expand="block" fill="outline" class="more" :disabled="busy !== null" @click="emit('more')">
        <IonSpinner v-if="busy === 'more'" slot="start" name="crescent" aria-hidden="true" />
        {{ busy === 'more' ? 'Cargando…' : 'Cargar más resultados' }}
      </IonButton>
      <p v-else class="end gp-muted">No hay más resultados para este filtro.</p>
    </template>
  </section>
</template>

<style scoped>
.scope {
  margin: 0 0 var(--gp-space-3);
  color: var(--gp-text-muted);
  font-size: var(--gp-text-s);
  line-height: 1.45;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.75rem), 1fr));
  gap: var(--gp-space-2);
  margin-bottom: var(--gp-space-4);
}
.breakdown {
  margin-bottom: var(--gp-space-4);
  padding: var(--gp-space-3);
}
.breakdown-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--gp-space-2);
  padding: 0 var(--gp-space-1) var(--gp-space-2);
}
.breakdown-head h3 {
  margin: 0;
  color: var(--gp-ink);
  font-size: var(--gp-text-m);
  font-weight: 650;
}
.metric-switch {
  width: auto;
  min-width: min(100%, 11.25rem);
  max-width: 100%;
}
.hint {
  margin: var(--gp-space-2) var(--gp-space-1) 0;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
.selection {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--gp-space-2);
  margin-bottom: var(--gp-space-3);
  padding: var(--gp-space-1) var(--gp-space-1) var(--gp-space-1) var(--gp-space-3);
  border-radius: var(--gp-radius-s);
  background: var(--gp-accent-soft);
  color: var(--gp-accent);
  font-size: var(--gp-text-s);
}
.selection span {
  flex: 1;
}
.list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  gap: var(--gp-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.more {
  margin-top: var(--gp-space-4);
}
.end {
  margin: var(--gp-space-4) 0 0;
  text-align: center;
  font-size: var(--gp-text-s);
}
.error-body {
  display: grid;
  gap: var(--gp-space-2);
  justify-items: start;
}
</style>
