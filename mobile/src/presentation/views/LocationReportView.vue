<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonSelect, IonSelectOption,
  IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter,
} from '@ionic/vue';
import { alertCircleOutline, mapOutline, refreshOutline, searchOutline } from 'ionicons/icons';
import type { LocationFilter } from '../../domain/model/Report';
import { locationIssue } from '../../domain/model/report-rules';
import EmptyState from '../design/EmptyState.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import { NEW_ORDER_PATH, REPORTS_PATH } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders, useReports } from '../context';
import OrderReportResults from '../reports/OrderReportResults.vue';
import { useFilterOptionsViewModel } from '../reports/filter-options-view-model';
import { useOrderReportViewModel } from '../reports/order-report-view-model';
import { FILTER_MESSAGES } from '../reports/report-messages';

const ANY = '__cualquiera__';
const reports = useReports();
const { usable, signingOut } = useSessionAccess(useAuth());
const options = useFilterOptionsViewModel(useOrders());
const report = useOrderReportViewModel<LocationFilter>(
  (filter, page) => reports.ordersByLocation(filter, page),
  (filter) => (filter.ciudad === null ? { title: 'Por ciudad', key: (o) => o.ciudad } : { title: 'Por estado', key: (o) => o.estado }),
);
const { status, items, visibleItems, hasNext, busy, errorMessage, summary, groups, activeGrouping, selected, metric, complete } = report;

const pais = ref<string>(ANY);
const departamento = ref<string>(ANY);
const ciudad = ref<string>(ANY);
const filterError = ref<string | null>(null);
const value = (selection: string): string | null => (selection === ANY ? null : selection);

// Selectores encadenados: cada nivel ofrece solo los valores compatibles con el anterior
const departmentOptions = computed(() => options.departments(value(pais.value)));
const cityOptions = computed(() => options.cities(value(pais.value), value(departamento.value)));
watch(pais, () => {
  if (!departmentOptions.value.includes(departamento.value)) departamento.value = ANY;
});
watch([pais, departamento], () => {
  if (!cityOptions.value.includes(ciudad.value)) ciudad.value = ANY;
});

const draft = computed<LocationFilter>(() => ({
  pais: value(pais.value),
  departamento: value(departamento.value),
  ciudad: value(ciudad.value),
}));

function consult(): void {
  const issue = locationIssue(draft.value);
  filterError.value = issue ? FILTER_MESSAGES[issue] : null;
  if (!issue) void report.search(draft.value);
}

let active = false;
let started = false;
function start(): void {
  if (started) return;
  started = true;
  void options.load();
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
  pais.value = ANY;
  departamento.value = ANY;
  ciudad.value = ANY;
  filterError.value = null;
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
        <IonTitle size="small">Ubicación</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding report-page">
      <main v-if="!usable" class="gp-page verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-page gp-layout--wide">
        <SkeletonRows v-if="options.status.value === 'loading'" :rows="1" label="Cargando las ubicaciones de tus pedidos…" />

        <div v-else-if="options.status.value === 'error'" class="app-banner app-banner--error" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <div class="error-body">
            <p>{{ options.errorMessage.value }} Sin tus ubicaciones no se pueden ofrecer los filtros.</p>
            <IonButton size="small" fill="outline" :disabled="options.busy.value !== null" @click="options.load">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </div>
        </div>

        <EmptyState v-else-if="options.empty.value" :icon="mapOutline" title="Aún no tienes ubicaciones">
          <p>Este reporte filtra por el lugar de entrega de tus pedidos. Registra un pedido para usarlo.</p>
          <template #actions>
            <IonButton :router-link="NEW_ORDER_PATH">Nuevo pedido</IonButton>
          </template>
        </EmptyState>

        <template v-else>
          <form class="gp-panel filters" novalidate aria-label="Filtros del reporte" @submit.prevent="consult">
            <p class="lead">Elige al menos un nivel. Los valores salen de tus pedidos y se comparan exactamente.</p>
            <div class="gp-grid location-fields">
              <IonSelect v-model="pais" label="País" label-placement="stacked" fill="outline" interface="action-sheet" cancel-text="Cancelar" :disabled="busy !== null">
                <IonSelectOption :value="ANY">Cualquier país</IonSelectOption>
                <IonSelectOption v-for="option in options.countries.value" :key="option" :value="option">{{ option }}</IonSelectOption>
              </IonSelect>
              <IonSelect v-model="departamento" label="Departamento" label-placement="stacked" fill="outline" interface="action-sheet" cancel-text="Cancelar" :disabled="busy !== null">
                <IonSelectOption :value="ANY">Cualquier departamento</IonSelectOption>
                <IonSelectOption v-for="option in departmentOptions" :key="option" :value="option">{{ option }}</IonSelectOption>
              </IonSelect>
              <IonSelect v-model="ciudad" label="Ciudad" label-placement="stacked" fill="outline" interface="action-sheet" cancel-text="Cancelar" :disabled="busy !== null">
                <IonSelectOption :value="ANY">Cualquier ciudad</IonSelectOption>
                <IonSelectOption v-for="option in cityOptions" :key="option" :value="option">{{ option }}</IonSelectOption>
              </IonSelect>
            </div>
            <p v-if="filterError" class="filter-error" role="alert">{{ filterError }}</p>
            <IonButton type="submit" expand="block" class="consult" :disabled="busy !== null">
              <IonSpinner v-if="busy === 'search'" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="searchOutline" aria-hidden="true" />
              {{ busy === 'search' ? 'Consultando…' : 'Consultar' }}
            </IonButton>
          </form>

          <OrderReportResults
            v-if="status !== 'idle'"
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
            empty-hint="Ningún pedido coincide exactamente con esa combinación. Prueba con menos niveles."
            @select="report.select"
            @metric="metric = $event"
            @more="report.loadMore"
            @retry="consult"
          />
        </template>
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
.location-fields { --gp-cell-min: 13rem; }
.lead {
  margin: 0;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-s);
  line-height: 1.45;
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
.error-body {
  display: grid;
  gap: var(--gp-space-2);
  justify-items: start;
}
</style>
