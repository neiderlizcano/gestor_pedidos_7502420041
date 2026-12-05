<script setup lang="ts">
import { inject } from 'vue';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonPage, IonTitle, IonToolbar } from '@ionic/vue';
import { checkmarkCircle, contrastOutline, moonOutline, sunnyOutline } from 'ionicons/icons';
import { PROFILE_PATH } from '../auth/navigation';
import { APPEARANCE, APPEARANCE_LABELS, type AppearanceMode } from '../theme/appearance';

const appearance = inject(APPEARANCE);
if (!appearance) throw new Error('Falta configurar la apariencia.');
const { mode, saving, saveFailed, setMode } = appearance;

function chooseMode(event: Event, next: AppearanceMode): void {
  const input = event.currentTarget as HTMLInputElement;
  const confirmed = input.closest('fieldset')?.querySelector<HTMLInputElement>(`input[value="${mode.value}"]`);
  if (confirmed) confirmed.checked = true;
  void setMode(next);
}

const options = [
  { value: 'light', icon: sunnyOutline },
  { value: 'dark', icon: moonOutline },
  { value: 'system', description: 'Sigue la apariencia del dispositivo.', icon: contrastOutline },
] as const satisfies readonly { value: AppearanceMode; description?: string; icon: string }[];
</script>

<template>
  <IonPage>
    <IonHeader>
      <IonToolbar color="primary">
        <IonButtons slot="start">
          <IonBackButton :default-href="PROFILE_PATH" text="Volver" aria-label="Volver" />
        </IonButtons>
        <IonTitle size="small">Apariencia</IonTitle>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <main class="gp-layout gp-layout--compact gp-panel theme-panel">
        <h1 id="theme-heading" class="gp-section-title">Tema de la aplicación</h1>
        <fieldset class="theme-options" aria-labelledby="theme-heading" :disabled="saving" :aria-busy="saving">
          <label v-for="option in options" :key="option.value" class="theme-option">
            <input
              class="visually-hidden"
              name="appearance"
              type="radio"
              :value="option.value"
              :checked="mode === option.value"
              @change="chooseMode($event, option.value)"
            >
            <span class="option-content">
              <span class="option-icon"><IonIcon :icon="option.icon" aria-hidden="true" /></span>
              <span class="option-name">
                <strong>{{ APPEARANCE_LABELS[option.value] }}</strong>
                <small v-if="'description' in option">{{ option.description }}</small>
              </span>
              <IonIcon v-if="mode === option.value" class="selected-icon" :icon="checkmarkCircle" aria-hidden="true" />
              <span v-else class="radio-shape" aria-hidden="true" />
            </span>
          </label>
        </fieldset>
        <p v-if="saving" class="visually-hidden" role="status">Guardando apariencia…</p>
        <p v-if="saveFailed" class="gp-muted" role="alert">No se pudo guardar la apariencia. Inténtalo de nuevo.</p>
      </main>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.theme-options { display: grid; gap: var(--gp-space-2); min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.theme-panel h1 { margin: 0 0 var(--gp-space-4); }
.theme-option { cursor: pointer; }
.option-content {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--gp-space-3);
  min-block-size: 3.875rem;
  padding: var(--gp-space-2) var(--gp-space-3);
  color: var(--gp-ink);
  background: var(--gp-surface);
  border: 1px solid var(--gp-line);
  border-radius: var(--gp-radius-m);
}
.theme-option input:checked + .option-content { border-color: var(--gp-accent); background: var(--gp-accent-soft); }
.theme-option input:focus-visible + .option-content { outline: 2px solid var(--gp-accent); outline-offset: 2px; }
.option-name { display: grid; gap: var(--gp-space-1); }
small { color: var(--gp-text-muted); font-size: var(--gp-text-s); }
.option-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: var(--gp-radius-s);
  color: var(--gp-brand);
  background: var(--gp-brand-soft);
  font-size: var(--gp-text-l);
}
.selected-icon { color: var(--gp-accent); font-size: 21px; }
.radio-shape { box-sizing: border-box; width: 21px; height: 21px; border: 1px solid var(--gp-text-muted); border-radius: 50%; }
</style>
