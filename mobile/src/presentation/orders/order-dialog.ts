import { alertController } from '@ionic/vue';

/** Cierra la alerta aunque Ionic desmonte la vista que la abrió. */
export async function confirmOrderAction(
  options: Parameters<typeof alertController.create>[0],
  confirmRole: string,
  signal: AbortSignal,
): Promise<boolean> {
  const alert = await alertController.create(options);
  if (signal.aborted) {
    alert.remove();
    return false;
  }

  const dismissed = alert.onDidDismiss();
  const cancel = () => { void alert.dismiss(undefined, 'cancel').catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await alert.present();
    if (signal.aborted) {
      await alert.dismiss(undefined, 'cancel');
      return false;
    }
    const { role } = await dismissed;
    return !signal.aborted && role === confirmRole;
  } catch {
    alert.remove();
    return false;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
