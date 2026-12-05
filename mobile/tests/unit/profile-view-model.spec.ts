import { describe, expect, it, vi } from 'vitest';
import type { AccountDeletion, ProfileUseCases } from '../../src/application/ports/in/profile-use-cases';
import { ProfileError } from '../../src/domain/exceptions/ProfileError';
import type { UserProfile } from '../../src/domain/model/UserProfile';
import { decideNavigation, LOGIN_PATH, PROFILE_PATH } from '../../src/presentation/auth/navigation';
import {
  PROFILE_CREATED_MESSAGE, PROFILE_UPDATED_MESSAGE, UNCERTAIN_DELETE_MESSAGE, UNCERTAIN_SAVE_MESSAGE, profileErrorMessage,
} from '../../src/presentation/profile/profile-messages';
import { useProfileViewModel, validateNombre, validateUsername } from '../../src/presentation/profile/profile-view-model';

const PROFILE: UserProfile = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  username: 'ana',
  nombre: 'Ana',
  email: 'ana@prueba.test',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(initial: UserProfile | null = PROFILE) {
  const useCases = {
    load: vi.fn(async (): Promise<UserProfile | null> => initial),
    create: vi.fn(async (data: { username: string; nombre: string }) => ({ ...PROFILE, ...data })),
    update: vi.fn(async (data: { username: string; nombre: string }) => ({ ...PROFILE, ...data })),
    deleteAccount: vi.fn(async (): Promise<AccountDeletion> => ({ localSessionClosed: true })),
  };
  const vm = useProfileViewModel(useCases as ProfileUseCases);
  return { useCases, vm };
}

describe('validación del formulario de perfil', () => {
  it('detecta cambios efectivos y libera el borrador después de guardar o cancelar', async () => {
    const { vm } = setup();
    await vm.load();
    vm.startEdit();
    vm.nombre.value = ' Ana ';
    expect(vm.hasUnsavedChanges.value).toBe(false);
    vm.nombre.value = 'Ana Demo';
    expect(vm.hasUnsavedChanges.value).toBe(true);
    await expect(vm.save()).resolves.toBe(true);
    expect(vm.hasUnsavedChanges.value).toBe(false);
    vm.startEdit();
    vm.username.value = 'otro';
    vm.cancelEdit();
    expect(vm.hasUnsavedChanges.value).toBe(false);
    expect(vm.username.value).toBe('ana');
  });

  it('conserva el borrador cuando falla el guardado', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    vm.startEdit();
    vm.username.value = 'perfil_nuevo';
    useCases.update.mockRejectedValueOnce(new ProfileError('CONFLICT'));
    await expect(vm.save()).resolves.toBe(false);
    expect(vm.hasUnsavedChanges.value).toBe(true);
    expect(vm.username.value).toBe('perfil_nuevo');
    expect(vm.profile.value?.username).toBe('ana');
  });

  it('exige nombre de usuario y nombre, sin contar espacios', () => {
    expect(validateUsername('')).toBe('Escribe un nombre de usuario.');
    expect(validateUsername('   ')).toBe('Escribe un nombre de usuario.');
    expect(validateUsername(' ana ')).toBeNull();
    expect(validateNombre('')).toBe('Escribe tu nombre.');
    expect(validateNombre('Ana')).toBeNull();
  });

  it('los errores aparecen al salir del campo o al enviar, y bloquean la petición', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    vm.startEdit();
    vm.username.value = ' ';
    expect(vm.visibleErrors.value.username).toBeNull();
    vm.touch('username');
    expect(vm.visibleErrors.value.username).toBe('Escribe un nombre de usuario.');
    vm.nombre.value = '';
    await expect(vm.save()).resolves.toBe(false);
    expect(vm.visibleErrors.value.nombre).toBe('Escribe tu nombre.');
    expect(useCases.update).not.toHaveBeenCalled();
  });
});

describe('estados de «Mi perfil»', () => {
  it('loading → ready con los datos en el formulario', async () => {
    const { vm } = setup();
    expect(vm.status.value).toBe('loading');
    const loading = vm.load();
    expect(vm.busy.value).toBe('load');
    await loading;
    expect(vm.status.value).toBe('ready');
    expect(vm.profile.value).toEqual(PROFILE);
    expect(vm.busy.value).toBeNull();
  });

  it('cuenta sin perfil → missing; crear perfil', async () => {
    const { vm, useCases } = setup(null);
    await vm.load();
    expect(vm.status.value).toBe('missing');
    vm.startEdit();
    expect(vm.creating.value).toBe(true);
    vm.username.value = 'nuevo';
    vm.nombre.value = 'Nuevo';
    await expect(vm.save()).resolves.toBe(true);
    expect(useCases.create).toHaveBeenCalledWith({ username: 'nuevo', nombre: 'Nuevo' });
    expect(vm.status.value).toBe('ready');
    expect(vm.editing.value).toBe(false);
    expect(vm.successMessage.value).toBe(PROFILE_CREATED_MESSAGE);
  });

  it('error al consultar sin datos previos → loadError con mensaje; reintentar lo recupera', async () => {
    const { vm, useCases } = setup();
    useCases.load.mockRejectedValueOnce(new ProfileError('NETWORK'));
    await vm.load();
    expect(vm.status.value).toBe('loadError');
    expect(vm.errorMessage.value).toBe(profileErrorMessage(new ProfileError('NETWORK'), 'load'));
    await vm.load();
    expect(vm.status.value).toBe('ready');
    expect(vm.errorMessage.value).toBeNull();
  });

  it('error al actualizar la consulta conserva los datos mostrados', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    useCases.load.mockRejectedValueOnce(new ProfileError('UNAVAILABLE'));
    await vm.load();
    expect(vm.status.value).toBe('ready');
    expect(vm.profile.value).toEqual(PROFILE);
    expect(vm.errorMessage.value).toMatch(/no está disponible/);
  });

  it('editar, guardar y cancelar', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    vm.startEdit();
    vm.nombre.value = 'Ana Cambiada';
    vm.cancelEdit();
    expect(vm.nombre.value).toBe('Ana');
    vm.startEdit();
    vm.nombre.value = 'Ana B';
    await expect(vm.save()).resolves.toBe(true);
    expect(useCases.update).toHaveBeenCalledWith({ username: 'ana', nombre: 'Ana B' });
    expect(vm.profile.value?.nombre).toBe('Ana B');
    expect(vm.successMessage.value).toBe(PROFILE_UPDATED_MESSAGE);
  });

  it('una sola operación a la vez', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    const pending = deferred<UserProfile>();
    useCases.update.mockReturnValueOnce(pending.promise);
    vm.startEdit();
    const first = vm.save();
    expect(vm.canWrite.value).toBe(false);
    await vm.save();
    await vm.load();
    vm.requestDelete();
    expect(useCases.update).toHaveBeenCalledTimes(1);
    expect(useCases.load).toHaveBeenCalledTimes(1);
    expect(vm.confirmingDelete.value).toBe(false);
    pending.resolve(PROFILE);
    await first;
  });

  it('perfil eliminado desde otro lugar al guardar → missing y se ofrece crearlo', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    useCases.update.mockRejectedValueOnce(new ProfileError('NOT_FOUND'));
    vm.startEdit();
    await vm.save();
    expect(vm.status.value).toBe('missing');
    expect(vm.editing.value).toBe(false);
    expect(vm.errorMessage.value).toBe('Tu perfil ya no existe. Puedes crearlo de nuevo.');
  });

  it('conflicto al crear: mensaje propio y sin bloqueo', async () => {
    const { vm, useCases } = setup(null);
    await vm.load();
    useCases.create.mockRejectedValueOnce(new ProfileError('CONFLICT'));
    vm.startEdit();
    vm.username.value = 'a';
    vm.nombre.value = 'b';
    await vm.save();
    expect(vm.errorMessage.value).toMatch(/ya existe un perfil/);
    expect(vm.uncertain.value).toBe(false);
  });
});

describe('resultado incierto de una escritura', () => {
  it.each(['NETWORK', 'TIMEOUT', 'INVALID_RESPONSE', 'SERVER', 'SESSION_CHANGED'] as const)(
    '%s al guardar bloquea las escrituras hasta volver a consultar',
    async (code) => {
      const { vm, useCases } = setup();
      await vm.load();
      useCases.update.mockRejectedValueOnce(new ProfileError(code));
      vm.startEdit();
      vm.nombre.value = 'Ana B';
      await vm.save();
      expect(vm.uncertain.value).toBe(true);
      expect(vm.errorMessage.value).toBe(UNCERTAIN_SAVE_MESSAGE);
      // Los campos se conservan, pero no se reenvía nada
      expect(vm.nombre.value).toBe('Ana B');
      await vm.save();
      vm.requestDelete();
      expect(useCases.update).toHaveBeenCalledTimes(1);
      expect(vm.confirmingDelete.value).toBe(false);
      await vm.load();
      expect(vm.uncertain.value).toBe(false);
      expect(vm.canWrite.value).toBe(true);
    },
  );

  it('un fallo seguro (400, 409, 503) no bloquea', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    for (const code of ['INVALID_DATA', 'CONFLICT', 'UNAVAILABLE'] as const) {
      useCases.update.mockRejectedValueOnce(new ProfileError(code));
      vm.startEdit();
      await vm.save();
      expect(vm.uncertain.value).toBe(false);
    }
  });

  it('eliminación incierta: aviso propio y bloqueo', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    useCases.deleteAccount.mockRejectedValueOnce(new ProfileError('TIMEOUT'));
    vm.requestDelete();
    await vm.confirmDelete();
    expect(vm.uncertain.value).toBe(true);
    expect(vm.errorMessage.value).toBe(UNCERTAIN_DELETE_MESSAGE);
    vm.requestDelete();
    expect(vm.confirmingDelete.value).toBe(false);
  });
});

describe('eliminación de la cuenta', () => {
  it('exige confirmación', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    await expect(vm.confirmDelete()).resolves.toBeNull();
    vm.requestDelete();
    vm.cancelDelete();
    await expect(vm.confirmDelete()).resolves.toBeNull();
    expect(useCases.deleteAccount).not.toHaveBeenCalled();
  });

  it('tras confirmar elimina y borra los datos de la vista', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    vm.requestDelete();
    expect(vm.confirmingDelete.value).toBe(true);
    const deleting = vm.confirmDelete();
    expect(vm.busy.value).toBe('delete');
    await expect(deleting).resolves.toEqual({ localSessionClosed: true });
    expect(useCases.deleteAccount).toHaveBeenCalledTimes(1);
    expect(vm.profile.value).toBeNull();
    expect(vm.canWrite.value).toBe(false);
  });

  it('también se puede eliminar una cuenta sin perfil', async () => {
    const { vm, useCases } = setup(null);
    await vm.load();
    vm.requestDelete();
    await vm.confirmDelete();
    expect(useCases.deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('un error de eliminación seguro muestra su mensaje', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    useCases.deleteAccount.mockRejectedValueOnce(new ProfileError('CONFLICT'));
    vm.requestDelete();
    await expect(vm.confirmDelete()).resolves.toBeNull();
    expect(vm.errorMessage.value).toBe('No se pudo eliminar la cuenta en este momento. Inténtalo de nuevo más tarde.');
    expect(vm.uncertain.value).toBe(false);
  });
});

describe('salir de la pantalla', () => {
  it('una respuesta que llega después de reset no modifica la vista', async () => {
    const { vm, useCases } = setup();
    const pending = deferred<UserProfile | null>();
    useCases.load.mockReturnValueOnce(pending.promise);
    const loading = vm.load();
    vm.reset();
    pending.resolve(PROFILE);
    await loading;
    expect(vm.profile.value).toBeNull();
    expect(vm.status.value).toBe('loading');
    expect(vm.busy.value).toBeNull();
  });

  it('un error tardío tampoco', async () => {
    const { vm, useCases } = setup();
    await vm.load();
    const pending = deferred<UserProfile>();
    useCases.update.mockReturnValueOnce(pending.promise);
    vm.startEdit();
    const saving = vm.save();
    vm.reset();
    pending.reject(new ProfileError('NETWORK'));
    await saving;
    expect(vm.errorMessage.value).toBeNull();
    expect(vm.uncertain.value).toBe(false);
  });
});

describe('mensajes del perfil', () => {
  it('cada código tiene un mensaje, y algunos dependen de la operación', () => {
    const codes = [
      'SESSION_REQUIRED', 'SESSION_CHANGED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'INVALID_DATA', 'UNAVAILABLE', 'TIMEOUT',
      'NETWORK', 'INVALID_RESPONSE', 'SERVER', 'MISCONFIGURED',
    ] as const;
    for (const code of codes) expect(profileErrorMessage(new ProfileError(code), 'load')).toBeTruthy();
    expect(profileErrorMessage(new ProfileError('CONFLICT'), 'create')).not.toBe(profileErrorMessage(new ProfileError('CONFLICT'), 'load'));
    expect(profileErrorMessage(new Error('x'), 'load')).toBe('Ocurrió un error inesperado. Inténtalo de nuevo.');
  });
});

describe('ruta /perfil', () => {
  const route = { fullPath: PROFILE_PATH, query: {}, access: 'private' as const };

  it('solo con sesión vigente; sin ella va al login recordando el destino', () => {
    const session = { user: { id: PROFILE.id, email: PROFILE.email }, expiresAt: 4_102_444_800_000 };
    expect(decideNavigation(route, { status: 'signedIn', session }, 1_800_000_000_000)).toBe(true);
    expect(decideNavigation(route, { status: 'signedOut' })).toEqual({ path: LOGIN_PATH, query: { redirect: PROFILE_PATH } });
  });
});
