<script setup lang="ts">
import { IonIcon } from '@ionic/vue';
import { atOutline, mailOutline, personOutline } from 'ionicons/icons';
import type { UserProfile } from '../../domain/model/UserProfile';

defineProps<{ profile: UserProfile }>();

const fields = [
  { key: 'nombre', label: 'Nombre', icon: personOutline },
  { key: 'username', label: 'Nombre de usuario', icon: atOutline },
  { key: 'email', label: 'Correo electrónico', icon: mailOutline },
] as const;
</script>

<template>
  <dl class="details">
    <div v-for="field in fields" :key="field.key" class="detail">
      <dt>
        <IonIcon :icon="field.icon" aria-hidden="true" />
        {{ field.label }}
      </dt>
      <dd>{{ profile[field.key] }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.details { display: grid; margin: 0; }
.detail {
  display: grid;
  gap: var(--gp-space-1);
  padding: var(--gp-space-3) 0;
  border-top: 1px solid var(--gp-line);
}
dt { display: flex; align-items: center; gap: var(--gp-space-2); color: var(--gp-text-muted); font-size: var(--gp-text-s); }
dt ion-icon { color: var(--gp-brand); flex: none; font-size: 1.15em; }
dd { margin: 0; font-weight: 650; }
</style>
