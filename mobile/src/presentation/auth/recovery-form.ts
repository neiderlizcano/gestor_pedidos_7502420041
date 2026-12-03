import { computed, getCurrentScope, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import type { PasswordRecoveryUseCases, RecoveryState } from '../../application/ports/in/password-recovery-use-cases';
import { recoveryErrorMessage } from './auth-messages';
import {
  normalizeRecoveryCode, validateConfirmation, validateEmail, validateNewPassword, validateRecoveryCode,
} from './forms';

export interface RecoveryFormOptions {
  readonly now?: () => number;
  // Reloj de la cuenta atrás del reenvío; devuelve la función que lo detiene
  readonly every?: (task: () => void, ms: number) => () => void;
}

const defaultEvery = (task: () => void, ms: number) => {
  const id = setInterval(task, ms);
  return () => clearInterval(id);
};

type Field = 'email' | 'code' | 'password' | 'confirmation';

/**
 * Formulario de la recuperación de contraseña (una vista, pasos internos). El estado del flujo es
 * del servicio; aquí solo están los campos, sus validaciones y la cuenta atrás del reenvío.
 * La contraseña y el código nunca se guardan fuera de estos campos ni se registran.
 *
 * Cada recuperación del formulario es un flujo: salir (reset) o cambiar de correo empiezan otro.
 * Una acción solo modifica los campos si su flujo sigue siendo el vigente cuando llega la
 * respuesta; la de un flujo anterior no toca campos ni marcas del posterior (el estado del flujo,
 * los mensajes y la navigación ya los protege el servicio con sus generaciones).
 */
export function useRecoveryForm(recovery: PasswordRecoveryUseCases, options: RecoveryFormOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const every = options.every ?? defaultEvery;

  const state = shallowRef<RecoveryState>(recovery.state);
  const unsubscribe = recovery.subscribe((next) => {
    state.value = next;
  });

  let flow = 0;
  const email = ref('');
  const code = ref('');
  const password = ref('');
  const confirmation = ref('');
  const touched = reactive<Record<Field, boolean>>({ email: false, code: false, password: false, confirmation: false });
  const submitted = reactive<Record<'email' | 'code' | 'password', boolean>>({ email: false, code: false, password: false });

  const errors = computed(() => ({
    email: validateEmail(email.value),
    code: validateRecoveryCode(code.value),
    password: validateNewPassword(password.value),
    confirmation: validateConfirmation(password.value, confirmation.value),
  }));
  // Cada error aparece al salir del campo o al intentar enviar su paso
  const visibleErrors = computed(() => ({
    email: touched.email || submitted.email ? errors.value.email : null,
    code: touched.code || submitted.code ? errors.value.code : null,
    password: touched.password || submitted.password ? errors.value.password : null,
    confirmation: touched.confirmation || submitted.password ? errors.value.confirmation : null,
  }));

  const step = computed(() => state.value.step);
  const busy = computed(() => state.value.busy);
  const errorMessage = computed(() =>
    state.value.error && state.value.step !== 'uncertain' ? recoveryErrorMessage(state.value.error) : null,
  );

  // Cuenta atrás local del reenvío (los límites reales del servicio llegan como RATE_LIMITED)
  const clock = ref(now());
  let stopClock: (() => void) | null = null;
  const syncClock = () => {
    clock.value = now();
  };
  watch(
    step,
    (current) => {
      if (current === 'code' && !stopClock) stopClock = every(syncClock, 1_000);
      if (current !== 'code' && stopClock) {
        stopClock();
        stopClock = null;
      }
    },
    { immediate: true },
  );
  const resendInSeconds = computed(() => {
    const at = state.value.resendAvailableAt;
    return at === null ? 0 : Math.max(0, Math.ceil((at - clock.value) / 1000));
  });

  function clearSecrets(): void {
    code.value = '';
    password.value = '';
    confirmation.value = '';
  }

  function resetFlags(fields: Field[]): void {
    for (const field of fields) touched[field] = false;
    if (fields.includes('email')) submitted.email = false;
    if (fields.includes('code')) submitted.code = false;
    if (fields.includes('password')) submitted.password = false;
  }

  async function submitEmail(): Promise<boolean> {
    if (busy.value) return false;
    submitted.email = true;
    if (errors.value.email) return false;
    const mine = flow;
    const ok = await recovery.requestCode(email.value.trim());
    if (ok && mine === flow) {
      clearSecrets();
      resetFlags(['code', 'password', 'confirmation']);
      syncClock();
    }
    return ok;
  }

  async function resend(): Promise<boolean> {
    syncClock();
    if (busy.value || resendInSeconds.value > 0) return false;
    const mine = flow;
    const ok = await recovery.resendCode();
    if (ok && mine === flow) {
      code.value = '';
      resetFlags(['code']);
      syncClock();
    }
    return ok;
  }

  async function submitCode(): Promise<boolean> {
    if (busy.value) return false;
    submitted.code = true;
    if (errors.value.code) return false;
    const mine = flow;
    const ok = await recovery.verifyCode(normalizeRecoveryCode(code.value));
    if (ok && mine === flow) {
      code.value = '';
      resetFlags(['password', 'confirmation']);
    }
    return ok;
  }

  async function submitPassword(): Promise<boolean> {
    if (busy.value) return false;
    submitted.password = true;
    if (errors.value.password || errors.value.confirmation) return false;
    const mine = flow;
    const ok = await recovery.updatePassword(password.value);
    // De un flujo anterior: los campos ya son de otra recuperación (al salir se vaciaron)
    if (mine !== flow) return ok;
    // Solo se conserva para corregirla si el servidor la rechazó y se sigue en el mismo paso
    if (ok || state.value.step !== 'password') {
      password.value = '';
      confirmation.value = '';
    }
    return ok;
  }

  // Volver al paso del correo, con el correo anterior para editarlo
  function changeEmail(): void {
    flow++;
    recovery.changeEmail();
    email.value = state.value.email ?? email.value;
    clearSecrets();
    resetFlags(['email', 'code', 'password', 'confirmation']);
  }

  // Abandonar la recuperación (salir de la vista): nada queda en memoria
  function reset(): void {
    flow++;
    recovery.cancel();
    email.value = '';
    clearSecrets();
    resetFlags(['email', 'code', 'password', 'confirmation']);
  }

  // Si el servicio vuelve al paso del correo (código caducado), se ofrece el mismo correo
  watch(step, (current) => {
    if (current === 'email' && state.value.email && !email.value) email.value = state.value.email;
  });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      unsubscribe();
      stopClock?.();
    });
  }

  return {
    state, step, busy, email, code, password, confirmation, touched, errors, visibleErrors, errorMessage,
    resendInSeconds, submitEmail, resend, submitCode, submitPassword, changeEmail, reset,
  };
}
