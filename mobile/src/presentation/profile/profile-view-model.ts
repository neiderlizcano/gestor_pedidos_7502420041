import { computed, reactive, ref, shallowRef } from 'vue';
import type { AccountDeletion, ProfileUseCases } from '../../application/ports/in/profile-use-cases';
import { isProfileError, isUncertainOutcome } from '../../domain/exceptions/ProfileError';
import type { UserProfile } from '../../domain/model/UserProfile';
import {
  PROFILE_CREATED_MESSAGE, PROFILE_UPDATED_MESSAGE, UNCERTAIN_DELETE_MESSAGE, UNCERTAIN_SAVE_MESSAGE,
  profileErrorMessage, type ProfileOperation,
} from './profile-messages';

export function validateUsername(value: string): string | null {
  return value.trim() ? null : 'Escribe un nombre de usuario.';
}

export function validateNombre(value: string): string | null {
  return value.trim() ? null : 'Escribe tu nombre.';
}

/**
 * Estado de la pantalla:
 * - loading: primera consulta en curso.
 * - ready: hay perfil.
 * - missing: la cuenta aún no tiene perfil (se puede crear).
 * - loadError: no se pudo consultar y no hay datos que mostrar.
 */
export type ProfileStatus = 'loading' | 'ready' | 'missing' | 'loadError';

type Field = 'username' | 'nombre';

/**
 * ViewModel de «Mi perfil». Solo una operación a la vez. Cada visita a la pantalla es un flujo:
 * reset() al salir empieza otro, y la respuesta de un flujo anterior ya no modifica nada.
 *
 * Tras una escritura de resultado incierto (red, plazo, respuesta inesperada) se bloquean nuevas
 * escrituras hasta volver a consultar: así no se repite a ciegas algo que pudo aplicarse.
 */
export function useProfileViewModel(profileUseCases: ProfileUseCases) {
  let flow = 0;
  const status = ref<ProfileStatus>('loading');
  const profile = shallowRef<UserProfile | null>(null);
  const editing = ref(false);
  const username = ref('');
  const nombre = ref('');
  const touched = reactive<Record<Field, boolean>>({ username: false, nombre: false });
  const submitted = ref(false);
  const busy = ref<ProfileOperation | null>(null);
  const errorMessage = ref<string | null>(null);
  const successMessage = ref<string | null>(null);
  const uncertain = ref(false);
  const confirmingDelete = ref(false);
  const deletion = shallowRef<AccountDeletion | null>(null);

  const errors = computed(() => ({ username: validateUsername(username.value), nombre: validateNombre(nombre.value) }));
  const visibleErrors = computed(() => ({
    username: touched.username || submitted.value ? errors.value.username : null,
    nombre: touched.nombre || submitted.value ? errors.value.nombre : null,
  }));
  const canWrite = computed(() => busy.value === null && !uncertain.value && deletion.value === null);
  const creating = computed(() => editing.value && profile.value === null);
  const hasUnsavedChanges = computed(() => editing.value && (
    username.value.trim() !== (profile.value?.username.trim() ?? '') ||
    nombre.value.trim() !== (profile.value?.nombre.trim() ?? '')
  ));

  function fillFields(source: UserProfile | null): void {
    username.value = source?.username ?? '';
    nombre.value = source?.nombre ?? '';
    touched.username = false;
    touched.nombre = false;
    submitted.value = false;
  }

  // Ejecuta una operación del flujo actual; devuelve undefined si el flujo cambió entretanto
  async function run<T>(operation: ProfileOperation, task: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown } | undefined> {
    const current = flow;
    busy.value = operation;
    errorMessage.value = null;
    successMessage.value = null;
    try {
      const value = await task();
      return current === flow ? { ok: true, value } : undefined;
    } catch (error) {
      return current === flow ? { ok: false, error } : undefined;
    } finally {
      if (current === flow) busy.value = null;
    }
  }

  function fail(operation: ProfileOperation, error: unknown): void {
    const isWrite = operation !== 'load';
    if (isWrite && isProfileError(error) && isUncertainOutcome(error.code)) {
      uncertain.value = true;
      errorMessage.value = operation === 'delete' ? UNCERTAIN_DELETE_MESSAGE : UNCERTAIN_SAVE_MESSAGE;
      return;
    }
    errorMessage.value = profileErrorMessage(error, operation);
  }

  async function load(): Promise<void> {
    if (busy.value !== null || deletion.value !== null) return;
    const result = await run('load', () => profileUseCases.load());
    if (!result) return;
    if (!result.ok) {
      if (profile.value === null) status.value = 'loadError';
      fail('load', result.error);
      return;
    }
    // Una consulta correcta muestra el estado real: se levanta el bloqueo por resultado incierto
    uncertain.value = false;
    const wasEditingExisting = editing.value && profile.value !== null;
    profile.value = result.value;
    status.value = result.value ? 'ready' : 'missing';
    if (!editing.value) fillFields(result.value);
    else if (wasEditingExisting && result.value === null) {
      // Se editaba un perfil que ya no existe: se sale de la edición y se ofrece crearlo
      editing.value = false;
      fillFields(null);
    }
  }

  function startEdit(): void {
    if (!canWrite.value || status.value === 'loading' || status.value === 'loadError') return;
    fillFields(profile.value);
    editing.value = true;
    errorMessage.value = null;
    successMessage.value = null;
  }

  function cancelEdit(): void {
    if (busy.value !== null) return;
    editing.value = false;
    fillFields(profile.value);
    errorMessage.value = null;
  }

  function touch(field: Field): void {
    touched[field] = true;
  }

  async function save(): Promise<boolean> {
    if (!editing.value || !canWrite.value) return false;
    submitted.value = true;
    if (errors.value.username || errors.value.nombre) return false;
    const data = { username: username.value, nombre: nombre.value };
    const operation: ProfileOperation = profile.value ? 'update' : 'create';
    const result = await run(operation, () =>
      operation === 'update' ? profileUseCases.update(data) : profileUseCases.create(data),
    );
    if (!result) return false;
    if (!result.ok) {
      // El perfil desapareció (por ejemplo, desde otro dispositivo): se ofrece crearlo
      if (operation === 'update' && isProfileError(result.error) && result.error.code === 'NOT_FOUND') {
        profile.value = null;
        status.value = 'missing';
        editing.value = false;
      }
      fail(operation, result.error);
      return false;
    }
    profile.value = result.value;
    status.value = 'ready';
    editing.value = false;
    fillFields(result.value);
    successMessage.value = operation === 'create' ? PROFILE_CREATED_MESSAGE : PROFILE_UPDATED_MESSAGE;
    return true;
  }

  function requestDelete(): void {
    if (!canWrite.value || status.value === 'loading') return;
    confirmingDelete.value = true;
  }

  function cancelDelete(): void {
    confirmingDelete.value = false;
  }

  // Solo tras confirmar en el diálogo
  async function confirmDelete(): Promise<AccountDeletion | null> {
    if (!confirmingDelete.value || !canWrite.value) return null;
    confirmingDelete.value = false;
    const result = await run('delete', () => profileUseCases.deleteAccount());
    if (!result) return null;
    if (!result.ok) {
      fail('delete', result.error);
      return null;
    }
    deletion.value = result.value;
    editing.value = false;
    profile.value = null;
    fillFields(null);
    return result.value;
  }

  // Salir de la pantalla: las respuestas pendientes ya no cuentan y no quedan datos en memoria
  function reset(): void {
    flow += 1;
    status.value = 'loading';
    profile.value = null;
    editing.value = false;
    fillFields(null);
    busy.value = null;
    errorMessage.value = null;
    successMessage.value = null;
    uncertain.value = false;
    confirmingDelete.value = false;
    deletion.value = null;
  }

  return {
    status, profile, editing, creating, hasUnsavedChanges, username, nombre, visibleErrors, busy, errorMessage, successMessage,
    uncertain, canWrite, confirmingDelete, deletion,
    load, startEdit, cancelEdit, touch, save, requestDelete, cancelDelete, confirmDelete, reset,
  };
}
