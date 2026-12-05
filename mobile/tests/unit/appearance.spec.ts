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

  it('ignora preferencias desconocidas y aplica el cambio web si el almacenamiento falla', async () => {
    const { browser, classList, stored } = device();
    stored.set(APPEARANCE_KEY, 'invalid');
    expect(createAppearance(browser, { classList }).mode.value).toBe('system');

    const restricted = {
      matchMedia: browser.matchMedia,
      get localStorage(): Storage { throw new Error('Storage unavailable'); },
    };
    const appearance = createAppearance(restricted, { classList });
    expect(appearance.mode.value).toBe('system');
    await expect(appearance.setMode('dark')).resolves.toBeUndefined();
    expect(appearance.mode.value).toBe('dark');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
  });

  it('aplica el tema Android después de recibir confirmación y evita una segunda escritura simultánea', async () => {
    const { browser, classList, stored } = device();
    let confirm!: () => void;
    const save = vi.fn(() => new Promise<void>((resolve) => { confirm = resolve; }));
    const appearance = createAppearance(browser, { classList }, undefined, { initialMode: 'light', save });

    const pending = appearance.setMode('dark');
    expect(appearance.saving.value).toBe(true);
    expect(appearance.mode.value).toBe('light');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', false);
    await appearance.setMode('system');
    expect(save).toHaveBeenCalledExactlyOnceWith('dark');
    confirm();
    await pending;
    expect(appearance.saving.value).toBe(false);
    expect(appearance.mode.value).toBe('dark');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', true);
    expect(stored.size).toBe(0);
  });

  it('conserva el tema anterior y permite reintentar si Android no confirma el guardado', async () => {
    const { browser, classList } = device();
    const save = vi.fn().mockRejectedValueOnce(new Error('Falló escritura')).mockResolvedValueOnce(undefined);
    const appearance = createAppearance(browser, { classList }, undefined, { initialMode: 'light', save });
    await appearance.setMode('dark');
    expect(appearance.mode.value).toBe('light');
    expect(appearance.saving.value).toBe(false);
    expect(appearance.saveFailed.value).toBe(true);
    await appearance.setMode('dark');
    expect(appearance.mode.value).toBe('dark');
    expect(appearance.saveFailed.value).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('usa la preferencia anterior hasta que exista un valor Android y da prioridad a Sistema persistido', () => {
    const { browser, classList, stored } = device();
    const save = vi.fn();
    stored.set(APPEARANCE_KEY, 'dark');
    const legacy = createAppearance(browser, { classList }, undefined, { save });
    expect(legacy.mode.value).toBe('dark');
    expect(save).not.toHaveBeenCalled();
    legacy.dispose();

    const native = createAppearance(browser, { classList }, undefined, { initialMode: 'system', save });
    expect(native.mode.value).toBe('system');
    expect(classList.toggle).toHaveBeenLastCalledWith('ion-palette-dark', false);
  });
});
