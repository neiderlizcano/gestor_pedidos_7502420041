<script setup lang="ts">
import { IonIcon } from '@ionic/vue';
import {
  barChart, barChartOutline, home, homeOutline, personCircle, personCircleOutline, receipt, receiptOutline,
} from 'ionicons/icons';
import { HOME_PATH, ORDERS_PATH, PROFILE_PATH, REPORTS_PATH } from './auth/navigation';
import type { BottomDestination } from './bottom-navigation';

defineProps<{ active: BottomDestination }>();

const destinations = [
  { path: HOME_PATH, label: 'Inicio', icon: homeOutline, activeIcon: home },
  { path: ORDERS_PATH, label: 'Pedidos', icon: receiptOutline, activeIcon: receipt },
  { path: REPORTS_PATH, label: 'Reportes', icon: barChartOutline, activeIcon: barChart },
  { path: PROFILE_PATH, label: 'Perfil', icon: personCircleOutline, activeIcon: personCircle },
] as const;
</script>

<template>
  <nav class="bottom-navigation" aria-label="Navegación principal">
    <div class="destinations">
      <RouterLink v-for="item in destinations" :key="item.path" :to="item.path" custom v-slot="{ href, navigate, isExactActive }">
        <a
          :href="href"
          :aria-current="isExactActive ? 'page' : active === item.path ? 'location' : undefined"
          @click="navigate"
        >
          <span class="icon-pill">
            <IonIcon :icon="active === item.path ? item.activeIcon : item.icon" aria-hidden="true" />
          </span>
          <span>{{ item.label }}</span>
        </a>
      </RouterLink>
    </div>
  </nav>
</template>

<style scoped>
.bottom-navigation {
  flex: none;
  background: var(--gp-surface);
  border-top: 1px solid var(--gp-line);
  padding: var(--gp-space-1) var(--gp-space-2) var(--gp-space-1);
  padding-inline-start: max(var(--gp-space-2), var(--ion-safe-area-left, 0px));
  padding-inline-end: max(var(--gp-space-2), var(--ion-safe-area-right, 0px));
  padding-bottom: calc(var(--gp-space-1) + var(--ion-safe-area-bottom, 0px));
}
.destinations {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  max-width: 560px;
  margin-inline: auto;
}
a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--gp-space-1);
  min-height: 54px;
  border-radius: var(--gp-radius-s);
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  text-decoration: none;
}
.icon-pill {
  display: grid;
  place-items: center;
  width: 52px;
  height: 28px;
  border-radius: 99px;
  transition: background var(--gp-motion), color var(--gp-motion);
}
ion-icon { font-size: 21px; }
[aria-current] { color: var(--gp-brand); font-weight: 700; }
[aria-current] .icon-pill { color: var(--gp-brand); background: var(--gp-brand-soft); }
a:active .icon-pill { color: var(--gp-accent); background: var(--gp-accent-soft); }
</style>
