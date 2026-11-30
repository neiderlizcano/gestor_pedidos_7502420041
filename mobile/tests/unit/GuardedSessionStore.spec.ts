import { describe, expect, it, vi } from 'vitest';
import { GuardedSessionStore } from '../../src/adapters/storage/GuardedSessionStore';
import { MemorySessionStore } from '../../src/adapters/storage/MemorySessionStore';
import { NativeSecureSessionStore, type SecureSessionStoragePlugin } from '../../src/adapters/storage/NativeSecureSessionStore';
import { ControlledStore, FakeSecurePlugin } from '../support/test-stores';

const SESSION = 'gestor-pedidos-auth:prueba';
const BARRIER = `${SESSION}:provisional`;
const VALUE = '{"user":{"id":"a"}}';

const guard = (store = new ControlledStore()) => ({ store, guarded: new GuardedSessionStore(store, SESSION, BARRIER) });

describe('GuardedSessionStore: lo que ve el SDK', () => {
  it('barrera ausente y verificada: la sesión pasa sin cambios', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, VALUE);
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'absent' });
    await expect(guarded.getItem(SESSION)).resolves.toBe(VALUE);
  });

  it('marca ajena (login sin confirmar): el SDK recibe null y la sesión ni se lee', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, VALUE);
    store.disk.set(BARRIER, 'provisional-v1:00000000-0000-4000-8000-000000000000');
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
    expect(store.getItemCalls).not.toContain(SESSION);
  });

  it('marca propia: solo la operación en curso lee su sesión; al cerrar vuelve a ocultarse', async () => {
    const { store, guarded } = guard();
    await guarded.arm();
    store.disk.set(SESSION, VALUE);
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: true });
    await expect(guarded.getItem(SESSION)).resolves.toBe(VALUE);
    guarded.close();
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
  });

  it('otras claves del SDK y las escrituras pasan sin cambios', async () => {
    const { store, guarded } = guard();
    store.disk.set(BARRIER, 'provisional-v1:00000000-0000-4000-8000-000000000000');
    await guarded.setItem(`${SESSION}-code-verifier`, 'v');
    await expect(guarded.getItem(`${SESSION}-code-verifier`)).resolves.toBe('v');
    await guarded.setItem(SESSION, VALUE);
    expect(store.disk.get(SESSION)).toBe(VALUE);
    await guarded.removeItem(SESSION);
    expect(store.disk.has(SESSION)).toBe(false);
  });
});

describe('GuardedSessionStore: estados de la barrera (falla cerrado)', () => {
  it.each(['provisional-v1:corta', 'otra-cosa', '', 'provisional-v1:00000000-0000-4000-8000-000000000000 '])(
    'una marca con formato inválido (%j) es incierta y se vuelve a bloquear en disco',
    async (value) => {
      const { store, guarded } = guard();
      store.disk.set(BARRIER, value);
      store.disk.set(SESSION, VALUE);
      await expect(guarded.inspect()).resolves.toEqual({ kind: 'uncertain', cause: 'damaged' });
      expect(store.disk.get(BARRIER)).toMatch(/^provisional-v1:[A-Za-z0-9-]{8,64}$/);
      await expect(guarded.getItem(SESSION)).resolves.toBeNull();
    },
  );

  it('marca cifrada dañada en Android: se ve una vez, pero queda bloqueada también tras reabrir', async () => {
    const plugin = new FakeSecurePlugin();
    const first = new GuardedSessionStore(new NativeSecureSessionStore(plugin), SESSION, BARRIER);
    await first.arm();
    plugin.disk.set(SESSION, VALUE);
    plugin.damage(BARRIER);

    await expect(first.inspect()).resolves.toEqual({ kind: 'uncertain', cause: 'damaged' });
    // El plugin descartó la marca dañada, pero se dejó otra: sigue incierta en este proceso…
    await expect(first.inspect()).resolves.toEqual({ kind: 'uncertain', cause: 'damaged' });
    // …y una instancia nueva la ve como provisional ajena, nunca como ausente
    const reopened = new GuardedSessionStore(new NativeSecureSessionStore(plugin.reopened()), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    await expect(reopened.getItem(SESSION)).resolves.toBeNull();
  });

  it('dos lecturas concurrentes de una marca dañada ven ambas «incierta», aunque falle el reemplazo', async () => {
    const plugin = new FakeSecurePlugin();
    plugin.disk.set(BARRIER, 'provisional-v1:00000000-0000-4000-8000-000000000000');
    plugin.disk.set(SESSION, VALUE);
    plugin.damage(BARRIER);
    plugin.failSet = (key) => key === BARRIER;
    const guarded = new GuardedSessionStore(new NativeSecureSessionStore(plugin), SESSION, BARRIER);
    // Lo que ocurre al arrancar: el SDK lee la sesión mientras el servicio inspecciona la barrera
    const [sdkRead, first, second] = await Promise.all([guarded.getItem(SESSION), guarded.inspect(), guarded.inspect()]);
    expect(sdkRead).toBeNull();
    expect(first).toEqual({ kind: 'uncertain', cause: 'damaged' });
    expect(second).toEqual({ kind: 'uncertain', cause: 'damaged' });
  });

  it('barrera ilegible: incierta, el SDK no ve la sesión y no se borra nada', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, VALUE);
    store.failGet = (key) => key === BARRIER;
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'uncertain', cause: 'unreadable' });
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
    expect(store.disk.get(SESSION)).toBe(VALUE);
  });
});

describe('GuardedSessionStore: escritura, confirmación e invalidación', () => {
  it('arm solo vale si la marca se relee igual', async () => {
    const { store, guarded } = guard();
    vi.spyOn(store, 'readItem').mockResolvedValue({ state: 'present', value: 'provisional-v1:otra-marca-distinta' });
    await expect(guarded.arm()).rejects.toMatchObject({ code: 'STORAGE' });
    store.failSet = () => true;
    await expect(guard(store).guarded.arm()).rejects.toMatchObject({ code: 'STORAGE' });
  });

  it('commit solo vale si la marca ya no está', async () => {
    const { store, guarded } = guard();
    await guarded.arm();
    vi.spyOn(store, 'removeItem').mockResolvedValue(undefined);
    await expect(guarded.commit()).rejects.toMatchObject({ code: 'STORAGE' });
  });

  it('invalidate: marca antes de borrar, sesión borrada y comprobada, y solo entonces retira la marca', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, VALUE);
    const order: string[] = [];
    const setItem = store.setItem.bind(store);
    const removeItem = store.removeItem.bind(store);
    // Tres registros: sesión, marca aparte y marca de recuperación (tras un TIMEOUT)
    const label = (key: string) => (key === BARRIER ? 'barrera' : key === `${SESSION}:recovery` ? 'recuperación' : 'sesión');
    vi.spyOn(store, 'setItem').mockImplementation(async (key, value) => {
      order.push(`set:${label(key)}`);
      return setItem(key, value);
    });
    vi.spyOn(store, 'removeItem').mockImplementation(async (key) => {
      order.push(`remove:${label(key)}`);
      return removeItem(key);
    });
    await guarded.invalidate();
    // Marca antes de borrar la sesión; las marcas solo se retiran con la sesión ya borrada
    expect(order).toEqual(['set:barrera', 'remove:sesión', 'remove:barrera', 'remove:recuperación']);
    expect(store.disk.size).toBe(0);
  });

  it('si la sesión no se puede borrar, la marca se queda (bloqueo persistente)', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, VALUE);
    store.failRemove = (key) => key === SESSION;
    await expect(guarded.invalidate()).rejects.toMatchObject({ code: 'STORAGE' });
    expect(store.disk.get(BARRIER)).toMatch(/^provisional-v1:/);
    await expect(new GuardedSessionStore(store, SESSION, BARRIER).getItem(SESSION)).resolves.toBeNull();
  });
});

describe('compatibilidad del puerto ampliado (readItem)', () => {
  it('memoria: presente o ausente; getItem/setItem/removeItem sin cambios', async () => {
    const store = new MemorySessionStore();
    await expect(store.readItem('k')).resolves.toEqual({ state: 'absent' });
    await store.setItem('k', 'v');
    await expect(store.readItem('k')).resolves.toEqual({ state: 'present', value: 'v' });
    await expect(store.getItem('k')).resolves.toBe('v');
    await store.removeItem('k');
    await expect(store.getItem('k')).resolves.toBeNull();
  });

  it('nativo: recovered es «dañado», no «ausente»; getItem sigue devolviendo null al SDK', async () => {
    const results = [
      { value: 'v', recovered: false },
      { value: null, recovered: false },
      { value: null, recovered: true },
      { value: null, recovered: true },
    ];
    const plugin: SecureSessionStoragePlugin = {
      get: vi.fn(async () => results.shift() as { value: string | null; recovered: boolean }),
      set: vi.fn(async () => undefined),
      remove: vi.fn(async () => ({ pendingCleanup: false })),
    };
    const store = new NativeSecureSessionStore(plugin);
    await expect(store.readItem('k')).resolves.toEqual({ state: 'present', value: 'v' });
    await expect(store.readItem('k')).resolves.toEqual({ state: 'absent' });
    await expect(store.readItem('k')).resolves.toEqual({ state: 'damaged' });
    await expect(store.getItem('k')).resolves.toBeNull();
  });

  it('nativo: un error del plugin es STORAGE (estado incierto), sin detalles', async () => {
    const plugin: SecureSessionStoragePlugin = {
      get: vi.fn(async () => Promise.reject(new Error('detalle interno'))),
      set: vi.fn(async () => undefined),
      remove: vi.fn(async () => ({ pendingCleanup: false })),
    };
    await expect(new NativeSecureSessionStore(plugin).readItem('k')).rejects.toMatchObject({ code: 'STORAGE' });
  });
});

describe('GuardedSessionStore: etiqueta provisional en el propio registro de sesión', () => {
  const plain = '{"access_token":"t","user":{"id":"a"}}';

  it('lo que escribe el SDK durante la operación se guarda etiquetado, por el mismo plugin cifrado', async () => {
    const plugin = new FakeSecurePlugin();
    const set = vi.spyOn(plugin, 'set');
    const guarded = new GuardedSessionStore(new NativeSecureSessionStore(plugin), SESSION, BARRIER);
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    // Un único registro: etiqueta y datos viajan juntos en la misma escritura del plugin
    const sessionWrites = set.mock.calls.filter(([options]) => options.key === SESSION);
    expect(sessionWrites).toHaveLength(1);
    expect(plugin.disk.get(SESSION)).toMatch(/^provisional-v1:[A-Za-z0-9-]{8,64}\n\{/);
    // La operación que la escribió la lee tal cual la escribió el SDK
    await expect(guarded.getItem(SESSION)).resolves.toBe(plain);
  });

  it('la confirmación quita la etiqueta y la sesión queda restaurable para otra instancia', async () => {
    const plugin = new FakeSecurePlugin();
    const guarded = new GuardedSessionStore(new NativeSecureSessionStore(plugin), SESSION, BARRIER);
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    await guarded.commit();
    expect(plugin.disk.get(SESSION)).toBe(plain);
    expect(plugin.disk.has(BARRIER)).toBe(false);
    const reopened = new GuardedSessionStore(new NativeSecureSessionStore(plugin.reopened()), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'absent' });
    await expect(reopened.getItem(SESSION)).resolves.toBe(plain);
  });

  it('sin la marca aparte (perdida o descartada), la etiqueta sigue bloqueando la sesión', async () => {
    const plugin = new FakeSecurePlugin();
    const guarded = new GuardedSessionStore(new NativeSecureSessionStore(plugin), SESSION, BARRIER);
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    plugin.disk.delete(BARRIER);
    const reopened = new GuardedSessionStore(new NativeSecureSessionStore(plugin.reopened()), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    await expect(reopened.getItem(SESSION)).resolves.toBeNull();
  });

  it('si el proceso muere tras retirar la marca y antes de quitar la etiqueta, no es restaurable', async () => {
    const store = new ControlledStore();
    const guarded = new GuardedSessionStore(store, SESSION, BARRIER);
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    store.crashAfterRemove((key) => key === BARRIER);
    void guarded.commit().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.disk.has(BARRIER)).toBe(false);
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    await expect(reopened.getItem(SESSION)).resolves.toBeNull();
  });

  it('si no se puede quitar la etiqueta, la confirmación falla y la sesión sigue provisional', async () => {
    const store = new ControlledStore();
    const guarded = new GuardedSessionStore(store, SESSION, BARRIER);
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    store.failSet = (key) => key === SESSION;
    await expect(guarded.commit()).rejects.toMatchObject({ code: 'STORAGE' });
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.getItem(SESSION)).resolves.toBeNull();
  });

  it('una etiqueta mal formada falla cerrado (provisional ajena)', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, `provisional-v1:corta\n${plain}`);
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
  });

  it('compatibilidad: una sesión sin etiqueta (formato de C4-03B) y sin marca es una sesión confirmada', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, plain);
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'absent' });
    await expect(guarded.getItem(SESSION)).resolves.toBe(plain);
    // Fuera de una operación, lo que escribe el SDK (p. ej. al renovar) queda sin etiqueta
    await guarded.setItem(SESSION, plain);
    expect(store.disk.get(SESSION)).toBe(plain);
  });
});

describe('GuardedSessionStore: cierre pedido, recuperación pendiente y punto de confirmación', () => {
  const plain = '{"access_token":"t","user":{"id":"a"}}';
  const RECOVERY = `${SESSION}:recovery`;

  it('fenceForSignOut: en el acto la sesión deja de ser restaurable, también para otra instancia', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, plain);
    await expect(guarded.fenceForSignOut()).resolves.toBe(true);
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'provisional', ownedHere: false });
    // Solo el cierre la lee para revocarla
    guarded.openForSignOut();
    await expect(guarded.getItem(SESSION)).resolves.toBe(plain);
    guarded.close();
    await expect(guarded.getItem(SESSION)).resolves.toBeNull();
  });

  it('fenceForSignOut informa si la marca no pudo quedar verificada', async () => {
    const { store, guarded } = guard();
    store.failSet = (key) => key === BARRIER;
    await expect(guarded.fenceForSignOut()).resolves.toBe(false);
  });

  it('recuperación pendiente: el servicio la ve; el SDK puede seguir leyendo (y renovando) la sesión', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, plain);
    await guarded.requireRecovery();
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'recoveryRequired' });
    await expect(reopened.getItem(SESSION)).resolves.toBe(plain);
    await reopened.clearRecovery();
    await expect(reopened.inspect()).resolves.toEqual({ kind: 'absent' });
  });

  it('una marca de recuperación dañada o ilegible falla cerrado', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, plain);
    store.disk.set(RECOVERY, 'basura');
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'recoveryRequired' });
    store.failGet = (key) => key === RECOVERY;
    await expect(guarded.inspect()).resolves.toEqual({ kind: 'uncertain', cause: 'unreadable' });
  });

  it('un login fallido sin sesión nueva no retira la recuperación pendiente de la sesión anterior', async () => {
    const { store, guarded } = guard();
    store.disk.set(SESSION, plain);
    store.disk.set(RECOVERY, 'recovery-v1');
    await guarded.arm();
    await guarded.commit();
    expect(store.disk.get(RECOVERY)).toBe('recovery-v1');
  });

  it('confirmar la sesión propia retira la recuperación pendiente anterior', async () => {
    const { store, guarded } = guard();
    store.disk.set(RECOVERY, 'recovery-v1');
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    await guarded.commit();
    expect(store.disk.has(RECOVERY)).toBe(false);
    expect(store.disk.get(SESSION)).toBe(plain);
  });

  it('punto de confirmación: si la escritura «falla» pero llegó a disco, la sesión está confirmada', async () => {
    const { store, guarded } = guard();
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    const write = store.setItem.bind(store);
    vi.spyOn(store, 'setItem').mockImplementation(async (key, value) => {
      await write(key, value);
      if (key === SESSION) throw new Error('confirmación no verificada');
    });
    await expect(guarded.commit()).resolves.toBeUndefined();
    expect(store.disk.get(SESSION)).toBe(plain);
  });

  it('punto de confirmación: si la escritura no llegó, la sesión sigue provisional y commit rechaza', async () => {
    const { store, guarded } = guard();
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    store.failSet = (key) => key === SESSION;
    await expect(guarded.commit()).rejects.toMatchObject({ code: 'STORAGE' });
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.getItem(SESSION)).resolves.toBeNull();
  });

  it('tras confirmar, un fallo de lectura posterior no la vuelve provisional', async () => {
    const { store, guarded } = guard();
    await guarded.arm();
    await guarded.setItem(SESSION, plain);
    await guarded.commit();
    store.failGet = (key) => key === SESSION;
    const reopened = new GuardedSessionStore(new ControlledStore(store.disk), SESSION, BARRIER);
    await expect(reopened.getItem(SESSION)).resolves.toBe(plain);
  });
});
