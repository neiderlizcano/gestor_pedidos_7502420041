import { getCurrentScope, onScopeDispose, readonly, ref, watch, type Ref } from 'vue';

/**
 * Aviso de una sola lectura entre pantallas (por ejemplo, del inicio al login tras cerrar sesión).
 * Es reactivo porque Ionic reutiliza las vistas: el login puede estar ya montado cuando llega
 * el aviso, así que no basta con leerlo una vez al crear la vista.
 */
const pending = ref<string | null>(null);

export function setNotice(message: string): void {
  pending.value = message;
}

export function takeNotice(): string | null {
  const message = pending.value;
  pending.value = null;
  return message;
}

export interface NoticeConsumer {
  readonly notice: Readonly<Ref<string | null>>;
  // Llamar al entrar en la vista (ionViewWillEnter)
  enter(): void;
  // Llamar al salir de la vista (ionViewDidLeave)
  leave(): void;
  dismiss(): void;
}

/**
 * Consume avisos mientras la vista está activa: al entrar toma el pendiente y, si llega
 * otro con la vista visible, también lo muestra. Al salir se descarta lo mostrado.
 */
export function useNoticeConsumer(): NoticeConsumer {
  const notice = ref<string | null>(null);
  let active = false;
  const consume = () => {
    const message = takeNotice();
    if (message) notice.value = message;
  };
  const stop = watch(
    pending,
    (message) => {
      if (active && message) consume();
    },
    { flush: 'sync' },
  );
  if (getCurrentScope()) onScopeDispose(stop);

  return {
    notice: readonly(notice),
    enter() {
      active = true;
      consume();
    },
    leave() {
      active = false;
      notice.value = null;
    },
    dismiss() {
      notice.value = null;
    },
  };
}
