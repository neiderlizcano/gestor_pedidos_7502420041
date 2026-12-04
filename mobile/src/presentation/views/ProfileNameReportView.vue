<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonLabel, IonPage, IonSegment,
  IonSegmentButton, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave,
} from '@ionic/vue';
import { searchOutline } from 'ionicons/icons';
import { PROFILE_TERM_MAX, type ProfileMatchMode, type ProfileNameField, type ProfileNameFilter } from '../../domain/model/Report';
import { profileNameIssue } from '../../domain/model/report-rules';
import { REPORTS_PATH } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useReports } from '../context';
import ProfileReportResult from '../reports/ProfileReportResult.vue';
import { useProfileReportViewModel } from '../reports/profile-report-view-model';
import { FILTER_MESSAGES } from '../reports/report-messages';

const reports = useReports();
const { usable, signingOut } = useSessionAccess(useAuth());
const { status, applied, match, busy, errorMessage, search, reset } = useProfileReportViewModel<ProfileNameFilter>(
  (filter) => reports.profileByNameOrUsername(filter),
);

const campo = ref<ProfileNameField>('nombre');
const coincidencia = ref<ProfileMatchMode>('prefijo');
const termino = ref('');
const filterError = ref<string | null>(null);

const criterion = computed(() => {
  const filter = applied.value;
  if (!filter) return '';
  const field = filter.campo === 'nombre' ? 'el nombre' : 'el nombre de usuario';
  return filter.coincidencia === 'exacta' ? `${field} «${filter.termino}»` : `${field} que empieza por «${filter.termino}»`;
});

function consult(): void {
  const filter: ProfileNameFilter = { campo: campo.value, termino: termino.value, coincidencia: coincidencia.value };
  const issue = profileNameIssue(filter);
  filterError.value = issue ? FILTER_MESSAGES[issue] : null;
  if (!issue) void search(filter);
}

onIonViewDidLeave(() => {
  reset();
  termino.value = '';
  filterError.value = null;
});
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="REPORTS_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Nombre o usuario</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding report-page">
      <main v-if="!usable" class="gp-page verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-page gp-layout--compact">
        <form class="gp-panel filters" novalidate aria-label="Filtros del reporte" @submit.prevent="consult">
          <p class="lead">Este reporte solo compara con tu propio perfil.</p>
          <div class="field">
            <span id="field-label" class="field-label">Buscar en</span>
            <IonSegment v-model="campo" aria-labelledby="field-label" :disabled="busy !== null">
              <IonSegmentButton value="nombre"><IonLabel>Nombre</IonLabel></IonSegmentButton>
              <IonSegmentButton value="username"><IonLabel>Usuario</IonLabel></IonSegmentButton>
            </IonSegment>
          </div>
          <div class="field">
            <span id="mode-label" class="field-label">Coincidencia</span>
            <IonSegment v-model="coincidencia" aria-labelledby="mode-label" :disabled="busy !== null">
              <IonSegmentButton value="prefijo"><IonLabel>Empieza por</IonLabel></IonSegmentButton>
              <IonSegmentButton value="exacta"><IonLabel>Exacta</IonLabel></IonSegmentButton>
            </IonSegment>
          </div>
          <IonInput
            v-model="termino"
            label="Texto"
            label-placement="stacked"
            fill="outline"
            autocapitalize="off"
            :maxlength="PROFILE_TERM_MAX"
            :counter="true"
            :class="{ 'ion-invalid': filterError, 'ion-touched': filterError }"
            :error-text="filterError ?? undefined"
            helper-text="Distingue mayúsculas y acentos."
            :disabled="busy !== null"
          />
          <IonButton type="submit" expand="block" class="consult" :disabled="busy !== null">
            <IonSpinner v-if="busy" slot="start" name="crescent" aria-hidden="true" />
            <IonIcon v-else slot="start" :icon="searchOutline" aria-hidden="true" />
            {{ busy ? 'Consultando…' : 'Consultar' }}
          </IonButton>
        </form>

        <ProfileReportResult
          v-if="status !== 'idle'"
          :status="status"
          :match="match"
          :criterion="criterion"
          :error-message="errorMessage"
          :busy="busy !== null"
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
.lead {
  margin: 0;
  color: var(--gp-text-muted);
  font-size: var(--gp-text-s);
}
.field {
  display: grid;
  gap: var(--gp-space-2);
}
.field-label {
  color: var(--gp-text);
  font-size: var(--gp-text-s);
}
.consult {
  margin: 0;
  --background: var(--gp-accent);
  --background-activated: var(--gp-accent-pressed);
  --color: var(--gp-on-accent);
}
</style>
