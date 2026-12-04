import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { Router } from 'vue-router';
import type { AuthUseCases } from '../application/ports/in/auth-use-cases';
import { HOME_PATH, LOGIN_PATH, PROFILE_PATH, RECOVER_PATH, REGISTER_PATH } from './auth/navigation';
import { installAuthGuard } from './auth/route-guard';

const HomeView = () => import('./views/HomeView.vue');
const LoginView = () => import('./views/LoginView.vue');
const RegisterView = () => import('./views/RegisterView.vue');
const RecoverPasswordView = () => import('./views/RecoverPasswordView.vue');
const ProfileView = () => import('./views/ProfileView.vue');
const HealthView = () => import('./views/HealthView.vue');
const AboutView = () => import('./views/AboutView.vue');

export function createAppRouter(auth: AuthUseCases): Router {
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/', redirect: HOME_PATH },
      { path: HOME_PATH, component: HomeView, meta: { access: 'private' } },
      // Perfil propio (API REST); solo con sesión
      { path: PROFILE_PATH, component: ProfileView, meta: { access: 'private' } },
      { path: LOGIN_PATH, component: LoginView, meta: { access: 'guest' } },
      { path: REGISTER_PATH, component: RegisterView, meta: { access: 'guest' } },
      // Recuperación de contraseña: una sola ruta con pasos internos; nunca concede acceso
      { path: RECOVER_PATH, component: RecoverPasswordView, meta: { access: 'guest' } },
      // El diagnóstico no depende de la sesión
      { path: '/diagnostico', component: HealthView, meta: { access: 'public' } },
      { path: '/acerca', component: AboutView, meta: { access: 'public' } },
      { path: '/:pathMatch(.*)*', redirect: HOME_PATH },
    ],
  });
  installAuthGuard(router, auth);
  return router;
}
