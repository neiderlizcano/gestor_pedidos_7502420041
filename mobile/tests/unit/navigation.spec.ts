import { describe, expect, it } from 'vitest';
import {
  hasUsableSession, hasVerifiableExpiry, isSessionExpired, isSessionValidAt,
  type AuthSession, type SessionState,
} from '../../src/domain/model/AuthSession';
import {
  decideNavigation, routeAfterStateChange, safeRedirect, type RouteAccess, type RouteTarget,
} from '../../src/presentation/auth/navigation';

// Vencimiento lejano: una sesión vigente (sin vencimiento comprobable no daría acceso)
const session: AuthSession = { user: { id: 'u1', email: 'u1@test.co' }, expiresAt: 4_102_444_800_000 };
const signedIn: SessionState = { status: 'signedIn', session };
const signedOut: SessionState = { status: 'signedOut' };
const unavailable: SessionState = { status: 'unavailable', reason: 'STORAGE' };
const initializing: SessionState = { status: 'initializing' };

const target = (fullPath: string, access: RouteAccess, query: Record<string, unknown> = {}): RouteTarget => ({
  fullPath,
  access,
  query,
});

describe('decideNavigation', () => {
  it('las rutas públicas se abren con cualquier estado (diagnóstico sin sesión)', () => {
    for (const state of [signedIn, signedOut, unavailable, initializing]) {
      expect(decideNavigation(target('/diagnostico', 'public'), state)).toBe(true);
    }
  });

  it('una ruta privada sin sesión lleva al login recordando el destino', () => {
    expect(decideNavigation(target('/pedidos?x=1', 'private'), signedOut)).toEqual({
      path: '/login',
      query: { redirect: '/pedidos?x=1' },
    });
    expect(decideNavigation(target('/inicio', 'private'), signedOut)).toEqual({ path: '/login' });
  });

  it('una ruta privada con estado no disponible también lleva al login', () => {
    expect(decideNavigation(target('/inicio', 'private'), unavailable)).toEqual({ path: '/login' });
  });

  it('una ruta privada con sesión se abre', () => {
    expect(decideNavigation(target('/inicio', 'private'), signedIn)).toBe(true);
  });

  it('login y registro se abren sin sesión y redirigen con sesión', () => {
    expect(decideNavigation(target('/login', 'guest'), signedOut)).toBe(true);
    expect(decideNavigation(target('/registro', 'guest'), unavailable)).toBe(true);
    expect(decideNavigation(target('/login', 'guest'), signedIn)).toEqual({ path: '/inicio' });
    expect(decideNavigation(target('/login', 'guest', { redirect: '/pedidos' }), signedIn)).toEqual({ path: '/pedidos' });
  });
});

describe('safeRedirect', () => {
  it.each(['/inicio', '/pedidos?x=1', '/acerca#a'])('acepta rutas internas: %s', (path) => {
    expect(safeRedirect(path)).toBe(path);
  });

  it.each([
    'https://malicioso.test',
    '//malicioso.test',
    '/\\malicioso.test',
    'inicio',
    '/login',
    '/registro?redirect=/inicio',
    undefined,
    ['/inicio'],
  ])('rechaza redirecciones externas, bucles o valores no válidos: %s', (value) => {
    expect(safeRedirect(value)).toBeNull();
  });
});

describe('routeAfterStateChange (transiciones de sesión)', () => {
  it('no mueve nada mientras se inicializa ni antes de la primera ruta', () => {
    expect(routeAfterStateChange(target('/inicio', 'private'), initializing)).toBeNull();
    expect(routeAfterStateChange(null, signedOut)).toBeNull();
  });

  it('al iniciar sesión en el login va al destino guardado', () => {
    expect(routeAfterStateChange(target('/login', 'guest', { redirect: '/pedidos' }), signedIn)).toEqual({ path: '/pedidos' });
  });

  it('al cerrar sesión o expirar en una ruta privada va al login', () => {
    expect(routeAfterStateChange(target('/inicio', 'private'), signedOut)).toEqual({ path: '/login' });
    expect(routeAfterStateChange(target('/inicio', 'private'), unavailable)).toEqual({ path: '/login' });
  });

  it('no mueve las rutas públicas ni las que ya corresponden', () => {
    expect(routeAfterStateChange(target('/diagnostico', 'public'), signedOut)).toBeNull();
    expect(routeAfterStateChange(target('/inicio', 'private'), signedIn)).toBeNull();
    expect(routeAfterStateChange(target('/login', 'guest'), signedOut)).toBeNull();
  });
});

describe('sesiones vencidas en la navegación', () => {
  const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);
  const expired: SessionState = { status: 'signedIn', session: { ...session, expiresAt: NOW - 1 } };
  const valid: SessionState = { status: 'signedIn', session: { ...session, expiresAt: NOW + 60_000 } };

  it('una ruta privada exige un token vigente según el reloj', () => {
    expect(decideNavigation(target('/inicio', 'private'), valid, NOW)).toBe(true);
    expect(decideNavigation(target('/inicio', 'private'), expired, NOW)).toEqual({ path: '/login' });
  });

  it('durante la renovación la vista privada no se mueve (oculta su contenido)', () => {
    expect(routeAfterStateChange(target('/inicio', 'private'), { status: 'refreshing' }, NOW)).toBeNull();
  });

  it('una sesión vencida sin cambio de estado no expulsa: se espera a la revalidación', () => {
    expect(routeAfterStateChange(target('/inicio', 'private'), expired, NOW)).toBeNull();
  });

  it('durante el cierre de sesión la vista privada no se mueve (oculta su contenido)', () => {
    expect(routeAfterStateChange(target('/inicio', 'private'), { status: 'signingOut' }, NOW)).toBeNull();
    expect(decideNavigation(target('/inicio', 'private'), { status: 'signingOut' }, NOW)).toEqual({ path: '/login' });
  });
});

describe('vencimiento verificable (null, NaN, Infinity, vencido, vigente)', () => {
  const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);
  const withExpiry = (expiresAt: number | null): AuthSession => ({ ...session, expiresAt });

  it.each([
    ['null (ausente)', null, false],
    ['NaN', Number.NaN, false],
    ['Infinity', Number.POSITIVE_INFINITY, false],
    ['-Infinity', Number.NEGATIVE_INFINITY, false],
    ['vencido', NOW - 1, false],
    ['justo ahora', NOW, false],
    ['vigente', NOW + 1, true],
  ])('%s → utilizable: %s', (_name, expiresAt, usable) => {
    const state: SessionState = { status: 'signedIn', session: withExpiry(expiresAt) };
    expect(isSessionValidAt(withExpiry(expiresAt), NOW)).toBe(usable);
    expect(isSessionExpired(withExpiry(expiresAt), NOW)).toBe(!usable);
    expect(hasUsableSession(state, NOW)).toBe(usable);
    expect(decideNavigation(target('/pedidos', 'private'), state, NOW)).toEqual(
      usable ? true : { path: '/login', query: { redirect: '/pedidos' } },
    );
  });

  it('solo un número finito es un vencimiento comprobable; la ausencia no es "permanente"', () => {
    expect(hasVerifiableExpiry(withExpiry(NOW - 1))).toBe(true);
    for (const value of [null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(hasVerifiableExpiry(withExpiry(value))).toBe(false);
    }
  });

  it('sin vencimiento comprobable no se espera a una revalidación: la vista privada va al login', () => {
    for (const value of [null, Number.NaN, Number.POSITIVE_INFINITY]) {
      const state: SessionState = { status: 'signedIn', session: withExpiry(value) };
      expect(routeAfterStateChange(target('/inicio', 'private'), state, NOW)).toEqual({ path: '/login' });
    }
  });
});
