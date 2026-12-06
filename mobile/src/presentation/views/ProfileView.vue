<script setup lang="ts">
import { computed, inject, nextTick, onScopeDispose, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList,
  IonPage, IonRefresher, IonRefresherContent, IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave,
  onIonViewWillEnter, onIonViewWillLeave, type RefresherCustomEvent,
} from '@ionic/vue';
import {
  alertCircleOutline, checkmarkCircleOutline, contrastOutline, createOutline, informationCircleOutline,
  logOutOutline, personAddOutline, pulseOutline, refreshOutline, saveOutline, trashOutline,
} from 'ionicons/icons';
import { useSignOut } from '../auth/forms';
import { APPEARANCE_PATH, HOME_PATH, LOGIN_PATH, PROFILE_PATH } from '../auth/navigation';
import { setNotice } from '../auth/notices';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useProfile } from '../context';
import { confirmAction } from '../design/confirm-action';
import EmptyState from '../design/EmptyState.vue';
import SkeletonRows from '../design/SkeletonRows.vue';
import { useDraftExit } from '../design/use-draft-exit';
import ProfileDetails from '../profile/ProfileDetails.vue';
import ProfileHeader from '../profile/ProfileHeader.vue';
import {
  ACCOUNT_DELETED_LOCAL_SESSION_FAILED_NOTICE, ACCOUNT_DELETED_NOTICE, ACCOUNT_DELETION_WARNING,
} from '../profile/profile-messages';
import { useProfileViewModel } from '../profile/profile-view-model';
import { APPEARANCE, APPEARANCE_LABELS } from '../theme/appearance';

const route = useRoute();
const router = useRouter();
const auth = useAuth();
const { usable, signingOut } = useSessionAccess(auth);
const { signOut, signingOut: closingSession, errorMessage: signOutError } = useSignOut(auth);
const appearance = inject(APPEARANCE);
const themeLabel = computed(() => appearance ? APPEARANCE_LABELS[appearance.mode.value] : null);
const {
  status, profile, editing, creating, hasUnsavedChanges, username, nombre, visibleErrors, busy, errorMessage,
  successMessage, uncertain, canWrite, load, startEdit, cancelEdit, touch, save, requestDelete, cancelDelete,
  confirmDelete, reset,
} = useProfileViewModel(useProfile());

const { confirmDiscard } = useDraftExit(usable, hasUnsavedChanges, () => busy.value === null && !uncertain.value);
const personalHeading = ref<HTMLElement | null>(null);
const blocked = computed(() => busy.value !== null || closingSession.value);
const busyLabels = {
  load: 'Cargando tu perfil…', create: 'Creando perfil…', update: 'Guardando cambios…', delete: 'Eliminando cuenta…',
};
let active = false;
let disposed = false;
let deleteDialog: AbortController | undefined;

function closeDeleteDialog(): void {
  deleteDialog?.abort();
  deleteDialog = undefined;
  cancelDelete();
}

onIonViewWillEnter(() => {
  active = true;
  if (usable.value) void load();
});
onIonViewWillLeave(() => {
  active = false;
  closeDeleteDialog();
});
onIonViewDidLeave(reset);
onScopeDispose(() => {
  active = false;
  disposed = true;
  closeDeleteDialog();
});
watch(usable, (now) => {
  if (!now) closeDeleteDialog();
  if (now && active && status.value === 'loading' && busy.value === null) void load();
}, { flush: 'sync' });

async function refresh(event: RefresherCustomEvent): Promise<void> {
  try {
    if (!blocked.value && (!editing.value || uncertain.value)) await load();
  } finally {
    await event.target.complete();
  }
}

async function focusPersonalHeading(): Promise<void> {
  await nextTick();
  if (active && usable.value) personalHeading.value?.focus();
}

function editProfile(): void {
  startEdit();
  if (editing.value) void focusPersonalHeading();
}

async function stopEditing(): Promise<void> {
  if (blocked.value || !(await confirmDiscard()) || !active || !usable.value || route.path !== PROFILE_PATH) return;
  cancelEdit();
  await focusPersonalHeading();
}

async function submit(): Promise<void> {
  if (!blocked.value && await save()) await focusPersonalHeading();
}

async function askDelete(): Promise<void> {
  if (deleteDialog || !active || !usable.value || blocked.value || !canWrite.value || editing.value) return;
  requestDelete();
  const abort = new AbortController();
  deleteDialog = abort;
  try {
    const confirmed = await confirmAction({
      header: '¿Eliminar tu cuenta?',
      message: ACCOUNT_DELETION_WARNING,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Eliminar cuenta', role: 'destructive' },
      ],
    }, 'destructive', abort.signal).catch(() => false);
    if (!confirmed || abort.signal.aborted || !usable.value || !active || route.path !== PROFILE_PATH) return;

    const result = await confirmDelete();
    if (!result) return;
    // El cierre de sesión puede desmontar la vista antes de que llegue la confirmación.
    if (disposed && auth.state.status !== 'signedOut' && auth.state.status !== 'unavailable') return;
    setNotice(
      result.localSessionClosed ? ACCOUNT_DELETED_NOTICE : ACCOUNT_DELETED_LOCAL_SESSION_FAILED_NOTICE,
      result.localSessionClosed ? 'info' : 'warning',
    );
    if (!disposed) await router.replace(LOGIN_PATH);
  } finally {
    if (deleteDialog === abort) closeDeleteDialog();
  }
}
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="HOME_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Mi perfil</IonTitle>
        <IonButtons slot="end">
          <IonButton :disabled="!usable || blocked || (editing && !uncertain)" aria-label="Actualizar perfil" @click="load">
            <IonIcon slot="icon-only" :icon="refreshOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonRefresher slot="fixed" :disabled="!usable || blocked || editing" @ion-refresh="refresh">
        <IonRefresherContent />
      </IonRefresher>

      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout gp-layout--wide profile">
        <ProfileHeader :profile="profile" />
        <p v-if="busy" class="visually-hidden" role="status">{{ busyLabels[busy] }}</p>
        <div v-if="successMessage" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ successMessage }}</p>
        </div>
        <div v-if="errorMessage || signOutError" :class="['app-banner', uncertain ? 'app-banner--warning' : 'app-banner--error']" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage || signOutError }}</p>
        </div>

        <div class="gp-grid profile-panels">
          <section class="gp-panel profile-panel" aria-labelledby="personal-heading">
            <h2 id="personal-heading" ref="personalHeading" class="gp-section-title" tabindex="-1">
              {{ editing ? (creating ? 'Crear perfil' : 'Editar perfil') : 'Información personal' }}
            </h2>

            <SkeletonRows v-if="status === 'loading'" :rows="3" label="Cargando tu perfil…" />
            <EmptyState v-else-if="status === 'loadError'" :icon="alertCircleOutline" title="No se pudo cargar tu perfil">
              <template #actions>
                <IonButton :disabled="blocked" @click="load">
                  <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
                  Reintentar
                </IonButton>
              </template>
            </EmptyState>

            <form v-else-if="editing" novalidate class="profile-panel" :aria-busy="blocked" @submit.prevent="submit">
              <IonInput
                v-model="nombre" label="Nombre" label-placement="stacked" fill="outline" autocomplete="name"
                :class="{ 'ion-invalid': visibleErrors.nombre, 'ion-touched': visibleErrors.nombre }"
                :error-text="visibleErrors.nombre ?? undefined" :disabled="blocked" required @ion-blur="touch('nombre')"
              />
              <IonInput
                v-model="username" label="Nombre de usuario" label-placement="stacked" fill="outline"
                autocomplete="username" autocapitalize="off" :spellcheck="false"
                :class="{ 'ion-invalid': visibleErrors.username, 'ion-touched': visibleErrors.username }"
                :error-text="visibleErrors.username ?? undefined" :disabled="blocked" required @ion-blur="touch('username')"
              />
              <IonInput
                v-if="profile" label="Correo electrónico" label-placement="stacked" fill="outline"
                :value="profile.email" readonly helper-text="El correo electrónico no se puede editar."
              />
              <div class="gp-grid actions">
                <IonButton type="submit" expand="block" color="secondary" :disabled="!canWrite || blocked">
                  <IonSpinner v-if="busy === 'create' || busy === 'update'" slot="start" name="crescent" aria-hidden="true" />
                  <IonIcon v-else slot="start" :icon="saveOutline" aria-hidden="true" />
                  {{ busy === 'create' ? 'Creando…' : busy === 'update' ? 'Guardando…' : creating ? 'Crear perfil' : 'Guardar cambios' }}
                </IonButton>
                <IonButton type="button" expand="block" fill="outline" :disabled="blocked" @click="stopEditing">Cancelar</IonButton>
              </div>
              <p v-if="hasUnsavedChanges && !uncertain" class="gp-muted draft-status" role="status">Cambios sin guardar</p>
            </form>

            <template v-else-if="profile">
              <ProfileDetails :profile="profile" />
              <IonButton class="action" fill="outline" :disabled="!canWrite || blocked" @click="editProfile">
                <IonIcon slot="start" :icon="createOutline" aria-hidden="true" />
                Editar perfil
              </IonButton>
            </template>

            <EmptyState v-else :icon="personAddOutline" title="Aún no tienes perfil">
              <p>Crea tu perfil para guardar tu nombre y nombre de usuario.</p>
              <template #actions>
                <IonButton :disabled="!canWrite || blocked" @click="editProfile">Crear perfil</IonButton>
              </template>
            </EmptyState>

            <IonButton v-if="uncertain" class="action" fill="outline" :disabled="blocked" @click="load">
              <IonIcon slot="start" :icon="refreshOutline" aria-hidden="true" />
              Actualizar perfil
            </IonButton>
          </section>

          <section class="gp-panel profile-panel" aria-labelledby="preferences-heading">
            <h2 id="preferences-heading" class="gp-section-title">Preferencias</h2>
            <IonList class="settings-list" lines="none">
              <IonItem :router-link="APPEARANCE_PATH" detail>
                <IonIcon slot="start" :icon="contrastOutline" aria-hidden="true" />
                <IonLabel>
                  <strong>Apariencia</strong>
                  <p v-if="themeLabel">{{ themeLabel }}</p>
                </IonLabel>
              </IonItem>
              <IonItem router-link="/acerca" detail>
                <IonIcon slot="start" :icon="informationCircleOutline" aria-hidden="true" />
                <IonLabel>Acerca de la aplicación</IonLabel>
              </IonItem>
              <IonItem router-link="/diagnostico" detail>
                <IonIcon slot="start" :icon="pulseOutline" aria-hidden="true" />
                <IonLabel>Diagnóstico</IonLabel>
              </IonItem>
            </IonList>
          </section>
        </div>

        <section class="account profile-panel" aria-labelledby="account-heading">
          <h2 id="account-heading" class="gp-section-title">Administración de cuenta</h2>
          <div class="gp-grid profile-panels">
            <section class="gp-panel profile-panel" aria-labelledby="session-heading">
              <h3 id="session-heading">Sesión en este dispositivo</h3>
              <IonButton class="action" fill="outline" :disabled="blocked || editing" @click="signOut">
                <IonSpinner v-if="closingSession" slot="start" name="crescent" aria-hidden="true" />
                <IonIcon v-else slot="start" :icon="logOutOutline" aria-hidden="true" />
                {{ closingSession ? 'Cerrando sesión…' : 'Cerrar sesión' }}
              </IonButton>
            </section>
            <section v-if="status === 'ready' || status === 'missing'" class="gp-panel profile-panel danger" aria-labelledby="delete-heading">
              <h3 id="delete-heading">Eliminar cuenta</h3>
              <p class="gp-muted">{{ ACCOUNT_DELETION_WARNING }}</p>
              <IonButton class="action" fill="outline" color="danger" :disabled="!canWrite || blocked || editing" @click="askDelete">
                <IonSpinner v-if="busy === 'delete'" slot="start" name="crescent" aria-hidden="true" />
                <IonIcon v-else slot="start" :icon="trashOutline" aria-hidden="true" />
                {{ busy === 'delete' ? 'Eliminando cuenta…' : 'Eliminar mi cuenta' }}
              </IonButton>
            </section>
          </div>
        </section>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.profile { display: grid; gap: var(--gp-space-4); }
.verifying { display: grid; justify-items: center; gap: var(--gp-space-3); padding-block-start: var(--gp-space-6); color: var(--gp-text-muted); }
.profile-panels { --gp-cell-min: 18rem; align-items: start; }
.profile-panel { display: grid; gap: var(--gp-space-3); }
.profile-panel h2, .profile-panel h3, .profile-panel p { margin: 0; }
.profile-panel h3 { color: var(--gp-ink); font-size: var(--gp-text-m); font-weight: 650; }
.settings-list { padding: 0; background: transparent; }
.settings-list ion-item {
  --background: var(--gp-canvas);
  --color: var(--gp-text);
  --min-height: 3.25rem;
  --padding-start: var(--gp-space-3);
  --inner-padding-end: var(--gp-space-3);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-s);
}
.settings-list ion-item + ion-item { margin-block-start: var(--gp-space-2); }
.settings-list ion-icon { color: var(--gp-brand); margin-inline-end: var(--gp-space-3); }
.settings-list ion-label { white-space: normal; overflow-wrap: anywhere; }
.settings-list ion-label p { color: var(--gp-text-muted); margin-block-start: var(--gp-space-1); }
.account { border-top: 1px solid var(--gp-line); padding-block-start: var(--gp-space-4); }
.danger { border-color: var(--gp-danger); }
.danger ion-button { --color: var(--gp-danger); --border-color: var(--gp-danger); }
.actions { --gp-cell-min: 9rem; --gp-grid-gap: var(--gp-space-2); }
.draft-status { font-size: var(--gp-text-s); }
.action { justify-self: start; }
.action, .actions ion-button { margin: 0; max-inline-size: 100%; min-block-size: 2.75rem; }
.action::part(native), .actions ion-button::part(native) { white-space: normal; }
</style>
