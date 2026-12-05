<script setup lang="ts">
import { computed } from 'vue';
import { IonIcon } from '@ionic/vue';
import { checkmarkCircleOutline, personOutline } from 'ionicons/icons';
import type { UserProfile } from '../../domain/model/UserProfile';
import { profileInitials } from './profile-initials';

const props = defineProps<{ profile: UserProfile | null }>();
const initials = computed(() => props.profile ? profileInitials(props.profile) : '');
</script>

<template>
  <header class="profile-header">
    <div class="heading">
      <h1>Mi perfil</h1>
      <p>Gestiona tu cuenta y preferencias.</p>
    </div>
    <div class="identity">
      <span class="avatar" aria-hidden="true">
        <template v-if="initials">{{ initials }}</template>
        <IonIcon v-else :icon="personOutline" />
      </span>
      <div v-if="profile" class="identity-name">
        <strong>{{ profile.nombre }}</strong>
        <span>@{{ profile.username }}</span>
      </div>
      <span class="active-session">
        <IonIcon :icon="checkmarkCircleOutline" aria-hidden="true" />
        Sesión activa
      </span>
    </div>
  </header>
</template>

<style scoped>
.profile-header {
  display: grid;
  gap: var(--gp-space-5);
  padding: clamp(var(--gp-space-4), 4vw, var(--gp-space-6));
  border-radius: var(--gp-radius-m);
  color: var(--gp-on-toolbar);
  background: var(--gp-toolbar);
}
.heading { display: grid; gap: var(--gp-space-1); }
h1, p { margin: 0; }
h1 { font-size: var(--gp-text-xl); font-weight: 700; }
p { font-size: var(--gp-text-m); }
.identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gp-space-3);
  border-top: 1px solid color-mix(in srgb, var(--gp-on-toolbar) 30%, transparent);
  padding-top: var(--gp-space-4);
}
.avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  inline-size: 2.75em;
  block-size: 2.75em;
  border-radius: 50%;
  background: var(--gp-on-toolbar);
  color: var(--gp-toolbar);
  font-size: var(--gp-text-l);
  font-weight: 700;
}
.identity-name {
  display: grid;
  flex: 1 1 8rem;
  min-inline-size: 0;
  gap: var(--gp-space-1);
}
.identity-name strong { font-size: var(--gp-text-l); }
.identity-name span, .active-session { font-size: var(--gp-text-s); }
.active-session {
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-2);
  padding: var(--gp-space-2) var(--gp-space-3);
  border-radius: var(--gp-radius-s);
  background: var(--gp-accent-soft);
  color: var(--gp-accent);
  font-weight: 650;
}
.active-session ion-icon { flex-shrink: 0; font-size: 1.2em; }
</style>
