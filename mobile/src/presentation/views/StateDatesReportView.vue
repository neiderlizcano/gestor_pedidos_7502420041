<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonChip, IonContent, IonHeader, IonIcon, IonLabel, IonPage, IonSegment,
  IonSegmentButton, IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave,
  onIonViewWillEnter,
} from '@ionic/vue';
import { searchOutline } from 'ionicons/icons';
import type { ReportDateBase, StateDatesFilter } from '../../domain/model/Report';
import { stateDatesIssue } from '../../domain/model/report-rules';
import DateField from '../design/DateField.vue';
import { REPORTS_PATH } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders, useReports } from '../context';
import OrderReportResults from '../reports/OrderReportResults.vue';
import { useFilterOptionsViewModel } from '../reports/filter-options-view-model';
import { useOrderReportViewModel } from '../reports/order-report-view-model';
import { DATE_BASE_LABELS, FILTER_MESSAGES, isoDaysAgo, isoMonthStart } from '../reports/report-messages';

const ALL = '__todos__';
const reports = useReports();
const { usable, signingOut } = useSessionAccess(useAuth());
const options = useFilterOptionsViewModel(useOrders());
const report = useOrderReportViewModel<StateDatesFilter>(
  (filter, page) => reports.ordersByStateAndDates(filter, page),
  (filter) => (filter.estado === null ? { title: 'Por estado', key: (o) => o.estado } : { title: 'Por ciudad', key: (o) => o.ciudad }),
);
const { status, items, visibleItems, hasNext, busy, errorMessage, summary, groups, activeGrouping, selected, metric, complete } = report;

// Borrador del filtro; se aplica al consultar
const estado = ref<string>(ALL);
const fechaBase = ref<ReportDateBase>('fecha');
const desde = ref<string | null>(null);
const hasta = ref<string | null>(null);
const filterError = ref<string | null>(null);

const draft = computed<StateDatesFilter>(() => ({
  estado: estado.value === ALL ? null : estado.value,
  desde: desde.value,
  hasta: hasta.value,
  fechaBase: fechaBase.value,
}));

// Rangos rápidos sobre la fecha elegida
const RANGES = [
  { id: '7', label: 'Últimos 7 días', from: () => isoDaysAgo(6), to: () => isoDaysAgo(0) },
  { id: '30', label: 'Últimos 30 días', from: () => isoDaysAgo(29), to: () => isoDaysAgo(0) },
  { id: 'month', label: 'Este mes', from: () => isoMonthStart(), to: () => isoDaysAgo(0) },
  { id: 'all', label: 'Sin límite', from: () => null, to: () => null },
] as const;
const activeRange = computed(() => RANGES.find((range) => range.from() === desde.value && range.to() === hasta.value)?.id ?? null);

function useRange(range: (typeof RANGES)[number]): void {
  desde.value = range.from();
  hasta.value = range.to();
}

function consult(): void {
  const issue = stateDatesIssue(draft.value);
  filterError.value = issue ? FILTER_MESSAGES[issue] : null;
  if (!issue) void report.search(draft.value);
}

let active = false;
let started = false;
function start(): void {
  if (started) return;
  started = true;
  void options.load();
  // Sin filtros, el reporte lista tus pedidos: se muestra al entrar
  consult();
}
onIonViewWillEnter(() => {
  active = true;
  if (usable.value) start();
});
onIonViewDidLeave(() => {
  active = false;
  started = false;
  report.reset();
  options.reset();
});
watch(usable, (now) => {
  if (now && active) start();
});
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="REPORTS_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle>Estado y fechas</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding report-page">
      <main v-if="!usable" class="gp-page verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-page">
        <form class="gp-panel filters" novalidate aria-label="Filtros del reporte" @submit.prevent="consult">
          <IonSelect
            v-model="estado"
            label="Estado"
            label-placement="stacked"
            fill="outline"
            interface="action-sheet"
            cancel-text="Cancelar"
            :disabled="busy !== null"
          >
            <IonSelectOption :value="ALL">Todos los estados</IonSelectOption>
            <IonSelectOption v-for="option in options.states.value" :key="option" :value="option">{{ option }}</IonSelectOption>
          </IonSelect>

          <div class="field">
            <span id="base-label" class="field-label">Fecha de referencia</span>
            <IonSegment v-model="fechaBase" aria-labelledby="base-label" :disabled="busy !== null">
              <IonSegmentButton v-for="(label, value) in DATE_BASE_LABELS" :key="value" :value="value">
                <IonLabel>{{ label }}</IonLabel>
              </IonSegmentButton>
            </IonSegment>
          </div>

          <div class="ranges" role="group" aria-label="Rangos rápidos">
            <IonChip
              v-for="range in RANGES"
              :key="range.id"
              :outline="activeRange !== range.id"
              :class="{ on: activeRange === range.id }"
              :disabled="busy !== null"
              @click="useRange(range)"
            >
              {{ range.label }}
            </IonChip>
          </div>

          <div class="dates">
            <DateField v-model="desde" label="Desde" :max="hasta" clearable placeholder="Sin límite" :disabled="busy !== null" />
            <DateField v-model="hasta" label="Hasta" :min="desde" clearable placeholder="Sin límite" :disabled="busy !== null" />
          </div>
          <p v-if="filterError" class="filter-error" role="alert">{{ filterError }}</p>

          <IonButton type="submit" expand="block" class="consult" :disabled="busy !== null">
            <IonSpinner v-if="busy === 'search'" slot="start" name="crescent" aria-hidden="true" />
            <IonIcon v-else slot="start" :icon="searchOutline" aria-hidden="true" />
            {{ busy === 'search' ? 'Consultando…' : 'Consultar' }}
          </IonButton>
        </form>

        <OrderReportResults
          :status="status"
          :items="visibleItems"
          :loaded="items.length"
          :summary="summary"
          :groups="groups"
          :grouping-title="activeGrouping?.title ?? null"
          :selected="selected"
          :metric="metric"
          :has-next="hasNext"
          :complete="complete"
          :busy="busy"
          :error-message="errorMessage"
          empty-hint="Prueba con otro estado, otra fecha de referencia o un rango más amplio."
          @select="report.select"
          @metric="metric = $event"
          @more="report.loadMore"
          @retry="consult"
        />
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.report-page {
  --background: var(--gp-canvas);
}
.verifying {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding-top: 64px;
  color: var(--gp-text-muted);
}
.filters {
  display: grid;
  gap: var(--gp-space-4);
}
.field {
  display: grid;
  gap: var(--gp-space-2);
}
.field-label {
  color: var(--gp-text);
  font-size: var(--gp-text-s);
}
.ranges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gp-space-1);
  margin: 0 -4px;
}
.ranges ion-chip {
  --color: var(--gp-brand);
  margin: 0 4px;
  min-height: 36px;
}
.ranges ion-chip.on {
  --background: var(--gp-accent);
  --color: var(--gp-on-accent);
}
.dates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--gp-space-3);
}
.filter-error {
  margin: 0;
  color: var(--gp-danger);
  font-size: var(--gp-text-s);
}
.consult {
  margin: 0;
  --background: var(--gp-accent);
  --background-activated: var(--gp-accent-pressed);
  --color: var(--gp-on-accent);
}
</style>
