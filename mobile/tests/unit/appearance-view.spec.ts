import { createSSRApp, shallowRef } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import { APPEARANCE, type AppearanceMode } from '../../src/presentation/theme/appearance';
import AppearanceView from '../../src/presentation/views/AppearanceView.vue';

vi.mock('@ionic/vue', async () => {
  const { defineComponent, h } = await import('vue');
  const container = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return {
    IonBackButton: container, IonButtons: container, IonContent: container, IonHeader: container,
    IonIcon: container, IonPage: container, IonTitle: container, IonToolbar: container,
  };
});

describe('selector de apariencia', () => {
  it.each<AppearanceMode>(['light', 'dark', 'system'])('presenta la preferencia %s con radios nativos', async (mode) => {
    const html = await renderToString(createSSRApp(AppearanceView).provide(APPEARANCE, {
      mode: shallowRef(mode), saving: shallowRef(false), saveFailed: shallowRef(false), setMode: vi.fn(), dispose: vi.fn(),
    }));
    expect(html).toContain('aria-labelledby="theme-heading"');
    expect(html).toContain('Claro');
    expect(html).toContain('Oscuro');
    expect(html).toContain('Sistema');
    expect(html.match(/<input\b[^>]*\bchecked\b[^>]*>/g)).toEqual([
      expect.stringContaining(`value="${mode}"`),
    ]);
  });
});
