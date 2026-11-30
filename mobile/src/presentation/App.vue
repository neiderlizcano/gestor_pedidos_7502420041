<script setup lang="ts">
import { onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet, useBackButton, useIonRouter } from '@ionic/vue';
import { followSessionChanges } from './auth/route-guard';
import { useAuth } from './context';

const ionRouter = useIonRouter();

// Prioridad -1: el router atiende primero; sin historial la app pasa a segundo plano como en Android
useBackButton(-1, () => {
  if (Capacitor.isNativePlatform() && !ionRouter.canGoBack()) void App.minimizeApp();
});

// Único punto que mueve la vista cuando cambia la sesión (login, logout, expiración)
onUnmounted(followSessionChanges(useRouter(), useAuth()));
</script>

<template>
  <IonApp>
    <IonRouterOutlet />
  </IonApp>
</template>
