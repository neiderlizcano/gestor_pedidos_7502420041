import { describe, expect, it, vi } from 'vitest';
import { APPEARANCE_KEY, createAppearance } from '../../src/presentation/theme/appearance';

function device(initialDark = false) {
  let matches = initialDark;
  const listeners = new Set<() => void>();
  const classList = { toggle: vi.fn() } as unknown as DOMTokenList;
  const stored = new Map<string, string>();
  const localStorage: Storage = {
    get length() { return stored.size; },
    clear: () => stored.clear(),
    key: (index) => [...stored.keys()][index] ?? null,
    getItem: (key) => stored.get(key) ?? null,
    removeItem: (key) => void stored.delete(key),
    setItem: (key, value) => void stored.set(key, value),
  };
  const browser = {
    localStorage,
    matchMedia: vi.fn((media: string) => ({
      media,
      get matches() { return matches; },
      addEventListener: (_name: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_name: string, listener: () => void) => listeners.delete(listener),
    } as unknown as MediaQueryList)),
  };
  return {
    browser, classList, stored, listeners,
    setSystemDark(value: boolean) {
      matches = value;
      listeners.forEach((listener) => listener());
    },
  };
}

describe('apariencia local', () => {
  it('usa Sistema por defecto y reacciona a los cambios del dispositivo', () => {
    const { browser, classList, setSystemDark, stored } = device(true);
    const syncSystemBars = vi.fn();
    const appearance = createAppearance(browser, { classList }, syncSystemBars);
    expect(appearance.mode.value).toBe('system');
    expect(browser.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
    expect(syncSystemBars).toHaveBeenLastCalledWith(true);
    setSystemDark(false);
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', false);
    expect(syncSystemBars).toHaveBeenLastCalledWith(false);
    expect(stored.size).toBe(0);
  });

  it('conserva Claro y Oscuro al recrear la app e ignora el sistema en esos modos', () => {
    const { browser, classList, setSystemDark, stored, listeners } = device();
    const first = createAppearance(browser, { classList });
    first.setMode('dark');
    first.dispose();
    expect(listeners.size).toBe(0);

    const second = createAppearance(browser, { classList });
    expect(second.mode.value).toBe('dark');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
    second.setMode('light');
    second.dispose();

    const third = createAppearance(browser, { classList });
    setSystemDark(true);
    expect(third.mode.value).toBe('light');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', false);
    expect([...stored]).toEqual([[APPEARANCE_KEY, 'light']]);

    third.setMode('system');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
    third.dispose();
    expect(createAppearance(browser, { classList }).mode.value).toBe('system');
  });

  it('ignora preferencias desconocidas y aplica el cambio si el almacenamiento falla', () => {
    const { browser, classList, stored } = device();
    stored.set(APPEARANCE_KEY, 'invalid');
    expect(createAppearance(browser, { classList }).mode.value).toBe('system');

    const restricted = {
      matchMedia: browser.matchMedia,
      get localStorage(): Storage { throw new Error('Storage unavailable'); },
    };
    const appearance = createAppearance(restricted, { classList });
    expect(appearance.mode.value).toBe('system');
    expect(() => appearance.setMode('dark')).not.toThrow();
    expect(appearance.mode.value).toBe('dark');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
  });
});
