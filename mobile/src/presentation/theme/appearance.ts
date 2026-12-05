import { readonly, shallowRef, type InjectionKey, type Ref } from 'vue';

export const APPEARANCE_KEY = 'gestor-pedidos.appearance';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

export type AppearanceMode = 'light' | 'dark' | 'system';
export const APPEARANCE_LABELS: Record<AppearanceMode, string> = {
  light: 'Claro',
  dark: 'Oscuro',
  system: 'Sistema',
};

export interface Appearance {
  readonly mode: Readonly<Ref<AppearanceMode>>;
  setMode(mode: AppearanceMode): void;
  dispose(): void;
}

export const APPEARANCE: InjectionKey<Appearance> = Symbol('appearance');

/** La preferencia pertenece al dispositivo y no usa el almacenamiento de la sesión. */
export function createAppearance(
  browser: Pick<Window, 'localStorage' | 'matchMedia'>,
  root: Pick<HTMLElement, 'classList'>,
  syncSystemBars?: (dark: boolean) => void,
): Appearance {
  let saved: string | null = null;
  try {
    saved = browser.localStorage.getItem(APPEARANCE_KEY);
  } catch {
    // El tema sigue funcionando durante la ejecución con el almacenamiento deshabilitado.
  }
  const mode = shallowRef<AppearanceMode>(saved === 'light' || saved === 'dark' ? saved : 'system');
  const system = browser.matchMedia(SYSTEM_DARK);

  function applyTheme(): void {
    const dark = mode.value === 'dark' || (mode.value === 'system' && system.matches);
    root.classList.toggle('ion-palette-dark', dark);
    syncSystemBars?.(dark);
  }

  function followSystem(): void {
    if (mode.value === 'system') applyTheme();
  }

  system.addEventListener('change', followSystem);
  applyTheme();

  return {
    mode: readonly(mode),
    setMode(next) {
      mode.value = next;
      applyTheme();
      try {
        browser.localStorage.setItem(APPEARANCE_KEY, next);
      } catch {
        // La selección ya está aplicada aunque no se pueda conservar al reiniciar.
      }
    },
    dispose: () => system.removeEventListener('change', followSystem),
  };
}
