<script setup lang="ts">
import { computed } from 'vue';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonSpinner, IonTitle, IonToolbar,
} from '@ionic/vue';
import {
  addOutline, alertCircleOutline, arrowForwardOutline, cubeOutline, idCardOutline, informationCircleOutline,
  logOutOutline, personCircleOutline, pulseOutline, receiptOutline, statsChartOutline,
} from 'ionicons/icons';
import { NEW_ORDER_PATH, ORDERS_PATH, PROFILE_PATH, REPORTS_PATH } from '../auth/navigation';
import { useSignOut } from '../auth/forms';
import { useSessionAccess } from '../auth/session-state';
import { useAuth } from '../context';

const auth = useAuth();
const { state: session, usable, signingOut: closing } = useSessionAccess(auth);
const { signingOut, errorMessage, signOut } = useSignOut(auth);

const email = computed(() =>
  usable.value && session.value.status === 'signedIn' ? session.value.session.user.email : null,
);

const shortcuts = [
  { path: ORDERS_PATH, title: 'Mis pedidos', description: 'Consulta y actualiza tus pedidos.', icon: receiptOutline },
  { path: REPORTS_PATH, title: 'Reportes', description: 'Filtra pedidos y consulta tu perfil.', icon: statsChartOutline },
  { path: PROFILE_PATH, title: 'Mi perfil', description: 'Gestiona tus datos y la apariencia.', icon: idCardOutline },
] as const;
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonTitle size="small">Gestor de Pedidos</IonTitle>
        <IonButtons slot="end">
          <IonButton router-link="/acerca" aria-label="Acerca de la aplicación">
            <IonIcon slot="icon-only" :icon="informationCircleOutline" aria-hidden="true" />
          </IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main v-if="!usable" class="gp-layout verifying" aria-busy="true">
        <IonSpinner name="crescent" aria-hidden="true" />
        <p role="status" aria-live="polite">{{ closing ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}</p>
      </main>
      <main v-else class="gp-layout gp-layout--wide">
        <section class="home-hero" aria-labelledby="home-title">
          <div>
            <h1 id="home-title">Gestiona tus pedidos</h1>
            <p>Registra un pedido y consulta su recorrido desde un solo lugar.</p>
            <IonButton color="secondary" :router-link="NEW_ORDER_PATH">
              <IonIcon slot="start" :icon="addOutline" aria-hidden="true" />
              Nuevo pedido
            </IonButton>
          </div>
          <IonIcon class="hero-icon" :icon="cubeOutline" aria-hidden="true" />
        </section>

        <section aria-labelledby="access-title">
          <h2 id="access-title" class="gp-section-title">Accesos rápidos</h2>
          <div class="gp-grid shortcuts">
            <RouterLink v-for="item in shortcuts" :key="item.path" :to="item.path" class="gp-panel shortcut">
              <span class="shortcut-icon"><IonIcon :icon="item.icon" aria-hidden="true" /></span>
              <span class="shortcut-label">
                <strong>{{ item.title }}</strong>
                <span>{{ item.description }}</span>
              </span>
              <IonIcon class="shortcut-arrow" :icon="arrowForwardOutline" aria-hidden="true" />
            </RouterLink>
          </div>
        </section>

        <section class="gp-panel account" aria-labelledby="account-title">
          <div class="account-details">
            <IonIcon :icon="personCircleOutline" aria-hidden="true" />
            <div>
              <h2 id="account-title">Tu cuenta</h2>
              <p>{{ email ?? 'Sesión iniciada' }}</p>
            </div>
          </div>
          <div class="account-actions">
            <IonButton fill="clear" router-link="/diagnostico">
              <IonIcon slot="start" :icon="pulseOutline" aria-hidden="true" />
              Estado del servidor
            </IonButton>
            <IonButton fill="outline" color="danger" :disabled="signingOut" @click="signOut">
              <IonSpinner v-if="signingOut" slot="start" name="crescent" aria-hidden="true" />
              <IonIcon v-else slot="start" :icon="logOutOutline" aria-hidden="true" />
              {{ signingOut ? 'Cerrando sesión…' : 'Cerrar sesión' }}
            </IonButton>
          </div>
          <div v-if="errorMessage" class="app-banner app-banner--error" role="alert">
            <IonIcon :icon="alertCircleOutline" aria-hidden="true" />
            <p>{{ errorMessage }}</p>
          </div>
        </section>
        <p class="visually-hidden" role="status" aria-live="polite">{{ signingOut ? 'Cerrando sesión…' : '' }}</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.verifying { display: grid; justify-items: center; gap: var(--gp-space-3); padding-top: var(--gp-space-6); color: var(--gp-text-muted); }
.home-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gp-space-4);
  padding: clamp(1.1rem, 4vw, 3rem);
  border-radius: var(--gp-radius-m);
  background: var(--gp-toolbar);
  color: var(--gp-on-toolbar);
}
.home-hero h1 { margin: 0; font-size: clamp(1.6rem, 4vw, 2.7rem); font-weight: 750; line-height: 1.12; }
.home-hero p { max-width: 45ch; margin: var(--gp-space-2) 0 var(--gp-space-4); color: #e0edfa; line-height: 1.45; }
.home-hero ion-button { margin: 0; }
.hero-icon { display: none; color: #b8d2e9; }
@media (min-width: 38rem) {
  .hero-icon { display: block; flex: none; font-size: clamp(4rem, 10vw, 8rem); }
}
.shortcuts { --gp-cell-min: 15rem; }
.shortcut {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--gp-space-3);
  color: var(--gp-ink);
  text-decoration: none;
  transition: border-color var(--gp-motion), background var(--gp-motion);
}
.shortcut:hover, .shortcut:active { border-color: var(--gp-accent); }
.shortcut-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: var(--gp-radius-s);
  color: var(--gp-accent);
  background: var(--gp-accent-soft);
  font-size: var(--gp-text-l);
}
.shortcut-label { display: grid; gap: var(--gp-space-1); }
.shortcut-label span { color: var(--gp-text-muted); font-size: var(--gp-text-s); line-height: 1.35; }
.shortcut-arrow { color: var(--gp-brand); }
.account {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--gp-space-3);
  margin-top: var(--gp-space-5);
}
.account-details { display: flex; align-items: center; gap: var(--gp-space-3); min-width: 0; color: var(--gp-ink); }
.account-details ion-icon { flex: none; font-size: 1.7rem; color: var(--gp-brand); }
.account h2 { margin: 0; font-size: var(--gp-text-m); font-weight: 700; }
.account p { margin: var(--gp-space-1) 0 0; color: var(--gp-text-muted); }
.account-actions { display: flex; flex-wrap: wrap; gap: var(--gp-space-2); }
.account-actions ion-button { margin: 0; }
.account .app-banner { flex-basis: 100%; margin: 0; }
ion-button[color='danger'] { --color: var(--app-danger-text); --border-color: var(--app-danger-text); }
</style>
