<script setup lang="ts">
import {
  IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonSpinner, IonTitle, IonToolbar,
  useIonRouter,
} from '@ionic/vue';
import { calendarOutline, chevronForward, idCardOutline, locationOutline, mailOutline } from 'ionicons/icons';
import {
  HOME_PATH, REPORT_LOCATION_PATH, REPORT_PROFILE_EMAIL_PATH, REPORT_PROFILE_NAME_PATH, REPORT_STATE_DATES_PATH,
} from '../auth/navigation';
import { useSessionAccess } from '../auth/session-state';
import { useAuth } from '../context';

const { usable, signingOut } = useSessionAccess(useAuth());
const ionRouter = useIonRouter();

const ORDER_REPORTS = [
  { path: REPORT_STATE_DATES_PATH, icon: calendarOutline, title: 'Por estado y fechas', text: 'Filtra por estado y por un rango de la fecha del pedido, del envío o de la entrega.' },
  { path: REPORT_LOCATION_PATH, icon: locationOutline, title: 'Por ubicación', text: 'Filtra por país, departamento y ciudad de entrega.' },
];
const PROFILE_REPORTS = [
  { path: REPORT_PROFILE_NAME_PATH, icon: idCardOutline, title: 'Por nombre o usuario', text: 'Comprueba si tu nombre o tu nombre de usuario coinciden con un texto.' },
  { path: REPORT_PROFILE_EMAIL_PATH, icon: mailOutline, title: 'Por correo', text: 'Comprueba si el correo guardado en tu perfil es exactamente el indicado.' },
];
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="HOME_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Reportes</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding reports-hub">
      <main v-if="!usable" class="gp-page verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-page gp-layout--wide">
        <header class="intro">
          <h1>Consulta tus datos</h1>
          <p>Cada reporte usa solo la información de tu cuenta.</p>
        </header>

        <div class="gp-grid report-groups">
          <section aria-labelledby="orders-reports">
            <h2 id="orders-reports" class="gp-section-title">Pedidos</h2>
            <ul class="entries">
              <li v-for="report in ORDER_REPORTS" :key="report.path">
                <button type="button" class="entry gp-focusable" @click="ionRouter.push(report.path)">
                  <span class="glyph" aria-hidden="true"><IonIcon :icon="report.icon" /></span>
                  <span class="copy"><strong>{{ report.title }}</strong><span>{{ report.text }}</span></span>
                  <IonIcon class="go" :icon="chevronForward" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </section>

          <section aria-labelledby="profile-reports">
            <h2 id="profile-reports" class="gp-section-title">Tu perfil</h2>
            <ul class="entries">
              <li v-for="report in PROFILE_REPORTS" :key="report.path">
                <button type="button" class="entry gp-focusable" @click="ionRouter.push(report.path)">
                  <span class="glyph profile" aria-hidden="true"><IonIcon :icon="report.icon" /></span>
                  <span class="copy"><strong>{{ report.title }}</strong><span>{{ report.text }}</span></span>
                  <IonIcon class="go" :icon="chevronForward" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </section>
        </div>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.reports-hub {
  --background: var(--gp-canvas);
}
.report-groups { --gp-cell-min: 19rem; }
.verifying {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding-top: 64px;
  color: var(--gp-text-muted);
}
.intro h1 {
  margin: var(--gp-space-2) 0 var(--gp-space-1);
  color: var(--gp-ink);
  font-size: var(--gp-text-xl);
  font-weight: 700;
  letter-spacing: -0.015em;
}
.intro p {
  margin: 0;
  color: var(--gp-text-muted);
}
.entries {
  display: grid;
  gap: var(--gp-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.entry {
  display: flex;
  align-items: center;
  gap: var(--gp-space-3);
  width: 100%;
  min-height: 72px;
  padding: var(--gp-space-3) var(--gp-space-3) var(--gp-space-3) var(--gp-space-4);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-m);
  background: var(--gp-surface);
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: border-color var(--gp-motion), transform var(--gp-motion);
}
.entry:active {
  border-color: var(--gp-accent);
  transform: scale(0.99);
}
.glyph {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: var(--gp-radius-s);
  background: var(--gp-brand-soft);
  color: var(--gp-brand);
  font-size: 22px;
}
.glyph.profile {
  background: var(--gp-accent-soft);
  color: var(--gp-accent);
}
.copy {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
}
.copy strong {
  color: var(--gp-ink);
  font-weight: 650;
}
.copy span {
  color: var(--gp-text-muted);
  font-size: var(--gp-text-s);
  line-height: 1.4;
}
.go {
  flex: none;
  color: var(--gp-text-muted);
}
</style>
