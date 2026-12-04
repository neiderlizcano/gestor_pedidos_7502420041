<script setup lang="ts">
import { IonButton, IonIcon } from '@ionic/vue';
import { alertCircleOutline, checkmarkCircle, personOutline, refreshOutline } from 'ionicons/icons';
import type { UserProfile } from '../../domain/model/UserProfile';
import EmptyState from '../design/EmptyState.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import type { ProfileReportStatus } from './profile-report-view-model';

// Resultado de un reporte de perfil: tu perfil coincide o no; nunca se consultan otras cuentas
defineProps<{
  status: ProfileReportStatus;
  match: UserProfile | null;
  criterion: string;
  errorMessage: string | null;
  busy: boolean;
}>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <section class="result" aria-labelledby="profile-result-title" :aria-busy="busy">
    <h2 id="profile-result-title" class="gp-section-title">Resultado</h2>

    <SkeletonRows v-if="status === 'loading'" :rows="1" label="Consultando tu perfil…" />

    <div v-else-if="status === 'error'" class="app-banner app-banner--error" role="alert">
      <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
      <div class="error-body">
        <p>{{ errorMessage }}</p>
        <IonButton size="small" fill="outline" :disabled="busy" @click="emit('retry')">
          <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
          Reintentar
        </IonButton>
      </div>
    </div>

    <div v-else-if="status === 'ready' && match" class="gp-panel match" role="status">
      <p class="verdict"><IonIcon :icon="checkmarkCircle" aria-hidden="true" />Tu perfil coincide con {{ criterion }}.</p>
      <dl>
        <div><dt>Nombre</dt><dd>{{ match.nombre }}</dd></div>
        <div><dt>Nombre de usuario</dt><dd>{{ match.username }}</dd></div>
        <div><dt>Correo</dt><dd>{{ match.email }}</dd></div>
      </dl>
    </div>

    <EmptyState v-else-if="status === 'ready'" :icon="personOutline" title="Sin coincidencia">
      <p>Tu perfil no coincide con {{ criterion }}, o tu cuenta aún no tiene perfil. La búsqueda distingue mayúsculas y acentos.</p>
    </EmptyState>
  </section>
</template>

<style scoped>
.match {
  display: grid;
  gap: var(--gp-space-3);
  border-color: var(--gp-accent);
}
.verdict {
  display: flex;
  align-items: center;
  gap: var(--gp-space-2);
  margin: 0;
  color: var(--gp-accent);
  font-weight: 650;
}
.verdict ion-icon {
  flex: none;
  font-size: 22px;
}
dl {
  display: grid;
  gap: var(--gp-space-3);
  margin: 0;
}
dt {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
}
dd {
  margin: 2px 0 0;
  color: var(--gp-ink);
  overflow-wrap: anywhere;
}
.error-body {
  display: grid;
  gap: var(--gp-space-2);
  justify-items: start;
}
</style>
