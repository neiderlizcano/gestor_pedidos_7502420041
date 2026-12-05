<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonRefresher, IonRefresherContent,
  IonSearchbar, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter, type RefresherCustomEvent,
} from '@ionic/vue';
import { addOutline, alertCircleOutline, checkmarkCircleOutline, receiptOutline, refreshOutline, searchOutline } from 'ionicons/icons';
import { HOME_PATH, NEW_ORDER_PATH } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useOrders } from '../context';
import BarBreakdown from '../design/BarBreakdown.vue';
import EmptyState from '../design/EmptyState.vue';
import MetricTile from '../design/MetricTile.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import OrderListCard from '../orders/OrderListCard.vue';
import { useOrderListViewModel } from '../orders/order-list-view-model';
import { takeOrderNotice } from '../orders/order-notices';
import { countLabel, formatCents } from '../reports/report-messages';

const { usable, signingOut } = useSessionAccess(useAuth());
const {
  status, busy, errorMessage, search, selectedState, loaded, visibleItems, clearFilters, load, reset,
} = useOrderListViewModel(useOrders());
const notice = ref<string | null>(null);

const stateFilters = computed(() => {
  const available = loaded.value.groups.map((group) => group.key);
  return selectedState.value !== null && !available.includes(selectedState.value)
    ? [...available, selectedState.value] : available;
});
const bars = computed(() => loaded.value.groups.map(({ key, count }) => ({
  key, label: key, amount: count, display: countLabel(count),
})));

let active = false;
onIonViewWillEnter(() => {
  active = true;
  notice.value = takeOrderNotice();
  if (usable.value) void load();
});
onIonViewDidLeave(() => {
  active = false;
  notice.value = null;
  reset();
});
watch(usable, (now) => {
  if (now && active && status.value === 'loading' && busy.value === null) void load();
});

async function refresh(event: RefresherCustomEvent): Promise<void> {
  await load();
  await event.target.complete();
}
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="HOME_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Mis pedidos</IonTitle>
        <IonButtons slot="end">
          <IonButton :disabled="!usable || busy !== null" aria-label="Actualizar pedidos" @click="load">
            <IonIcon slot="icon-only" :icon="refreshOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonRefresher slot="fixed" :disabled="!usable || busy !== null" @ion-refresh="refresh">
        <IonRefresherContent />
      </IonRefresher>

      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout gp-layout--wide">
        <header class="orders-heading">
          <div>
            <h1>Seguimiento de pedidos</h1>
            <p class="gp-muted">Consulta el estado y las fechas de tus pedidos.</p>
          </div>
          <IonButton color="secondary" :router-link="NEW_ORDER_PATH">
            <IonIcon slot="start" :icon="addOutline" aria-hidden="true" />
            Nuevo pedido
          </IonButton>
        </header>

        <p v-if="busy && status === 'ready'" class="visually-hidden" role="status">Actualizando pedidos…</p>
        <div v-if="notice" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ notice }}</p>
        </div>
        <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <SkeletonRows v-if="status === 'loading'" label="Cargando tus pedidos…" />

        <EmptyState v-else-if="status === 'loadError'" class="gp-panel" :icon="alertCircleOutline" title="No se pudieron cargar tus pedidos">
          <template #actions>
            <IonButton :disabled="busy !== null" @click="load">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </template>
        </EmptyState>

        <template v-else>
          <section class="gp-grid metrics" aria-label="Resumen de pedidos cargados">
            <MetricTile label="Pedidos cargados" :value="loaded.summary.count.toLocaleString('es-CO')" accent />
            <MetricTile label="Valor cargado" :value="formatCents(loaded.summary.valueCents)" />
          </section>

          <EmptyState v-if="loaded.summary.count === 0" class="gp-panel" :icon="receiptOutline" title="Aún no tienes pedidos">
            <p>Registra tu primer pedido para verlo aquí.</p>
          </EmptyState>

          <template v-else>
            <section class="gp-panel filters" aria-label="Buscar y filtrar pedidos">
              <IonSearchbar
                :value="search"
                aria-label="Buscar pedidos"
                aria-describedby="order-search-hint"
                placeholder="Buscar"
                cancel-button-text="Cancelar"
                :debounce="0"
                @ion-input="search = $event.detail.value ?? ''"
              />
              <p id="order-search-hint" class="search-hint gp-muted">Busca por ID, cliente, proveedor o ciudad.</p>
              <div class="state-filters" role="group" aria-label="Filtrar por estado">
                <button type="button" :aria-pressed="selectedState === null" @click="selectedState = null">Todos</button>
                <button
                  v-for="state in stateFilters"
                  :key="state"
                  type="button"
                  :aria-pressed="selectedState === state"
                  @click="selectedState = selectedState === state ? null : state"
                >{{ state }}</button>
              </div>
              <details>
                <summary>Distribución de pedidos cargados por estado</summary>
                <BarBreakdown
                  :items="bars"
                  :selected="selectedState"
                  caption="Pedidos cargados por estado"
                  @select="selectedState = $event"
                />
              </details>
            </section>

            <p class="result-count gp-muted" role="status">
              Mostrando {{ countLabel(visibleItems.length) }} · {{ loaded.summary.count.toLocaleString('es-CO') }} en la lista cargada
            </p>
            <EmptyState v-if="visibleItems.length === 0" class="gp-panel" :icon="searchOutline" title="Sin coincidencias">
              <p>Prueba con otra búsqueda o quita el filtro de estado.</p>
              <template #actions>
                <IonButton fill="outline" @click="clearFilters">Limpiar búsqueda y filtros</IonButton>
              </template>
            </EmptyState>
            <ul v-else class="gp-grid order-list" aria-label="Resultados de pedidos">
              <li v-for="order in visibleItems" :key="order.id"><OrderListCard :order="order" /></li>
            </ul>
          </template>
        </template>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying { display: grid; justify-items: center; gap: var(--gp-space-3); padding-top: var(--gp-space-6); color: var(--gp-text-muted); }
.orders-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--gp-space-3);
  margin-bottom: var(--gp-space-5);
}
h1 { margin: 0; color: var(--gp-ink); font-size: clamp(1.45rem, 3vw, 2.25rem); line-height: 1.2; font-weight: 750; }
.orders-heading p { margin: var(--gp-space-1) 0 0; }
.orders-heading ion-button { margin: 0; }
.metrics {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr);
  --gp-grid-gap: var(--gp-space-2);
  margin-bottom: var(--gp-space-4);
}
.metrics :deep(.metric) { padding-inline: clamp(.65rem, 2.5vw, var(--gp-space-4)); }
.filters { display: grid; gap: var(--gp-space-3); }
.filters ion-searchbar {
  padding: 0;
  --background: var(--gp-canvas);
  --box-shadow: none;
  --border-radius: var(--gp-radius-s);
  --placeholder-opacity: 1;
  --placeholder-color: var(--gp-text-muted);
}
.search-hint { margin: calc(-1 * var(--gp-space-1)) 0 0; font-size: var(--gp-text-xs); }
.state-filters { display: flex; flex-wrap: wrap; gap: var(--gp-space-2); }
.state-filters button {
  min-height: 44px;
  padding: var(--gp-space-1) var(--gp-space-3);
  border: 1px solid var(--gp-line);
  border-radius: 999px;
  background: var(--gp-surface);
  color: var(--gp-text);
  font: 650 var(--gp-text-s) / 1.3 var(--ion-font-family);
  cursor: pointer;
  overflow-wrap: anywhere;
}
.state-filters button:hover { border-color: var(--gp-brand); }
.state-filters [aria-pressed='true'] { background: var(--gp-accent-soft); color: var(--gp-accent); border-color: var(--gp-accent); }
summary { display: list-item; width: fit-content; color: var(--gp-brand); cursor: pointer; font-size: var(--gp-text-s); line-height: 1.4; }
details[open] summary { margin-bottom: var(--gp-space-2); }
.result-count { margin: var(--gp-space-4) 0 var(--gp-space-2); font-size: var(--gp-text-s); }
.order-list { --gp-cell-min: 17rem; margin: 0; padding: 0; list-style: none; }
</style>
