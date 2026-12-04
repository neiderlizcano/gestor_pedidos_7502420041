<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonContent, IonHeader, IonIcon, IonInput,
  IonInputPasswordToggle, IonNote, IonPage, IonSpinner, IonTitle, IonToolbar,
} from '@ionic/vue';
import { alertCircleOutline, mailOutline } from 'ionicons/icons';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, useRegisterForm } from '../auth/forms';
import { LOGIN_PATH, safeRedirect } from '../auth/navigation';
import { useSessionState } from '../auth/session-state';
import { useAuth } from '../context';

const auth = useAuth();
const route = useRoute();
const session = useSessionState(auth);
const {
  email, password, confirmation, submitting, errorMessage, visibleErrors, touched, pendingEmail, submit, reset,
} = useRegisterForm(auth);

const misconfigured = computed(() => session.value.status === 'unavailable' && session.value.reason === 'MISCONFIGURED');
const loginLink = computed(() => {
  const redirect = safeRedirect(route.query.redirect);
  return redirect ? { path: LOGIN_PATH, query: { redirect } } : LOGIN_PATH;
});

// Al mostrar el aviso de confirmación se lleva el foco a su título
const pendingTitle = ref<HTMLElement | null>(null);
watch(pendingEmail, async (value) => {
  if (!value) return;
  await nextTick();
  pendingTitle.value?.focus();
});
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton default-href="/login" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Crear cuenta</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main class="auth-shell">
        <!-- Registro pendiente de confirmar por correo -->
        <IonCard v-if="pendingEmail" class="auth-card">
          <IonCardContent class="pending">
            <IonIcon :icon="mailOutline" class="pending-icon" aria-hidden="true" />
            <h1 ref="pendingTitle" tabindex="-1">Revisa tu correo</h1>
            <p>
              Si el correo <strong>{{ pendingEmail }}</strong> puede registrarse, recibirás un enlace para confirmar la
              cuenta. Ábrelo y después inicia sesión. Si ya tenías una cuenta, inicia sesión directamente.
            </p>
            <p class="muted">Si no lo ves en unos minutos, revisa la carpeta de correo no deseado.</p>
            <IonButton expand="block" :router-link="loginLink">Ir a iniciar sesión</IonButton>
            <IonButton expand="block" fill="clear" @click="reset">Usar otro correo</IonButton>
          </IonCardContent>
        </IonCard>

        <template v-else>
          <p class="intro">Crea tu cuenta con tu correo y una contraseña.</p>

          <div v-if="misconfigured" class="app-banner app-banner--warning" role="status">
            <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
            <p>La autenticación no está configurada en esta versión de la app.</p>
          </div>

          <IonCard class="auth-card">
            <IonCardContent>
              <form novalidate @submit.prevent="submit">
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
                <div>
                  <IonInput
                    v-model="password"
                    type="password"
                    autocomplete="new-password"
                    label="Contraseña"
                    label-placement="stacked"
                    fill="outline"
                    :maxlength="PASSWORD_MAX_LENGTH"
                    :class="{ 'ion-invalid': visibleErrors.password, 'ion-touched': visibleErrors.password }"
                    :error-text="visibleErrors.password ?? undefined"
                    :helper-text="`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`"
                    :disabled="submitting"
                    required
                    @ion-blur="touched.password = true"
                  >
                    <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
                  </IonInput>
                </div>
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
                  :disabled="submitting"
                  required
                  @ion-blur="touched.confirmation = true"
                >
                  <IonInputPasswordToggle slot="end" show-label="Mostrar contraseña" hide-label="Ocultar contraseña" />
                </IonInput>

                <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
                  <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
                  <p>{{ errorMessage }}</p>
                </div>

                <IonButton type="submit" expand="block" :disabled="submitting || misconfigured">
                  <IonSpinner v-if="submitting" slot="start" name="crescent" aria-hidden="true" />
                  {{ submitting ? 'Creando cuenta…' : 'Crear cuenta' }}
                </IonButton>
                <IonNote class="muted">El servicio puede exigir una contraseña más segura.</IonNote>
              </form>
            </IonCardContent>
          </IonCard>

          <nav class="auth-links" aria-label="Otras opciones">
            <IonButton fill="clear" :router-link="loginLink">¿Ya tienes cuenta? Iniciar sesión</IonButton>
          </nav>
        </template>

        <p class="visually-hidden" role="status" aria-live="polite">{{ submitting ? 'Creando cuenta…' : '' }}</p>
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
.pending {
  display: grid;
  gap: 12px;
  text-align: center;
}
.pending h1 {
  margin: 0;
  font-size: 1.375rem;
  color: var(--app-text);
}
.pending p {
  margin: 0;
  color: var(--app-text);
}
.pending-icon {
  justify-self: center;
  font-size: 3rem;
  color: var(--ion-color-primary);
}
</style>
