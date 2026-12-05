import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppearanceMode, AppearancePersistence } from './appearance';

const preferences = registerPlugin<{
  read(): Promise<{ mode?: AppearanceMode }>;
  save(options: { mode: AppearanceMode }): Promise<void>;
}>('AppearancePreferences');

export async function getAndroidAppearance(): Promise<AppearancePersistence | undefined> {
  if (Capacitor.getPlatform() !== 'android') return undefined;

  const restored = await preferences.read().catch(() => undefined);
  return {
    initialMode: restored?.mode,
    save: (mode) => preferences.save({ mode }),
  };
}
