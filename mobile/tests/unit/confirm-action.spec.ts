import { describe, expect, it, vi } from 'vitest';
import { confirmAction } from '../../src/presentation/design/confirm-action';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@ionic/vue', () => ({ alertController: { create } }));

function mockAlert() {
  let close!: (detail: { role?: string }) => void;
  const closed = new Promise<{ role?: string }>((resolve) => { close = resolve; });
  return {
    present: vi.fn(async () => undefined),
    dismiss: vi.fn(async (_data: unknown, role?: string) => { close({ role }); return true; }),
    onDidDismiss: () => closed,
    remove: vi.fn(),
    close,
  };
}

describe('diálogos de confirmación', () => {
  it.each(['destructive', 'cancel'])('acepta únicamente el rol de confirmación (%s)', async (role) => {
    const alert = mockAlert();
    create.mockResolvedValueOnce(alert);
    const result = confirmAction({}, 'destructive', new AbortController().signal);
    await Promise.resolve();
    alert.close({ role });
    await expect(result).resolves.toBe(role === 'destructive');
  });

  it('retira la alerta si la vista se pierde durante la creación', async () => {
    const alert = mockAlert();
    const abort = new AbortController();
    create.mockResolvedValueOnce(alert);
    const result = confirmAction({}, 'discard', abort.signal);
    abort.abort();
    await expect(result).resolves.toBe(false);
    expect(alert.remove).toHaveBeenCalledOnce();
    expect(alert.present).not.toHaveBeenCalled();
  });

  it('cierra la alerta presentada al terminar la sesión', async () => {
    const alert = mockAlert();
    const abort = new AbortController();
    create.mockResolvedValueOnce(alert);
    const result = confirmAction({}, 'discard', abort.signal);
    await Promise.resolve();
    await Promise.resolve();
    abort.abort();
    await expect(result).resolves.toBe(false);
    expect(alert.dismiss).toHaveBeenCalledWith(undefined, 'cancel');
  });
});
