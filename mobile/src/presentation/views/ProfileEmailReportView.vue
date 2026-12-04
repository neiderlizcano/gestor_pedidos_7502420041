<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonPage, IonSpinner, IonTitle,
  IonToolbar, onIonViewDidLeave,
} from '@ionic/vue';
import { searchOutline } from 'ionicons/icons';
import { PROFILE_EMAIL_MAX, type ProfileEmailFilter } from '../../domain/model/Report';
import { profileEmailIssue } from '../../domain/model/report-rules';
import { REPORTS_PATH } from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useReports } from '../context';
import ProfileReportResult from '../reports/ProfileReportResult.vue';
import { useProfileReportViewModel } from '../reports/profile-report-view-model';
import { FILTER_MESSAGES } from '../reports/report-messages';

const reports = useReports();
const { usable, signingOut } = useSessionAccess(useAuth());
const { status, applied, match, busy, errorMessage, search, reset } = useProfileReportViewModel<ProfileEmailFilter>(
  (filter) => reports.profileByEmail(filter),
);

const correo = ref('');
const filterError = ref<string | null>(null);
const criterion = computed(() => (applied.value ? `el correo «${applied.value.correo}»` : ''));

function consult(): void {
  // Un correo no lleva espacios: se quitan los de los extremos al pegarlo
  const filter: ProfileEmailFilter = { correo: correo.value.trim() };
  const issue = profileEmailIssue(filter);
  filterError.value = issue ? FILTER_MESSAGES[issue] : null;
  if (!issue) void search(filter);
}

onIonViewDidLeave(() => {
  reset();
  correo.value = '';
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
        <IonTitle size="small">Correo</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding report-page">
      <main v-if="!usable" class="gp-page verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-page gp-layout--compact">
        <form class="gp-panel filters" novalidate aria-label="Filtros del reporte" @submit.prevent="consult">
          <p class="lead">Compara exactamente con el correo guardado en tu perfil. No consulta otras cuentas.</p>
          <IonInput
            v-model="correo"
            type="email"
            inputmode="email"
            autocomplete="email"
            autocapitalize="off"
            label="Correo"
            label-placement="stacked"
            fill="outline"
            :maxlength="PROFILE_EMAIL_MAX"
            :class="{ 'ion-invalid': filterError, 'ion-touched': filterError }"
            :error-text="filterError ?? undefined"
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
  line-height: 1.45;
}
.consult {
  margin: 0;
  --background: var(--gp-accent);
  --background-activated: var(--gp-accent-pressed);
  --color: var(--gp-on-accent);
}
</style>
