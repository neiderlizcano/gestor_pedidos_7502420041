<script setup lang="ts">
import { computed } from 'vue';
import {
  IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle, IonContent,
  IonHeader, IonIcon, IonItem, IonLabel, IonList, IonPage, IonSpinner, IonTitle, IonToolbar,
} from '@ionic/vue';
import {
  alertCircleOutline, idCardOutline, informationCircleOutline, logOutOutline, personCircleOutline, pulseOutline,
  receiptOutline, statsChartOutline,
} from 'ionicons/icons';
import { ORDERS_PATH, PROFILE_PATH, REPORTS_PATH } from '../auth/navigation';
import { useSignOut } from '../auth/forms';
import { useSessionAccess } from '../auth/session-state';
import { useAuth } from '../context';

const auth = useAuth();
// El contenido privado solo se muestra con una sesión vigente; al cerrar sesión se oculta al instante
const { state: session, usable, signingOut: closing } = useSessionAccess(auth);
const { signingOut, errorMessage, signOut } = useSignOut(auth);

const email = computed(() =>
  usable.value && session.value.status === 'signedIn' ? session.value.session.user.email : null,
);
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonTitle>Gestor de Pedidos</IonTitle>
        <IonButtons slot="end">
          <IonButton router-link="/acerca" aria-label="Acerca de la aplicación">
            <IonIcon slot="icon-only" :icon="informationCircleOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <!-- Token vencido, renovación o cierre en curso: no se muestra nada privado -->
      <main v-if="!usable" class="home verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ closing ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>
      <main v-else class="home">
        <h1 class="welcome">Hola</h1>
        <p class="lead">Registra y consulta tus pedidos, y mantén al día tu perfil.</p>

        <IonCard>
          <IonCardHeader>
            <IonCardSubtitle class="subtitle">Tu cuenta</IonCardSubtitle>
            <IonCardTitle class="account">
              <IonIcon :icon="personCircleOutline" aria-hidden="true" />
              <span>{{ email ?? 'Sesión iniciada' }}</span>
            </IonCardTitle>
          </IonCardHeader>
          <IonCardContent>
            <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
              <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
              <p>{{ errorMessage }}</p>
            </div>
            <IonButton expand="block" fill="outline" color="danger" :disabled="signingOut" @click="signOut">
              <IonSpinner v-if="signingOut" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="logOutOutline" aria-hidden="true" />
              {{ signingOut ? 'Cerrando sesión…' : 'Cerrar sesión' }}
            </IonButton>
          </IonCardContent>
        </IonCard>

        <IonList inset aria-label="Herramientas">
          <IonItem :router-link="ORDERS_PATH" detail>
            <IonIcon slot="start" :icon="receiptOutline" aria-hidden="true" />
            <IonLabel>Mis pedidos</IonLabel>
          </IonItem>
          <IonItem :router-link="REPORTS_PATH" detail>
            <IonIcon slot="start" :icon="statsChartOutline" aria-hidden="true" />
            <IonLabel>Reportes</IonLabel>
          </IonItem>
          <IonItem :router-link="PROFILE_PATH" detail>
            <IonIcon slot="start" :icon="idCardOutline" aria-hidden="true" />
            <IonLabel>Mi perfil</IonLabel>
          </IonItem>
          <IonItem router-link="/diagnostico" detail>
            <IonIcon slot="start" :icon="pulseOutline" aria-hidden="true" />
            <IonLabel>Estado del servidor</IonLabel>
          </IonItem>
        </IonList>

        <p class="visually-hidden" role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : '' }}</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.home {
  max-width: 720px;
  margin: 0 auto;
}
.verifying {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding-top: 64px;
  color: var(--app-text-muted);
}
.welcome {
  margin: 8px 0 4px;
  font-weight: 700;
  color: var(--app-text);
}
.lead {
  margin-top: 0;
  color: var(--app-text);
}
.subtitle {
  color: var(--app-text-muted);
}
.account {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--app-text);
  font-size: 1.125rem;
  overflow-wrap: anywhere;
}
/* El rojo de Ionic no alcanza 4.5:1 en texto: se usa el tono oscuro de la app */
ion-button[color='danger'] {
  --color: var(--app-danger-text);
  --border-color: var(--app-danger-text);
}
</style>
