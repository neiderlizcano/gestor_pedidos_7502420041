import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import LoginSignature from '../../src/presentation/auth/LoginSignature.vue';
import BottomNavigation from '../../src/presentation/BottomNavigation.vue';

vi.mock('@ionic/vue', () => ({ IonIcon: { render: () => null } }));

describe('componentes de la interfaz adaptable', () => {
  it('renderiza un único pie de autoría con el monograma no interactivo', async () => {
    const markup = await renderToString(createSSRApp(LoginSignature));
    expect(markup.match(/Desarrollado por Neider Lizcano/g)).toHaveLength(1);
    expect(markup).toContain('© 2026 · Todos los derechos reservados');
    expect(markup).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(markup).not.toContain('href');
  });

  it.each([
    ['/pedidos', 'page'], ['/pedidos/42', 'location'],
  ])('mantiene los mismos cuatro enlaces y distingue la sección activa en %s', async (path, current) => {
    const page = defineComponent({ render: () => null });
    const paths = ['/inicio', '/pedidos', '/reportes', '/perfil'];
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [...paths, '/pedidos/:id'].map((route) => ({ path: route, component: page })),
    });
    const app = createSSRApp({ render: () => h(BottomNavigation, { active: '/pedidos' }) }).use(router);
    await router.push(path);
    const markup = await renderToString(app);
    expect(markup.match(/<nav\b/g)).toHaveLength(1);
    expect(markup.match(/<a\b/g)).toHaveLength(4);
    for (const destination of paths) expect(markup).toContain(`href="${destination}"`);
    expect(markup).toContain(`href="/pedidos" aria-current="${current}"`);
  });
});
