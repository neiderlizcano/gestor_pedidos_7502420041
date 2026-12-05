import { effectScope, ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDraftExit } from '../../src/presentation/design/use-draft-exit';

const hooks = vi.hoisted(() => ({
  enter: vi.fn<(callback: () => void) => void>(),
  leave: vi.fn<(callback: () => void) => void>(),
  beforeEach: vi.fn(),
  unregister: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: hooks.enter, onIonViewDidLeave: hooks.leave }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/perfil' }),
  useRouter: () => ({ beforeEach: hooks.beforeEach }),
}));
vi.mock('../../src/presentation/design/confirm-action', () => ({ confirmAction: hooks.confirm }));

function setup() {
  const scope = effectScope();
  const usable = ref(true);
  const dirty = ref(true);
  const shouldGuard = ref(true);
  hooks.beforeEach.mockReturnValue(hooks.unregister);
  const draft = scope.run(() => useDraftExit(usable, dirty, () => shouldGuard.value))!;
  const guard = hooks.beforeEach.mock.calls[0][0];
  const enter = hooks.enter.mock.calls[0][0];
  const leave = hooks.leave.mock.calls[0][0];
  const navigate = (path = '/pedidos', access = 'private', from = '/perfil'): boolean | Promise<boolean> =>
    guard({ path, meta: { access } }, { path: from });
  enter();
  return { ...draft, usable, dirty, shouldGuard, navigate, enter, leave, stop: () => scope.stop() };
}

afterEach(() => vi.clearAllMocks());

describe('protección compartida de borradores', () => {
  it('usa una confirmación para un intento de salida y Cancelar simultáneos', async () => {
    const draft = setup();
    hooks.confirm.mockResolvedValueOnce(false);
    const fromRoute = draft.navigate();
    const fromButton = draft.confirmDiscard();
    expect(fromRoute).toBe(fromButton);
    await expect(fromButton).resolves.toBe(false);
    expect(hooks.confirm).toHaveBeenCalledOnce();
    hooks.confirm.mockResolvedValueOnce(true);
    await expect(draft.navigate()).resolves.toBe(true);
    draft.stop();
  });

  it('no bloquea cambios de ruta ajenos, navegación de sesión ni reconciliación', async () => {
    const draft = setup();
    expect(draft.navigate('/pedidos', 'private', '/inicio')).toBe(true);
    expect(draft.navigate('/perfil')).toBe(true);
    expect(draft.navigate('/login', 'guest')).toBe(true);
    draft.shouldGuard.value = false;
    expect(draft.navigate()).toBe(true);
    draft.shouldGuard.value = true;
    draft.dirty.value = false;
    await expect(draft.navigate()).resolves.toBe(true);
    expect(hooks.confirm).not.toHaveBeenCalled();
    draft.stop();
  });

  it.each(['salir de la vista', 'perder la sesión', 'desmontar'])('aborta la confirmación al %s', async (action) => {
    const draft = setup();
    hooks.confirm.mockImplementationOnce((_options, _role, signal: AbortSignal) => new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(false), { once: true });
    }));
    const result = draft.navigate();
    if (action === 'salir de la vista') draft.leave();
    if (action === 'perder la sesión') draft.usable.value = false;
    if (action === 'desmontar') draft.stop();
    await expect(result).resolves.toBe(false);
    expect(draft.navigate()).toBe(true);
    draft.stop();
    expect(hooks.unregister).toHaveBeenCalledOnce();
  });
});
