<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonContent, IonHeader, IonIcon, IonInput,
  IonInputPasswordToggle, IonNote, IonPage, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave,
} from '@ionic/vue';
import { alertCircleOutline, keyOutline, mailOutline } from 'ionicons/icons';
import {
  PASSWORD_UPDATED_NOTICE, RECOVERY_CODE_SENT_MESSAGE, RECOVERY_UNCERTAIN_MESSAGE,
} from '../auth/auth-messages';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../auth/forms';
import { LOGIN_PATH } from '../auth/navigation';
import { setNotice } from '../auth/notices';
import { useRecoveryForm } from '../auth/recovery-form';
import { useSessionState } from '../auth/session-state';
import { useAuth, usePasswordRecovery } from '../context';

const auth = useAuth();
const router = useRouter();
const session = useSessionState(auth);
const {
  state, step, busy, email, code, password, confirmation, touched, visibleErrors, errorMessage, resendInSeconds,
  submitEmail, resend, submitCode, submitPassword, changeEmail, reset,
} = useRecoveryForm(usePasswordRecovery());

const misconfigured = computed(() => session.value.status === 'unavailable' && session.value.reason === 'MISCONFIGURED');
const busyLabel = computed(() => {
  if (!busy.value) return '';
  if (step.value === 'email') return 'Enviando código…';
  if (step.value === 'code') return code.value ? 'Verificando código…' : 'Reenviando código…';
  return 'Guardando contraseña…';
});

const stepTitle = ref<HTMLElement | null>(null);

// Salir de la vista (Volver, atrás del sistema o cualquier navegación) abandona la recuperación:
// las respuestas que lleguen después ya no cuentan y no queda nada en memoria
onIonViewDidLeave(reset);

// Contraseña cambiada: al login con el aviso (nunca se entra automáticamente)
watch(step, async (current) => {
  if (current === 'done') {
    setNotice(PASSWORD_UPDATED_NOTICE);
    await router.replace(LOGIN_PATH);
    return;
  }
  // Al cambiar de paso, el foco va a su título (teclado y lectores de pantalla)
  await nextTick();
  stepTitle.value?.focus();
});
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton default-href="/login" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Recuperar contraseña</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main class="auth-shell">
        <div v-if="misconfigured" class="app-banner app-banner--warning" role="status">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>La autenticación no está configurada en esta versión de la app.</p>
        </div>

        <!-- Paso 1: correo -->
        <template v-if="step === 'email'">
          <h1 ref="stepTitle" class="step-title" tabindex="-1">¿Olvidaste tu contraseña?</h1>
          <p class="intro">Escribe el correo de tu cuenta. Te enviaremos un código para crear una contraseña nueva.</p>
          <IonCard class="auth-card">
            <IonCardContent>
              <form novalidate @submit.prevent="submitEmail">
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
                  :disabled="busy"
                  required
                  @ion-blur="touched.email = true"
                />
                <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                  <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                  <p>{{ errorMessage }}</p>
                </div>
                <IonButton type="submit" expand="block" :disabled="busy || misconfigured">
                  <IonSpinner v-if="busy" slot="start" name="crescent" aria-hidden="true" />
                  {{ busy ? 'Enviando…' : 'Enviar código' }}
                </IonButton>
              </form>
            </IonCardContent>
          </IonCard>
        </template>

        <!-- Paso 2: código -->
        <template v-else-if="step === 'code'">
          <IonCard class="auth-card">
            <IonCardContent class="step-card">
              <IonIcon :icon="mailOutline" class="step-icon" aria-hidden="true" />
              <h1 ref="stepTitle" class="step-title" tabindex="-1">Revisa tu correo</h1>
              <p>{{ RECOVERY_CODE_SENT_MESSAGE }}</p>
              <p class="muted">
                Enviado a <strong>{{ state.email }}</strong>. Usa el código del correo más reciente y revisa también el
                correo no deseado.
              </p>
              <form novalidate @submit.prevent="submitCode">
                <IonInput
                  v-model="code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  autocapitalize="off"
                  label="Código"
                  label-placement="stacked"
                  fill="outline"
                  :maxlength="20"
                  :class="{ 'ion-invalid': visibleErrors.code, 'ion-touched': visibleErrors.code }"
                  :error-text="visibleErrors.code ?? undefined"
                  :disabled="busy"
                  required
                  @ion-blur="touched.code = true"
                />
                <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                  <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                  <p>{{ errorMessage }}</p>
                </div>
                <IonButton type="submit" expand="block" :disabled="busy">
                  <IonSpinner v-if="busy" slot="start" name="crescent" aria-hidden="true" />
                  {{ busy ? 'Un momento…' : 'Verificar código' }}
                </IonButton>
              </form>
              <IonButton fill="clear" :disabled="busy || resendInSeconds > 0" @click="resend">
                {{ resendInSeconds > 0 ? `Reenviar código en ${resendInSeconds} s` : 'Reenviar código' }}
              </IonButton>
              <IonButton fill="clear" :disabled="busy" @click="changeEmail">Usar otro correo</IonButton>
            </IonCardContent>
          </IonCard>
        </template>

        <!-- Paso 3: nueva contraseña -->
        <template v-else-if="step === 'password'">
          <h1 ref="stepTitle" class="step-title" tabindex="-1">Crea una contraseña nueva</h1>
          <p class="intro">El código es correcto. Elige la nueva contraseña de tu cuenta.</p>
          <IonCard class="auth-card">
            <IonCardContent>
              <form novalidate @submit.prevent="submitPassword">
                <IonInput
                  v-model="password"
                  type="password"
                  autocomplete="new-password"
                  label="Nueva contraseña"
                  label-placement="stacked"
                  fill="outline"
                  :maxlength="PASSWORD_MAX_LENGTH"
                  :class="{ 'ion-invalid': visibleErrors.password, 'ion-touched': visibleErrors.password }"
                  :error-text="visibleErrors.password ?? undefined"
                  :helper-text="`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`"
                  :disabled="busy"
                  required
                  @ion-blur="touched.password = true"
                >
                  <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
                </IonInput>
                <IonInput
                  v-model="confirmation"
                  type="password"
                  autocomplete="new-password"
                  label="Repetir contraseña"
                  label-placement="stacked"
                  fill="outline"
                  :maxlength="PASSWORD_MAX_LENGTH"
                  :class="{ 'ion-invalid': visibleErrors.confirmation, 'ion-touched': visibleErrors.confirmation }"
                  :error-text="visibleErrors.confirmation ?? undefined"
                  :disabled="busy"
                  required
                  @ion-blur="touched.confirmation = true"
                >
                  <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
                </IonInput>
                <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                  <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                  <p>{{ errorMessage }}</p>
                </div>
                <IonButton type="submit" expand="block" :disabled="busy">
                  <IonSpinner v-if="busy" slot="start" name="crescent" aria-hidden="true" />
                  {{ busy ? 'Guardando…' : 'Guardar contraseña' }}
                </IonButton>
                <IonNote class="muted">El servicio puede exigir una contraseña más segura.</IonNote>
              </form>
            </IonCardContent>
          </IonCard>
        </template>

        <!-- Cambio con resultado incierto: no se repite solo -->
        <template v-else-if="step === 'uncertain'">
          <IonCard class="auth-card">
            <IonCardContent class="step-card">
              <IonIcon :icon="keyOutline" class="step-icon" aria-hidden="true" />
              <h1 ref="stepTitle" class="step-title" tabindex="-1">No pudimos confirmar el cambio</h1>
              <div class="app-banner app-banner--warning" role="alert">
                <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                <p>{{ RECOVERY_UNCERTAIN_MESSAGE }}</p>
              </div>
              <IonButton expand="block" :router-link="LOGIN_PATH" router-direction="back">Ir a iniciar sesión</IonButton>
              <IonButton expand="block" fill="clear" @click="changeEmail">Empezar una recuperación nueva</IonButton>
            </IonCardContent>
          </IonCard>
        </template>

        <p class="visually-hidden" role="status" aria-live="polite">{{ busyLabel }}</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.intro {
  margin: 0 0 16px;
  color: var(--app-text);
}
.muted {
  color: var(--app-text-muted);
}
.step-title {
  margin: 0 0 8px;
  font-size: 1.375rem;
  color: var(--app-text);
}
.step-card {
  display: grid;
  gap: 12px;
  text-align: center;
}
.step-card p {
  margin: 0;
  color: var(--app-text);
}
.step-card form {
  display: grid;
  gap: 12px;
  text-align: start;
}
.step-icon {
  justify-self: center;
  font-size: 3rem;
  color: var(--ion-color-primary);
}
</style>
