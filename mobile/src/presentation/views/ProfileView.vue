<script setup lang="ts">
import { computed, onScopeDispose, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  IonAlert, IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle,
  IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonPage, IonRefresher, IonRefresherContent,
  IonSpinner, IonTitle, IonToolbar, onIonViewDidLeave, onIonViewWillEnter, type RefresherCustomEvent,
} from '@ionic/vue';
import {
  alertCircleOutline, checkmarkCircleOutline, contrastOutline, createOutline, personAddOutline, refreshOutline, trashOutline,
} from 'ionicons/icons';
import { APPEARANCE_PATH, HOME_PATH, LOGIN_PATH } from '../auth/navigation';
import { setNotice } from '../auth/notices';
import { useSessionAccess } from '../auth/session-state';
import { useAuth, useProfile } from '../context';
import { ACCOUNT_DELETED_LOCAL_SESSION_FAILED_NOTICE, ACCOUNT_DELETED_NOTICE } from '../profile/profile-messages';
import { useProfileViewModel } from '../profile/profile-view-model';

const router = useRouter();
// Sin sesión vigente no se muestra ni se pide nada privado
const auth = useAuth();
const { usable, signingOut } = useSessionAccess(auth);
const {
  status, profile, editing, creating, username, nombre, visibleErrors, busy, errorMessage, successMessage, uncertain,
  canWrite, confirmingDelete, load, startEdit, cancelEdit, touch, save, requestDelete, cancelDelete, confirmDelete, reset,
} = useProfileViewModel(useProfile());

let active = false;
let disposed = false;
onScopeDispose(() => { disposed = true; });
onIonViewWillEnter(() => {
  active = true;
  if (usable.value) void load();
});
// Salir de la pantalla abandona lo pendiente y borra los datos de la memoria de la vista
onIonViewDidLeave(() => {
  active = false;
  reset();
});
// La sesión pudo confirmarse después de entrar (arranque o renovación)
watch(usable, (now) => {
  if (now && active && status.value === 'loading' && busy.value === null) void load();
});

const busyLabel = computed(() => {
  switch (busy.value) {
    case 'load':
      return 'Cargando tu perfil…';
    case 'create':
      return 'Creando perfil…';
    case 'update':
      return 'Guardando cambios…';
    case 'delete':
      return 'Eliminando cuenta…';
    default:
      return '';
  }
});

async function refresh(event: RefresherCustomEvent): Promise<void> {
  await load();
  await event.target.complete();
}

async function deleteAccount(): Promise<void> {
  const result = await confirmDelete();
  if (!result) return;
  // El cierre puede desmontar la página antes de que llegue la confirmación. La guarda ya navega.
  if (disposed && auth.state.status !== 'signedOut' && auth.state.status !== 'unavailable') return;
  setNotice(result.localSessionClosed ? ACCOUNT_DELETED_NOTICE : ACCOUNT_DELETED_LOCAL_SESSION_FAILED_NOTICE);
  if (!disposed) await router.replace(LOGIN_PATH);
}

const deleteButtons = [
  { text: 'Cancelar', role: 'cancel' },
  { text: 'Eliminar cuenta', role: 'destructive', handler: () => void deleteAccount() },
];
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
          <IonButton :disabled="!usable || busy !== null" aria-label="Actualizar perfil" @click="load">
            <IonIcon slot="icon-only" :icon="refreshOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonRefresher slot="fixed" :disabled="!usable || busy !== null" @ion-refresh="refresh">
        <IonRefresherContent />
      </IonRefresher>

      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>

      <main v-else class="gp-layout" :aria-busy="busy !== null">
        <p class="visually-hidden" role="status" aria-live="polite">{{ busyLabel }}</p>

        <div v-if="successMessage" class="app-banner app-banner--info" role="status">
          <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
          <p>{{ successMessage }}</p>
        </div>
        <div v-if="errorMessage" :class="['app-banner', uncertain ? 'app-banner--warning' : 'app-banner--error']" role="alert">
          <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
          <p>{{ errorMessage }}</p>
        </div>

        <!-- Primera consulta -->
        <div v-if="status === 'loading'" class="verifying">
          <IonSpinner name="crescent" aria-hidden="true" />
          <p>Cargando tu perfil…</p>
        </div>

        <IonCard v-else-if="status === 'loadError'" class="profile-card">
          <IonCardContent>
            <p>No se pudo cargar tu perfil.</p>
            <IonButton expand="block" :disabled="busy !== null" @click="load">
              <IonSpinner v-if="busy === 'load'" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="refreshOutline" aria-hidden="true" />
              Reintentar
            </IonButton>
          </IonCardContent>
        </IonCard>

        <template v-else>
          <!-- Formulario de creación o edición -->
          <IonCard v-if="editing" class="profile-card">
            <IonCardHeader>
              <IonCardTitle>{{ creating ? 'Crear perfil' : 'Editar perfil' }}</IonCardTitle>
              <IonCardSubtitle v-if="creating">Completa tus datos para crear tu perfil.</IonCardSubtitle>
            </IonCardHeader>
            <IonCardContent>
              <form novalidate @submit.prevent="save">
                <IonInput
                  v-model="username"
                  label="Nombre de usuario"
                  label-placement="stacked"
                  fill="outline"
                  autocomplete="username"
                  autocapitalize="off"
                  :class="{ 'ion-invalid': visibleErrors.username, 'ion-touched': visibleErrors.username }"
                  :error-text="visibleErrors.username ?? undefined"
                  :disabled="busy !== null"
                  required
                  @ion-blur="touch('username')"
                />
                <IonInput
                  v-model="nombre"
                  label="Nombre"
                  label-placement="stacked"
                  fill="outline"
                  autocomplete="name"
                  :class="{ 'ion-invalid': visibleErrors.nombre, 'ion-touched': visibleErrors.nombre }"
                  :error-text="visibleErrors.nombre ?? undefined"
                  :disabled="busy !== null"
                  required
                  @ion-blur="touch('nombre')"
                />
                <p class="hint">El correo y el identificador de la cuenta no se pueden modificar.</p>
                <div class="gp-grid actions">
                  <IonButton type="submit" expand="block" :disabled="!canWrite">
                    <IonSpinner v-if="busy === 'create' || busy === 'update'" slot="start" name="crescent" aria-hidden="true" />
                    {{ busy === 'create' ? 'Creando…' : busy === 'update' ? 'Guardando…' : creating ? 'Crear perfil' : 'Guardar cambios' }}
                  </IonButton>
                  <IonButton expand="block" fill="clear" :disabled="busy !== null" @click="cancelEdit">Cancelar</IonButton>
                </div>
              </form>
            </IonCardContent>
          </IonCard>

          <!-- Cuenta sin perfil -->
          <IonCard v-else-if="status === 'missing'" class="profile-card">
            <IonCardHeader>
              <IonCardTitle>Aún no tienes perfil</IonCardTitle>
              <IonCardSubtitle>Tu cuenta existe, pero todavía no tiene datos de perfil.</IonCardSubtitle>
            </IonCardHeader>
            <IonCardContent>
              <IonButton expand="block" :disabled="!canWrite" @click="startEdit">
                <IonIcon slot="start" :icon="personAddOutline" aria-hidden="true" />
                Crear perfil
              </IonButton>
            </IonCardContent>
          </IonCard>

          <!-- Consulta del perfil -->
          <IonCard v-else-if="profile" class="profile-card">
            <IonCardHeader>
              <IonCardSubtitle>Tus datos</IonCardSubtitle>
              <IonCardTitle class="name">{{ profile.nombre }}</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              <IonList lines="full" class="data">
                <IonItem>
                  <IonLabel>
                    <p>Nombre de usuario</p>
                    <h2>{{ profile.username }}</h2>
                  </IonLabel>
                </IonItem>
                <IonItem>
                  <IonLabel>
                    <p>Correo electrónico</p>
                    <h2>{{ profile.email }}</h2>
                  </IonLabel>
                </IonItem>
              </IonList>
              <IonButton expand="block" :disabled="!canWrite" @click="startEdit">
                <IonIcon slot="start" :icon="createOutline" aria-hidden="true" />
                Editar perfil
              </IonButton>
            </IonCardContent>
          </IonCard>

          <!-- Zona de eliminación: la cuenta completa, no solo el perfil -->
          <IonCard v-if="!editing" class="profile-card danger-zone">
            <IonCardHeader>
              <IonCardTitle>Eliminar cuenta</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              <p>Se eliminarán tu cuenta, tu perfil y todos tus pedidos. Esta acción no se puede deshacer.</p>
              <IonButton expand="block" fill="outline" color="danger" :disabled="!canWrite" @click="requestDelete">
                <IonSpinner v-if="busy === 'delete'" slot="start" name="crescent" aria-hidden="true" />
                <IonIcon v-else slot="start" :icon="trashOutline" aria-hidden="true" />
                {{ busy === 'delete' ? 'Eliminando cuenta…' : 'Eliminar mi cuenta' }}
              </IonButton>
            </IonCardContent>
          </IonCard>
        </template>

        <IonCard v-if="!editing" class="profile-card">
          <IonItem :router-link="APPEARANCE_PATH" lines="none" detail>
            <IonIcon slot="start" :icon="contrastOutline" aria-hidden="true" />
            <IonLabel>Apariencia</IonLabel>
          </IonItem>
        </IonCard>
      </main>

      <IonAlert
        :is-open="confirmingDelete"
        header="¿Eliminar tu cuenta?"
        message="Se eliminarán tu cuenta, tu perfil y todos tus pedidos. Esta acción no se puede deshacer."
        :buttons="deleteButtons"
        @did-dismiss="cancelDelete"
      />
    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding-top: 64px;
  color: var(--app-text-muted);
}
.profile-card {
  margin: 0 0 16px;
  border-radius: 12px;
}
.profile-card form {
  display: grid;
  gap: 16px;
}
.name {
  color: var(--app-text);
  overflow-wrap: anywhere;
}
.data {
  margin-bottom: 16px;
}
.data h2 {
  overflow-wrap: anywhere;
}
.data ion-label { white-space: normal; }
.hint {
  margin: 0;
  color: var(--app-text-muted);
  font-size: 0.875rem;
}
.actions {
  --gp-grid-gap: var(--gp-space-2);
}
.danger-zone p {
  margin-top: 0;
  color: var(--app-text);
}
/* El rojo de Ionic no alcanza 4.5:1 en texto: se usa el tono oscuro de la app */
ion-button[color='danger'] {
  --color: var(--app-danger-text);
  --border-color: var(--app-danger-text);
}
</style>
