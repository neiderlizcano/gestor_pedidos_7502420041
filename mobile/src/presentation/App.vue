<script setup lang="ts">
import { computed, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet, IonSpinner, useBackButton, useIonRouter, useKeyboard } from '@ionic/vue';
import BottomNavigation from './BottomNavigation.vue';
import { useAndroidKeyboardResize, visibleBottomDestination } from './bottom-navigation';
import { followSessionChanges } from './auth/route-guard';
import { useSessionAccess } from './auth/session-state';
import { useSessionViewEpoch } from './auth/session-view-epoch';
import { useAuth } from './context';

const ionRouter = useIonRouter();
const auth = useAuth();
const route = useRoute();
const { state, usable, signingOut } = useSessionAccess(auth);
const viewEpoch = useSessionViewEpoch(state);
const { isOpen: keyboardOpen, unregister: stopKeyboard } = useKeyboard();
onUnmounted(stopKeyboard);
const androidKeyboard = Capacitor.getPlatform() === 'android'
  ? useAndroidKeyboardResize(window, () => Boolean(document.activeElement?.matches('input, textarea, [contenteditable="true"]')))
  : null;
const activeDestination = computed(() => visibleBottomDestination(
  route, usable.value, keyboardOpen.value || androidKeyboard?.value === true,
));
const mountOutlet = computed(() => route.meta.access !== 'private' ||
  state.value.status === 'signedIn' || state.value.status === 'refreshing');

// Prioridad -1: el router atiende primero; sin historial la app pasa a segundo plano como en Android
useBackButton(-1, () => {
  if (Capacitor.isNativePlatform() && !ionRouter.canGoBack()) void App.minimizeApp();
});

// Único punto que mueve la vista cuando cambia la sesión (login, logout, expiración)
onUnmounted(followSessionChanges(useRouter(), auth));
</script>

<template>
  <IonApp>
    <div class="app-viewport" :class="{ 'with-navigation': activeDestination }">
      <IonRouterOutlet v-if="mountOutlet" :key="viewEpoch" />
      <div v-else class="session-status" role="status">
        <IonSpinner name="crescent" aria-hidden="true" />
        {{ signingOut ? 'Cerrando sesión…' : 'Verificando tu sesión…' }}
      </div>
    </div>
    <BottomNavigation v-if="activeDestination" :active="activeDestination" />
  </IonApp>
</template>

<style scoped>
.app-viewport { position: relative; flex: 1; min-height: 0; }
.with-navigation { --gp-content-safe-bottom: 0px; }
.session-status {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: var(--gp-space-3);
  height: 100%;
  color: var(--gp-text-muted);
}
</style>
