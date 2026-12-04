import { inject, type InjectionKey } from 'vue';
import type { AuthUseCases } from '../application/ports/in/auth-use-cases';
import type { OrderUseCases } from '../application/ports/in/order-use-cases';
import type { PasswordRecoveryUseCases } from '../application/ports/in/password-recovery-use-cases';
import type { ProfileUseCases } from '../application/ports/in/profile-use-cases';
import type { ReportUseCases } from '../application/ports/in/report-use-cases';
import type { UseCases } from '../application/ports/in/use-cases';

export const USE_CASES: InjectionKey<UseCases> = Symbol('use-cases');
export const AUTH_USE_CASES: InjectionKey<AuthUseCases> = Symbol('auth-use-cases');
export const PASSWORD_RECOVERY_USE_CASES: InjectionKey<PasswordRecoveryUseCases> = Symbol('password-recovery-use-cases');
export const PROFILE_USE_CASES: InjectionKey<ProfileUseCases> = Symbol('profile-use-cases');
export const ORDER_USE_CASES: InjectionKey<OrderUseCases> = Symbol('order-use-cases');
export const REPORT_USE_CASES: InjectionKey<ReportUseCases> = Symbol('report-use-cases');

export function useApplication(): UseCases {
  const app = inject(USE_CASES);
  if (!app) throw new Error('Falta configurar los casos de uso.');
  return app;
}

// Lo usarán las pantallas de inicio de sesión (C4-03C)
export function useAuth(): AuthUseCases {
  const auth = inject(AUTH_USE_CASES);
  if (!auth) throw new Error('Falta configurar la autenticación.');
  return auth;
}

// Recuperación de contraseña por código OTP (C4-03D)
export function usePasswordRecovery(): PasswordRecoveryUseCases {
  const recovery = inject(PASSWORD_RECOVERY_USE_CASES);
  if (!recovery) throw new Error('Falta configurar la recuperación de contraseña.');
  return recovery;
}

// Perfil propio sobre la API REST (C4-04A)
export function useProfile(): ProfileUseCases {
  const profile = inject(PROFILE_USE_CASES);
  if (!profile) throw new Error('Falta configurar el perfil.');
  return profile;
}

// Pedidos propios sobre la API REST (C4-05)
export function useOrders(): OrderUseCases {
  const orders = inject(ORDER_USE_CASES);
  if (!orders) throw new Error('Falta configurar los pedidos.');
  return orders;
}

// Reportes de pedidos y del perfil propio (C4-06)
export function useReports(): ReportUseCases {
  const reports = inject(REPORT_USE_CASES);
  if (!reports) throw new Error('Falta configurar los reportes.');
  return reports;
}
