import { computed, reactive, ref } from 'vue';
import type { AuthUseCases } from '../../application/ports/in/auth-use-cases';
import { isAuthError } from '../../domain/exceptions/AuthError';
import { authErrorMessage, signOutErrorMessage, signOutNotice } from './auth-messages';
import { setNotice } from './notices';

export const PASSWORD_MIN_LENGTH = 8;
// Límite de bcrypt, que usa Supabase Auth
export const PASSWORD_MAX_LENGTH = 72;
const EMAIL_MAX_LENGTH = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// --- Validaciones (devuelven el mensaje o null)

export function validateEmail(value: string): string | null {
  const email = value.trim();
  if (!email) return 'Escribe tu correo electrónico.';
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) return 'Escribe un correo válido, por ejemplo nombre@dominio.com.';
  return null;
}

export function validateLoginPassword(value: string): string | null {
  return value ? null : 'Escribe tu contraseña.';
}

export function validateNewPassword(value: string): string | null {
  if (!value) return 'Escribe una contraseña.';
  if (value.length < PASSWORD_MIN_LENGTH) return `Usa al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  if (value.length > PASSWORD_MAX_LENGTH) return `Usa como máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  if (value.trim() !== value) return 'La contraseña no puede empezar ni terminar con espacios.';
  return null;
}

/**
 * Código OTP de recuperación. Supabase permite configurar entre 6 y 10 dígitos; la longitud real
 * del proyecto no se conoce desde la app, así que se acepta ese rango y decide el servidor.
 */
export const RECOVERY_CODE_MIN_DIGITS = 6;
export const RECOVERY_CODE_MAX_DIGITS = 10;

// Quita espacios y guiones que se cuelan al copiar el código del correo
export const normalizeRecoveryCode = (value: string): string => value.replace(/[\s-]/g, '');

export function validateRecoveryCode(value: string): string | null {
  const code = normalizeRecoveryCode(value);
  if (!code) return 'Escribe el código que recibiste por correo.';
  if (!/^\d+$/.test(code)) return 'El código solo tiene números.';
  if (code.length < RECOVERY_CODE_MIN_DIGITS || code.length > RECOVERY_CODE_MAX_DIGITS) {
    return `Escribe el código completo (entre ${RECOVERY_CODE_MIN_DIGITS} y ${RECOVERY_CODE_MAX_DIGITS} dígitos).`;
  }
  return null;
}

export function validateConfirmation(password: string, confirmation: string): string | null {
  if (!confirmation) return 'Repite la contraseña.';
  return password === confirmation ? null : 'Las contraseñas no coinciden.';
}

// --- Formularios

type Touched<T extends string> = Record<T, boolean>;

/**
 * Inicio de sesión. Tras un login correcto no navega: la vista cambia cuando
 * el estado de sesión pasa a signedIn (un único punto de navegación en App.vue).
 */
export function useLoginForm(auth: AuthUseCases) {
  const email = ref('');
  const password = ref('');
  const submitting = ref(false);
  const submitted = ref(false);
  const errorMessage = ref<string | null>(null);
  const touched = reactive<Touched<'email' | 'password'>>({ email: false, password: false });

  const errors = computed(() => ({
    email: validateEmail(email.value),
    password: validateLoginPassword(password.value),
  }));
  // Los errores de campo se muestran al salir del campo o al intentar enviar
  const visibleErrors = computed(() => ({
    email: touched.email || submitted.value ? errors.value.email : null,
    password: touched.password || submitted.value ? errors.value.password : null,
  }));

  async function submit(): Promise<boolean> {
    if (submitting.value) return false;
    submitted.value = true;
    errorMessage.value = null;
    if (errors.value.email || errors.value.password) return false;

    submitting.value = true;
    try {
      await auth.signIn(email.value.trim(), password.value);
      password.value = '';
      return true;
    } catch (error) {
      errorMessage.value = authErrorMessage(error);
      // Con credenciales incorrectas se limpia la contraseña para reescribirla
      if (isAuthError(error) && error.code === 'INVALID_CREDENTIALS') password.value = '';
      return false;
    } finally {
      submitting.value = false;
    }
  }

  return { email, password, submitting, errorMessage, errors, visibleErrors, touched, submit };
}

export function useRegisterForm(auth: AuthUseCases) {
  const email = ref('');
  const password = ref('');
  const confirmation = ref('');
  const submitting = ref(false);
  const submitted = ref(false);
  const errorMessage = ref<string | null>(null);
  // Correo al que se envió la confirmación; null mientras no haya registro pendiente
  const pendingEmail = ref<string | null>(null);
  const touched = reactive<Touched<'email' | 'password' | 'confirmation'>>({
    email: false,
    password: false,
    confirmation: false,
  });

  const errors = computed(() => ({
    email: validateEmail(email.value),
    password: validateNewPassword(password.value),
    confirmation: validateConfirmation(password.value, confirmation.value),
  }));
  const visibleErrors = computed(() => ({
    email: touched.email || submitted.value ? errors.value.email : null,
    password: touched.password || submitted.value ? errors.value.password : null,
    confirmation: touched.confirmation || submitted.value ? errors.value.confirmation : null,
  }));

  async function submit(): Promise<boolean> {
    if (submitting.value) return false;
    submitted.value = true;
    errorMessage.value = null;
    if (Object.values(errors.value).some(Boolean)) return false;

    submitting.value = true;
    try {
      const result = await auth.signUp(email.value.trim(), password.value);
      password.value = '';
      confirmation.value = '';
      if (result.status === 'confirmationRequired') pendingEmail.value = result.email;
      return true;
    } catch (error) {
      errorMessage.value = authErrorMessage(error);
      return false;
    } finally {
      submitting.value = false;
    }
  }

  // Volver al formulario desde el aviso de confirmación pendiente
  function reset(): void {
    pendingEmail.value = null;
    submitted.value = false;
    touched.email = touched.password = touched.confirmation = false;
  }

  return { email, password, confirmation, submitting, errorMessage, errors, visibleErrors, touched, pendingEmail, submit, reset };
}

/**
 * Cierre de sesión desde la zona autenticada. Si se confirma el cierre local, deja un aviso
 * para el login (incluido "revocación remota no confirmada"); si falla el almacenamiento,
 * el estado pasa a unavailable y el login lo explica.
 */
export function useSignOut(auth: AuthUseCases) {
  const signingOut = ref(false);
  const errorMessage = ref<string | null>(null);

  async function signOut(): Promise<boolean> {
    if (signingOut.value) return false;
    signingOut.value = true;
    errorMessage.value = null;
    try {
      const result = await auth.signOut();
      setNotice(signOutNotice(result.remoteSignOut), result.remoteSignOut === 'unconfirmed' ? 'warning' : 'info');
      return true;
    } catch (error) {
      // El estado pasa a no disponible y la vista irá al login: el aviso lo acompaña
      const message = signOutErrorMessage(error);
      errorMessage.value = message;
      setNotice(message, 'error');
      return false;
    } finally {
      signingOut.value = false;
    }
  }

  return { signingOut, errorMessage, signOut };
}
