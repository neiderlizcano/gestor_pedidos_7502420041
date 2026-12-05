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
  readonly saving: Readonly<Ref<boolean>>;
  readonly saveFailed: Readonly<Ref<boolean>>;
  setMode(mode: AppearanceMode): Promise<void>;
  dispose(): void;
}

export interface AppearancePersistence {
  // Si Android aún no tiene un valor propio, se conserva la preferencia anterior del WebView.
  readonly initialMode?: AppearanceMode;
  save(mode: AppearanceMode): Promise<void>;
}

export const APPEARANCE: InjectionKey<Appearance> = Symbol('appearance');

/** La preferencia pertenece al dispositivo y no usa el almacenamiento de la sesión. */
export function createAppearance(
  browser: Pick<Window, 'localStorage' | 'matchMedia'>,
  root: Pick<HTMLElement, 'classList'>,
  syncSystemBars?: (dark: boolean) => void,
  persistence?: AppearancePersistence,
): Appearance {
  let saved: string | null = persistence?.initialMode ?? null;
  if (saved === null) {
    try {
      saved = browser.localStorage.getItem(APPEARANCE_KEY);
    } catch {
      // El tema sigue funcionando durante la ejecución con el almacenamiento deshabilitado.
    }
  }
  const mode = shallowRef<AppearanceMode>(saved === 'light' || saved === 'dark' ? saved : 'system');
  const saving = shallowRef(false);
  const saveFailed = shallowRef(false);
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
    saving: readonly(saving),
    saveFailed: readonly(saveFailed),
    async setMode(next) {
      if (saving.value) return;
      saveFailed.value = false;
      if (persistence) {
        saving.value = true;
        try {
          await persistence.save(next);
        } catch {
          saveFailed.value = true;
          return;
        } finally {
          saving.value = false;
        }
      } else {
        try {
          browser.localStorage.setItem(APPEARANCE_KEY, next);
        } catch {
          // En la web se mantiene el cambio para la visita actual.
        }
      }
      mode.value = next;
      applyTheme();
    },
    dispose: () => system.removeEventListener('change', followSystem),
  };
}
