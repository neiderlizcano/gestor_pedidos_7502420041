<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  IonButton, IonCard, IonCardContent, IonContent, IonIcon, IonInput, IonInputPasswordToggle, IonPage, IonSpinner,
  onIonViewDidLeave, onIonViewWillEnter,
} from '@ionic/vue';
import { alertCircleOutline, informationCircleOutline, pulseOutline } from 'ionicons/icons';
import { unavailableNotice } from '../auth/auth-messages';
import { useLoginForm } from '../auth/forms';
import { RECOVER_PATH, REGISTER_PATH, safeRedirect } from '../auth/navigation';
import { useNoticeConsumer } from '../auth/notices';
import { useSessionState } from '../auth/session-state';
import { useAuth } from '../context';

const auth = useAuth();
const route = useRoute();
const session = useSessionState(auth);
const { email, password, submitting, errorMessage, visibleErrors, touched, submit } = useLoginForm(auth);

// Ionic reutiliza esta vista: el aviso se toma cada vez que se entra, no solo al crearla
const { notice, enter, leave, dismiss } = useNoticeConsumer();
onIonViewWillEnter(enter);
onIonViewDidLeave(leave);
const retrying = ref(false);

const unavailable = computed(() =>
  session.value.status === 'unavailable' ? unavailableNotice(session.value.reason) : null,
);
const misconfigured = computed(() => session.value.status === 'unavailable' && session.value.reason === 'MISCONFIGURED');

// Conserva el destino original al pasar al registro
const registerLink = computed(() => {
  const redirect = safeRedirect(route.query.redirect);
  return redirect ? { path: REGISTER_PATH, query: { redirect } } : REGISTER_PATH;
});

async function retry() {
  retrying.value = true;
  try {
    // Recuperación explícita: tras un TIMEOUT, solo ella restablece el acceso
    await auth.recover();
  } catch {
    // El estado ya refleja el motivo
  } finally {
    retrying.value = false;
  }
}

async function onSubmit() {
  dismiss();
  await submit();
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <main class="auth-shell">
        <header class="auth-brand">
          <img src="/favicon.svg" alt="" />
          <div>
            <h1>Gestor de Pedidos</h1>
            <p>Inicia sesión para administrar tus pedidos.</p>
          </div>
        </header>

        <div v-if="notice" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="informationCircleOutline" aria-hidden="true" />
          <p>{{ notice }}</p>
        </div>

        <div v-if="unavailable" class="app-banner app-banner--warning" role="status">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <div>
            <p>{{ unavailable.message }}</p>
            <IonButton v-if="unavailable.canRetry" size="small" fill="clear" :disabled="retrying" @click="retry">
              {{ retrying ? 'Reintentando…' : 'Reintentar' }}
            </IonButton>
          </div>
        </div>

        <IonCard class="auth-card">
          <IonCardContent>
            <h2 class="form-title">Iniciar sesión</h2>
            <form novalidate @submit.prevent="onSubmit">
              <IonInput
                v-model="email"
                type="email"
                inputmode="email"
                autocomplete="email"
                autocapitalize="off"
                label="Correo electrónico"
                label-placement="stacked"
                fill="outline"
                :class="{ 'ion-invalid': visibleErrors.email, 'ion-touched': visibleErrors.email }"
                :error-text="visibleErrors.email ?? undefined"
                :disabled="submitting"
                required
                @ion-blur="touched.email = true"
              />
              <IonInput
                v-model="password"
                type="password"
                autocomplete="current-password"
                label="Contraseña"
                label-placement="stacked"
                fill="outline"
                :class="{ 'ion-invalid': visibleErrors.password, 'ion-touched': visibleErrors.password }"
                :error-text="visibleErrors.password ?? undefined"
                :disabled="submitting"
                required
                @ion-blur="touched.password = true"
              >
                <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
              </IonInput>

              <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                <p>{{ errorMessage }}</p>
              </div>

              <IonButton type="submit" expand="block" :disabled="submitting || misconfigured">
                <IonSpinner v-if="submitting" slot="start" name="crescent" aria-hidden="true" />
                {{ submitting ? 'Entrando…' : 'Entrar' }}
              </IonButton>
            </form>
          </IonCardContent>
        </IonCard>

        <nav class="auth-links" aria-label="Otras opciones">
          <IonButton fill="clear" :router-link="RECOVER_PATH">¿Olvidaste tu contraseña?</IonButton>
          <IonButton fill="clear" :router-link="registerLink">¿No tienes cuenta? Crear cuenta</IonButton>
          <IonButton fill="clear" router-link="/diagnostico">
            <IonIcon slot="start" :icon="pulseOutline" aria-hidden="true" />
            Estado del servidor
          </IonButton>
        </nav>

        <!-- Anuncia el envío a lectores de pantalla -->
        <p class="visually-hidden" role="status" aria-live="polite">{{ submitting ? 'Iniciando sesión…' : '' }}</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.form-title {
  margin: 0 0 16px;
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--app-text);
}
</style>
