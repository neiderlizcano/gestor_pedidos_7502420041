<script setup lang="ts">
import {
  IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonTitle, IonToolbar,
} from '@ionic/vue';
import { cubeOutline } from 'ionicons/icons';
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton default-href="/diagnostico" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Acerca de</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main class="gp-layout gp-layout--compact">
        <section class="gp-panel about" aria-labelledby="about-heading">
          <div class="app-icon"><IonIcon :icon="cubeOutline" aria-hidden="true" /></div>
          <div>
            <h1 id="about-heading" class="gp-section-title">Gestor de Pedidos</h1>
            <p class="gp-muted">Consulta tus pedidos, sigue su estado y genera reportes de tu cuenta.</p>
          </div>
        </section>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.about { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gp-space-4); }
.about > div:last-child { flex: 1 1 12rem; min-inline-size: 0; }
.about h1 { margin: 0 0 var(--gp-space-1); }
.about p { margin: 0; }
.app-icon {
  display: grid;
  place-items: center;
  inline-size: 3rem;
  block-size: 3rem;
  color: var(--gp-brand);
  background: var(--gp-brand-soft);
  border-radius: var(--gp-radius-s);
  font-size: var(--gp-text-l);
}
</style>
