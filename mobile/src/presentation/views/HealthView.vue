<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonSpinner, IonTitle, IonToolbar,
} from '@ionic/vue';
import {
  alertCircleOutline, checkmarkCircleOutline, closeCircleOutline, informationCircleOutline, refreshOutline,
} from 'ionicons/icons';
import type { ApiStatus } from '../../domain/model/ApiStatus';
import { useApplication } from '../context';
import { describeHealth, type Tone } from '../health-messages';

const app = useApplication();
const status = ref<ApiStatus | null>(null);
const loading = ref(false);

const message = computed(() => (status.value ? describeHealth(status.value) : null));
const icons: Record<Tone, string> = {
  success: checkmarkCircleOutline,
  warning: alertCircleOutline,
  danger: closeCircleOutline,
};

// Texto que leen los lectores de pantalla al cambiar el estado
const announcement = computed(() => {
  if (loading.value) return 'Comprobando la conexión con el servidor…';
  return message.value ? `${message.value.title}. ${message.value.detail}` : '';
});

async function refresh() {
  loading.value = true;
  try {
    status.value = await app.checkApiHealth();
  } finally {
    loading.value = false;
  }
}

onMounted(refresh);
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton default-href="/inicio" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Diagnóstico</IonTitle>
        <IonButtons slot="end">
          <IonButton router-link="/acerca" aria-label="Acerca de la aplicación">
            <IonIcon slot="icon-only" :icon="informationCircleOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main class="gp-layout gp-layout--compact">
        <section class="gp-panel health" aria-labelledby="health-heading">
          <h1 id="health-heading" class="gp-section-title">Conexión con el servidor</h1>
          <div class="result">
            <h2 :class="['state', !loading && message ? `tone-${message.tone}` : '']">
              <template v-if="loading">
                <IonSpinner name="dots" aria-hidden="true" />
                <span class="state-text">Comprobando…</span>
              </template>
              <template v-else-if="message">
                <IonIcon :icon="icons[message.tone]" aria-hidden="true" />
                <span class="state-text">{{ message.title }}</span>
              </template>
              <span v-else class="state-text">Sin consultar</span>
            </h2>
            <template v-if="status && message && !loading">
              <p class="detail">{{ message.detail }}</p>
              <p class="meta">
                <template v-if="status.latencyMs !== null">Respuesta en {{ status.latencyMs }} ms · </template>
                Consultado a las {{ status.checkedAt.toLocaleTimeString('es-CO') }}
              </p>
            </template>
          </div>
          <IonButton fill="outline" :disabled="loading" @click="refresh">
            <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
            Volver a comprobar
          </IonButton>
        </section>

        <!-- Región viva: anuncia el resultado sin mover el foco -->
        <p class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.health, .result { display: grid; gap: var(--gp-space-3); }
.health :is(h1, h2, p) { margin: 0; }
.result {
  padding: var(--gp-space-3);
  background: var(--gp-canvas);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-s);
}
.meta { color: var(--gp-text-muted); font-size: var(--gp-text-s); }
.state { display: flex; align-items: center; gap: var(--gp-space-2); color: var(--gp-ink); font-size: var(--gp-text-m); }
.state :is(ion-icon, ion-spinner) { flex-shrink: 0; }
.health ion-button { justify-self: start; margin: 0; max-inline-size: 100%; }
.health ion-button::part(native) { white-space: normal; }
.tone-success { color: var(--app-success-text); }
.tone-warning { color: var(--app-warning-text); }
.tone-danger { color: var(--app-danger-text); }
</style>
