import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { Router, RouterHistory } from 'vue-router';
import type { AuthUseCases } from '../application/ports/in/auth-use-cases';
import {
  APPEARANCE_PATH, HOME_PATH, LOGIN_PATH, NEW_ORDER_PATH, ORDERS_PATH, PROFILE_PATH, RECOVER_PATH, REGISTER_PATH, REPORTS_PATH,
  REPORT_LOCATION_PATH, REPORT_PROFILE_EMAIL_PATH, REPORT_PROFILE_NAME_PATH, REPORT_STATE_DATES_PATH,
} from './auth/navigation';
import { installAuthGuard } from './auth/route-guard';

const HomeView = () => import('./views/HomeView.vue');
const LoginView = () => import('./views/LoginView.vue');
const RegisterView = () => import('./views/RegisterView.vue');
const RecoverPasswordView = () => import('./views/RecoverPasswordView.vue');
const ProfileView = () => import('./views/ProfileView.vue');
const AppearanceView = () => import('./views/AppearanceView.vue');
const OrdersView = () => import('./views/OrdersView.vue');
const OrderDetailView = () => import('./views/OrderDetailView.vue');
const OrderFormView = () => import('./views/OrderFormView.vue');
const ReportsView = () => import('./views/ReportsView.vue');
const StateDatesReportView = () => import('./views/StateDatesReportView.vue');
const LocationReportView = () => import('./views/LocationReportView.vue');
const ProfileNameReportView = () => import('./views/ProfileNameReportView.vue');
const ProfileEmailReportView = () => import('./views/ProfileEmailReportView.vue');
const HealthView = () => import('./views/HealthView.vue');
const AboutView = () => import('./views/AboutView.vue');

export function createAppRouter(auth: AuthUseCases, history: RouterHistory = createWebHistory()): Router {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: HOME_PATH },
      { path: HOME_PATH, component: HomeView, meta: { access: 'private', bottomDestination: HOME_PATH } },
      // Perfil propio (API REST); solo con sesión
      { path: PROFILE_PATH, component: ProfileView, meta: { access: 'private', bottomDestination: PROFILE_PATH } },
      { path: APPEARANCE_PATH, component: AppearanceView, meta: { access: 'private', bottomDestination: PROFILE_PATH } },
      // Pedidos propios (API REST); solo con sesión. «nuevo» va antes que el detalle por id
      { path: ORDERS_PATH, component: OrdersView, meta: { access: 'private', bottomDestination: ORDERS_PATH } },
      { path: NEW_ORDER_PATH, component: OrderFormView, meta: { access: 'private', hideBottomNavigation: true } },
      { path: `${ORDERS_PATH}/:id`, component: OrderDetailView, meta: { access: 'private', bottomDestination: ORDERS_PATH } },
      { path: `${ORDERS_PATH}/:id/editar`, component: OrderFormView, meta: { access: 'private', hideBottomNavigation: true } },
      // Reportes de pedidos y del perfil propio (C4-06); solo con sesión
      { path: REPORTS_PATH, component: ReportsView, meta: { access: 'private', bottomDestination: REPORTS_PATH } },
      { path: REPORT_STATE_DATES_PATH, component: StateDatesReportView, meta: { access: 'private', bottomDestination: REPORTS_PATH } },
      { path: REPORT_LOCATION_PATH, component: LocationReportView, meta: { access: 'private', bottomDestination: REPORTS_PATH } },
      { path: REPORT_PROFILE_NAME_PATH, component: ProfileNameReportView, meta: { access: 'private', bottomDestination: REPORTS_PATH } },
      { path: REPORT_PROFILE_EMAIL_PATH, component: ProfileEmailReportView, meta: { access: 'private', bottomDestination: REPORTS_PATH } },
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
