import { isProfileError, type ProfileErrorCode } from '../../domain/exceptions/ProfileError';

export type ProfileOperation = 'load' | 'create' | 'update' | 'delete';

const COMMON: Record<ProfileErrorCode, string> = {
  SESSION_REQUIRED: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.',
  SESSION_CHANGED: 'La sesión cambió mientras se completaba la operación. Actualiza para ver el estado real.',
  FORBIDDEN: 'El servidor no permitió la operación.',
  NOT_FOUND: 'Tu cuenta todavía no tiene perfil.',
  CONFLICT: 'El servidor rechazó la operación por un conflicto.',
  INVALID_DATA: 'El servidor rechazó los datos. Revisa los campos e inténtalo de nuevo.',
  UNAVAILABLE: 'El servidor no está disponible en este momento. Inténtalo de nuevo en unos minutos.',
  TIMEOUT: 'El servidor tardó demasiado en responder. Si estaba inactivo puede tardar cerca de un minuto en iniciarse; inténtalo de nuevo.',
  NETWORK: 'No se pudo conectar con el servidor. Revisa tu conexión.',
  INVALID_RESPONSE: 'El servidor respondió de forma inesperada.',
  SERVER: 'El servidor no pudo completar la operación.',
  MISCONFIGURED: 'La aplicación no está configurada para conectarse con el servidor.',
};

// Mensajes que dependen de la operación (el resto son comunes)
const BY_OPERATION: Partial<Record<ProfileOperation, Partial<Record<ProfileErrorCode, string>>>> = {
  create: {
    CONFLICT: 'No se pudo crear el perfil: ya existe un perfil para esta cuenta o para su correo. Actualiza para verlo.',
  },
  update: {
    NOT_FOUND: 'Tu perfil ya no existe. Puedes crearlo de nuevo.',
  },
  delete: {
    INVALID_DATA: 'El servidor rechazó la solicitud de eliminar tu cuenta.',
    CONFLICT: 'No se pudo eliminar la cuenta en este momento. Inténtalo de nuevo más tarde.',
  },
};

export function profileErrorMessage(error: unknown, operation: ProfileOperation): string {
  if (!isProfileError(error)) return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  return BY_OPERATION[operation]?.[error.code] ?? COMMON[error.code];
}

// La escritura pudo aplicarse aunque no llegara la confirmación
export const UNCERTAIN_SAVE_MESSAGE =
  'No se pudo confirmar si los cambios se guardaron. Actualiza tu perfil antes de volver a intentarlo.';
export const UNCERTAIN_DELETE_MESSAGE =
  'No se pudo confirmar si la cuenta se eliminó. Actualiza antes de volver a intentarlo.';

export const PROFILE_CREATED_MESSAGE = 'Perfil creado.';
export const PROFILE_UPDATED_MESSAGE = 'Cambios guardados.';
export const ACCOUNT_DELETION_WARNING =
  'Se eliminarán tu cuenta, tu perfil y todos tus pedidos. Esta acción no se puede deshacer.';
export const ACCOUNT_DELETED_NOTICE = 'Tu cuenta se eliminó junto con tu perfil y tus pedidos.';
export const ACCOUNT_DELETED_LOCAL_SESSION_FAILED_NOTICE =
  'Tu cuenta se eliminó, pero no se pudo confirmar el cierre de la sesión en este dispositivo. Cierra la aplicación y vuelve a abrirla.';
