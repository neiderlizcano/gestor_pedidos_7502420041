import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { createApp } from 'vue';
import { IonicVue } from '@ionic/vue';
import '@ionic/vue/css/core.css';
import '@ionic/vue/css/normalize.css';
import '@ionic/vue/css/structure.css';
import '@ionic/vue/css/typography.css';
import '@ionic/vue/css/padding.css';
import '@ionic/vue/css/palettes/dark.class.css';
import App from './presentation/App.vue';
import { createAppRouter } from './presentation/router';
import { AUTH_USE_CASES, ORDER_USE_CASES, PASSWORD_RECOVERY_USE_CASES, PROFILE_USE_CASES, REPORT_USE_CASES, USE_CASES } from './presentation/context';
import { useCases } from './bootstrap/container';
import { authUseCases, passwordRecoveryUseCases } from './bootstrap/auth-container';
import { profileUseCases } from './bootstrap/profile-container';
import { orderUseCases } from './bootstrap/order-container';
import { reportUseCases } from './bootstrap/report-container';
import { isAuthError } from './domain/exceptions/AuthError';
import { getAndroidAppearance } from './presentation/theme/android-appearance';
import { APPEARANCE, createAppearance } from './presentation/theme/appearance';
import './presentation/design/tokens.css';
import './presentation/theme/variables.css';
import './presentation/theme/responsive.css';

function syncSystemBars(dark: boolean): void {
  if (Capacitor.isNativePlatform()) {
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
  }
}

async function mountApp(): Promise<void> {
  const persistence = await getAndroidAppearance();
  const appearance = createAppearance(window, document.documentElement, syncSystemBars, persistence);
  const router = createAppRouter(authUseCases);
  const app = createApp(App)
    .provide(APPEARANCE, appearance)
    .provide(USE_CASES, useCases)
    .provide(AUTH_USE_CASES, authUseCases)
    .provide(PASSWORD_RECOVERY_USE_CASES, passwordRecoveryUseCases)
    .provide(PROFILE_USE_CASES, profileUseCases)
    .provide(ORDER_USE_CASES, orderUseCases)
    .provide(REPORT_USE_CASES, reportUseCases)
    .use(IonicVue, { mode: 'md', animated: !window.matchMedia('(prefers-reduced-motion: reduce)').matches })
    .use(router);
  app.onUnmount(appearance.dispose);

  // Recupera la sesión guardada; las guardas esperan a que termine. Solo se registra el código
  void authUseCases.initialize().catch((error: unknown) => {
    console.warn('Sesión no recuperada:', isAuthError(error) ? error.code : 'UNKNOWN');
  });

  // Mientras tanto, index.html muestra un indicador de carga dentro de #app
  await router.isReady();
  app.mount('#app');
}

void mountApp();
