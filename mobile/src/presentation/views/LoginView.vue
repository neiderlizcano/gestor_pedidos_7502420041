<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  IonButton, IonContent, IonIcon, IonInput, IonInputPasswordToggle, IonPage, IonSpinner,
  onIonViewDidLeave, onIonViewWillEnter,
} from '@ionic/vue';
import { alertCircleOutline, arrowForwardOutline, informationCircleOutline, lockClosedOutline, mailOutline, pulseOutline } from 'ionicons/icons';
import LoginSignature from '../auth/LoginSignature.vue';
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
    <IonContent>
      <main class="login-layout">
        <header class="login-brand">
          <svg class="parcel" viewBox="0 0 200 144" fill="none" aria-hidden="true">
            <path class="parcel-guide" d="M8 94h47m92 0h45M22 117h55m56 0h43M26 50h32m85 0h30" stroke-width="1" />
            <path d="M100 23 152 52v49l-52 29-52-29V52l52-29Z" fill="#285782" stroke="#e6edf5" stroke-width="2.5" stroke-linejoin="round" />
            <path d="m48 52 52 29 52-29m-52 29v49M74 37l52 29v23" stroke="#e6edf5" stroke-width="2.5" stroke-linejoin="round" />
            <path d="M65 94l19 11" stroke="#5cc4b8" stroke-width="3" stroke-linecap="round" />
            <circle cx="28" cy="94" r="4" fill="#5cc4b8" />
            <circle cx="176" cy="94" r="4" fill="#5cc4b8" />
          </svg>
          <h1>Gestor de Pedidos</h1>
          <p>Organiza. Gestiona. Simplifica.</p>
        </header>

        <div class="login-panel">
          <div class="login-content">
            <h2>Bienvenido</h2>
            <p class="login-intro">Inicia sesión para continuar.</p>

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

            <form class="login-form" novalidate :aria-busy="submitting" @submit.prevent="onSubmit">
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
              >
                <IonIcon slot="start" :icon="mailOutline" aria-hidden="true" />
              </IonInput>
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
                <IonIcon slot="start" :icon="lockClosedOutline" aria-hidden="true" />
                <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
              </IonInput>

              <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                <p>{{ errorMessage }}</p>
              </div>

              <IonButton class="recover-link" fill="clear" :router-link="RECOVER_PATH">¿Olvidaste tu contraseña?</IonButton>
              <IonButton class="login-submit" color="secondary" type="submit" expand="block" :disabled="submitting || misconfigured">
                <IonSpinner v-if="submitting" slot="start" name="crescent" aria-hidden="true" />
                {{ submitting ? 'Iniciando sesión…' : 'Iniciar sesión' }}
                <IonIcon v-if="!submitting" slot="end" :icon="arrowForwardOutline" aria-hidden="true" />
              </IonButton>
            </form>

            <nav class="login-links" aria-label="Otras opciones">
              <IonButton fill="clear" :router-link="registerLink">¿No tienes cuenta? Crear cuenta</IonButton>
              <IonButton fill="clear" router-link="/diagnostico">
                <IonIcon slot="start" :icon="pulseOutline" aria-hidden="true" />
                Estado del servidor
              </IonButton>
            </nav>

            <!-- Anuncia el envío a lectores de pantalla -->
            <p class="visually-hidden" role="status" aria-live="polite">{{ submitting ? 'Iniciando sesión…' : '' }}</p>
            <LoginSignature />
          </div>
        </div>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.login-layout { display: grid; min-height: 100%; }
.login-brand {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: var(--gp-space-2);
  padding-block: calc(var(--ion-safe-area-top, 0px) + clamp(1rem, 4vw, 2rem)) clamp(1.25rem, 4vw, 2.25rem);
  padding-inline: var(--gp-gutter);
  background: linear-gradient(
    var(--gp-canvas) var(--ion-safe-area-top, 0px),
    #1f4e79 var(--ion-safe-area-top, 0px)
  );
  color: #fff;
  text-align: center;
}
.login-brand h1 { margin: 0; font-size: clamp(1.55rem, 4vw, 2.75rem); font-weight: 750; line-height: 1.12; }
.login-brand p { margin: 0; color: #e0edfa; font-size: clamp(.925rem, 1.6vw, 1.1rem); line-height: 1.4; }
.parcel { width: clamp(5.5rem, 20vw, 8rem); max-width: 100%; }
.parcel-guide { stroke: #94b6d7; }
.login-panel {
  display: grid;
  align-content: center;
  padding-block: clamp(1.25rem, 4vw, 3rem) calc(var(--gp-gutter) + var(--ion-safe-area-bottom, 0px));
  padding-inline: max(var(--gp-gutter), var(--ion-safe-area-left, 0px)) max(var(--gp-gutter), var(--ion-safe-area-right, 0px));
}
.login-content { width: min(100%, 27rem); min-width: 0; margin-inline: auto; overflow-wrap: anywhere; }
.login-content h2 { margin: 0; font-size: clamp(1.5rem, 3vw, 2.1rem); font-weight: 750; color: var(--gp-ink); }
.login-intro { margin: var(--gp-space-1) 0 var(--gp-space-5); color: var(--gp-text-muted); }
.login-form { display: grid; gap: var(--gp-space-3); }
.login-form ion-input { min-width: 0; --background: var(--gp-surface); --highlight-color-focused: var(--gp-accent); }
.login-form ion-input > ion-icon { color: var(--gp-text-muted); font-size: 1.15rem; }
.recover-link { justify-self: end; margin: 0; --padding-end: 0; }
.login-submit { margin: 0; min-height: 50px; }
.login-links { display: grid; justify-items: center; margin-top: var(--gp-space-2); }
.login-links ion-button { max-width: 100%; margin: 0; }
.login-content ion-button::part(native) { white-space: normal; }
.login-form .app-banner { margin-bottom: 0; }
@media (min-width: 48rem) {
  .login-layout { grid-template-columns: minmax(0, 9fr) minmax(0, 11fr); }
  .login-brand { gap: var(--gp-space-3); }
  .parcel { width: clamp(8rem, 20vw, 19rem); }
  .login-panel { padding-block-start: calc(var(--ion-safe-area-top, 0px) + clamp(1.25rem, 4vw, 3rem)); }
}
@media (max-height: 34rem) {
  .login-brand { align-content: start; padding-block: calc(var(--ion-safe-area-top, 0px) + .75rem) .75rem; }
  .parcel { width: clamp(3.5rem, 12vw, 7rem); }
  .login-panel { align-content: start; }
}
</style>
