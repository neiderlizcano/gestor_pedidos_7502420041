import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '../../src/domain/model/UserProfile';
import ProfileDetails from '../../src/presentation/profile/ProfileDetails.vue';
import ProfileHeader from '../../src/presentation/profile/ProfileHeader.vue';
import { profileInitials } from '../../src/presentation/profile/profile-initials';

vi.mock('@ionic/vue', () => ({ IonIcon: { render: () => null } }));

const PROFILE: UserProfile = {
  id: 'perfil-sintetico',
  nombre: 'Álex de Prueba',
  username: 'perfil_demo',
  email: 'perfil@example.invalid',
};

describe('presentación de «Mi perfil»', () => {
  it.each([
    ['  Álex   de Prueba ', 'perfil_demo', 'ÁP'],
    ['Nerea', 'perfil_demo', 'N'],
    ['A\u0301lex Rivera', 'perfil_demo', 'ÁR'],
    ['', 'nefer_demo', 'N'],
    ['', ' ', ''],
  ])('calcula las iniciales a partir de %j y %j', (nombre, username, initials) => {
    expect(profileInitials({ nombre, username })).toBe(initials);
  });

  it('presenta nombre, username e iniciales del perfil cargado, sin exponer el ID ni el correo en el encabezado', async () => {
    const html = await renderToString(createSSRApp(ProfileHeader, { profile: PROFILE }));
    expect(html).toContain('Mi perfil');
    expect(html).toContain('Sesión activa');
    expect(html).toContain('ÁP');
    expect(html).toContain(PROFILE.nombre);
    expect(html).toContain('@' + PROFILE.username);
    expect(html).not.toContain(PROFILE.email);
    expect(html).not.toContain(PROFILE.id);
  });

  it('mantiene el encabezado disponible cuando la cuenta aún no tiene perfil', async () => {
    const html = await renderToString(createSSRApp(ProfileHeader, { profile: null }));
    expect(html).toContain('Sesión activa');
    expect(html).not.toContain('identity-name');
    expect(html).not.toContain('NL');
  });

  it('relaciona nombre, usuario y correo en una lista semántica de solo lectura', async () => {
    const html = await renderToString(createSSRApp(ProfileDetails, { profile: PROFILE }));
    expect(html).toMatch(/<dl\b/);
    expect(html).toContain('Nombre de usuario');
    expect(html).toContain('Correo electrónico');
    for (const value of [PROFILE.nombre, PROFILE.username, PROFILE.email]) expect(html).toContain(value);
    expect(html).not.toContain(PROFILE.id);
    expect(html).not.toMatch(/<input\b/);
  });
});
