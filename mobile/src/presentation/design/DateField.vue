<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { IonButton, IonDatetime, IonIcon, IonModal } from '@ionic/vue';
import { calendarOutline, closeCircle } from 'ionicons/icons';
import { isIsoDate } from '../../domain/model/order-rules';
import { formatDate } from '../orders/order-messages';

/**
 * Campo de fecha (AAAA-MM-DD) con calendario en un modal. Reutilizable: límites min/max,
 * opción de borrar y mensaje de error accesible.
 */
const props = withDefaults(defineProps<{
  label: string;
  modelValue: string | null;
  min?: string | null;
  max?: string | null;
  clearable?: boolean;
  placeholder?: string;
  error?: string | null;
  disabled?: boolean;
}>(), { min: null, max: null, clearable: false, placeholder: 'Seleccionar fecha', error: null, disabled: false });

const emit = defineEmits<{ 'update:modelValue': [value: string | null]; dismiss: [] }>();

const id = useId();
const open = ref(false);
const valid = (value: string | null | undefined): string | undefined => (value && isIsoDate(value) ? value : undefined);
const shown = computed(() => (props.modelValue && isIsoDate(props.modelValue) ? formatDate(props.modelValue) : props.placeholder));

function pick(value: string | string[] | null | undefined): void {
  // IonDatetime puede incluir la hora: el contrato solo usa la fecha
  if (typeof value === 'string') emit('update:modelValue', value.slice(0, 10));
  open.value = false;
}

function dismiss(): void {
  open.value = false;
  emit('dismiss');
}
</script>

<template>
  <div class="date-field">
    <span :id="`${id}-label`" class="label">{{ label }}</span>
    <div class="control">
      <IonButton
        expand="block"
        fill="outline"
        :class="['trigger', { empty: !modelValue, invalid: error }]"
        :aria-labelledby="`${id}-label ${id}-value`"
        :aria-describedby="error ? `${id}-error` : undefined"
        :disabled="disabled"
        @click="open = true"
      >
        <IonIcon slot="start" :icon="calendarOutline" aria-hidden="true" />
        <span :id="`${id}-value`" class="value">{{ shown }}</span>
      </IonButton>
      <IonButton
        v-if="clearable && modelValue"
        fill="clear"
        class="clear"
        :aria-label="`Quitar ${label.toLowerCase()}`"
        :disabled="disabled"
        @click="emit('update:modelValue', null)"
      >
        <IonIcon slot="icon-only" :icon="closeCircle" aria-hidden="true" />
      </IonButton>
    </div>
    <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>

    <IonModal :is-open="open" class="gp-date-modal" @did-dismiss="dismiss">
      <IonDatetime
        v-if="open"
        presentation="date"
        locale="es-CO"
        :first-day-of-week="1"
        :value="valid(modelValue)"
        :min="valid(min)"
        :max="valid(max)"
        show-default-buttons
        done-text="Aceptar"
        cancel-text="Cancelar"
        @ion-change="pick($event.detail.value)"
        @ion-cancel="open = false"
      >
        <span slot="title">{{ label }}</span>
      </IonDatetime>
    </IonModal>
  </div>
</template>

<style scoped>
.date-field {
  display: grid;
  gap: var(--gp-space-1);
}
.label {
  color: var(--gp-text);
  font-size: var(--gp-text-s);
}
.control {
  display: flex;
  align-items: center;
  gap: var(--gp-space-1);
}
.trigger {
  flex: 1;
  margin: 0;
  --color: var(--gp-text);
  --border-color: var(--gp-line);
  --border-radius: var(--gp-radius-s);
  text-transform: none;
  letter-spacing: normal;
  font-variant-numeric: tabular-nums;
}
.trigger .value {
  flex: 1;
  text-align: start;
}
.trigger.empty {
  --color: var(--gp-text-muted);
}
.trigger.invalid {
  --border-color: var(--gp-danger);
}
.clear {
  margin: 0;
  --color: var(--gp-text-muted);
}
.error {
  margin: 0;
  color: var(--gp-danger);
  font-size: var(--gp-text-xs);
}
.gp-date-modal {
  --width: min(100%, 22rem);
  --height: fit-content;
  --border-radius: var(--gp-radius-m);
}
.gp-date-modal ion-datetime { max-inline-size: 100%; }
</style>
