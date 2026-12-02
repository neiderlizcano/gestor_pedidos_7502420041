import { AuthError } from '../../src/domain/exceptions/AuthError';
import type { SecureSessionStoragePlugin } from '../../src/adapters/storage/NativeSecureSessionStore';
import type { SessionStore, StoredItem } from '../../src/domain/ports/out/SessionStore';

/**
 * "Disco" compartido entre instancias de la app: simula reabrir la app o un reinicio del
 * proceso sobre el mismo almacenamiento persistente.
 */
export type Disk = Map<string, string>;

type KeyFilter = (key: string) => boolean;

/**
 * Almacén de pruebas sobre un disco compartido, con fallos y retenciones controlables:
 * - failSet / failRemove / failGet: rechazan con STORAGE las claves que cumplan el filtro;
 * - holdReads(): retiene todas las lecturas hasta soltarlas;
 * - crashAfterWrite(filtro): tras completar esa escritura, el "proceso" muere y ninguna
 *   operación posterior termina (ni lectura ni escritura llegan al disco).
 */
export class ControlledStore implements SessionStore {
  failSet: KeyFilter | null = null;
  failRemove: KeyFilter | null = null;
  failGet: KeyFilter | null = null;
  // Claves leídas con getItem (lo que el SDK pudo ver), en orden
  readonly getItemCalls: string[] = [];
  private crashed = false;
  private removeHold: { filter: KeyFilter; gate: Promise<void> } | null = null;
  private crashFilter: KeyFilter | null = null;
  private crashOnRemoveFilter: KeyFilter | null = null;
  private readsHeld: Promise<void> | null = null;

  constructor(readonly disk: Disk = new Map()) {}

  get hasCrashed(): boolean {
    return this.crashed;
  }

  holdReads(): () => void {
    let release!: () => void;
    this.readsHeld = new Promise<void>((resolve) => (release = resolve));
    return () => {
      this.readsHeld = null;
      release();
    };
  }

  crashAfterWrite(filter: KeyFilter): void {
    this.crashFilter = filter;
  }

  // Como crashAfterWrite, pero tras completar un borrado
  crashAfterRemove(filter: KeyFilter): void {
    this.crashOnRemoveFilter = filter;
  }

  // Retiene el siguiente borrado de una clave (una sola vez) hasta soltarlo
  holdRemove(filter: KeyFilter): () => void {
    let release!: () => void;
    this.removeHold = { filter, gate: new Promise<void>((resolve) => (release = resolve)) };
    return () => release();
  }

  // Retiene la siguiente escritura de una clave (una sola vez) hasta soltarla
  holdSet(filter: KeyFilter): () => void {
    let release!: () => void;
    this.setHold = { filter, gate: new Promise<void>((resolve) => (release = resolve)) };
    return () => release();
  }

  // Retiene las lecturas con getItem (las del SDK), no las comprobaciones con readItem
  holdGetItem(): () => void {
    let release!: () => void;
    this.getItemHeld = new Promise<void>((resolve) => (release = resolve));
    return () => {
      this.getItemHeld = null;
      release();
    };
  }

  private setHold: { filter: KeyFilter; gate: Promise<void> } | null = null;
  private getItemHeld: Promise<void> | null = null;

  async getItem(key: string): Promise<string | null> {
    this.getItemCalls.push(key);
    await this.gate();
    if (this.readsHeld) await this.readsHeld;
    if (this.getItemHeld) await this.getItemHeld;
    await this.gate();
    if (this.failGet?.(key)) throw new AuthError('STORAGE');
    return this.disk.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.gate();
    if (this.setHold?.filter(key)) {
      const { gate } = this.setHold;
      this.setHold = null;
      await gate;
      await this.gate();
    }
    if (this.failSet?.(key)) throw new AuthError('STORAGE');
    this.disk.set(key, value);
    if (this.crashFilter?.(key)) this.crashed = true;
  }

  async readItem(key: string): Promise<StoredItem> {
    await this.gate();
    if (this.readsHeld) await this.readsHeld;
    if (this.failGet?.(key)) throw new AuthError('STORAGE');
    const value = this.disk.get(key);
    return value === undefined ? { state: 'absent' } : { state: 'present', value };
  }

  async removeItem(key: string): Promise<void> {
    await this.gate();
    if (this.removeHold?.filter(key)) {
      const { gate } = this.removeHold;
      this.removeHold = null;
      await gate;
    }
    if (this.failRemove?.(key)) throw new AuthError('STORAGE');
    this.disk.delete(key);
    if (this.crashOnRemoveFilter?.(key)) this.crashed = true;
  }

  // Un proceso muerto no completa ninguna operación
  private gate(): Promise<void> {
    return this.crashed ? new Promise<void>(() => undefined) : Promise.resolve();
  }
}

/** Programador cuyas tareas no se ejecutan solas: simula un temporizador retrasado. */
export function delayedScheduler() {
  const tasks: Array<{ task: () => void; cancelled: boolean }> = [];
  return {
    schedule(task: () => void): () => void {
      const entry = { task, cancelled: false };
      tasks.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    // Ejecuta, tarde, las tareas pendientes
    runAll(): void {
      for (const entry of tasks.splice(0)) if (!entry.cancelled) entry.task();
    },
    get pending(): number {
      return tasks.filter((entry) => !entry.cancelled).length;
    },
  };
}

/**
 * Plugin SecureSessionStorage simulado con la semántica del nativo (SecureFileStore):
 * un archivo dañado se descarta al leerlo y responde { value: null, recovered: true } UNA vez;
 * la lectura siguiente ya no lo distingue de un valor ausente.
 */
export class FakeSecurePlugin implements SecureSessionStoragePlugin {
  // Fallos de escritura o borrado, como un plugin que rechaza con STORAGE_ERROR
  failSet: KeyFilter | null = null;
  failRemove: KeyFilter | null = null;
  private crashed = false;
  private crashKey: string | null = null;

  constructor(
    readonly disk: Disk = new Map(),
    readonly damaged: Set<string> = new Set(),
  ) {}

  // Simula un archivo alterado: la verificación GCM fallará en la próxima lectura
  damage(key: string): void {
    this.damaged.add(key);
  }

  crashAfterWrite(key: string): void {
    this.crashKey = key;
  }

  // Otra instancia de la app sobre el mismo almacenamiento
  reopened(): FakeSecurePlugin {
    return new FakeSecurePlugin(this.disk, this.damaged);
  }

  async get({ key }: { key: string }) {
    await this.gate();
    if (this.damaged.has(key)) {
      this.damaged.delete(key);
      this.disk.delete(key);
      return { value: null, recovered: true };
    }
    return { value: this.disk.get(key) ?? null, recovered: false };
  }

  async set({ key, value }: { key: string; value: string }) {
    await this.gate();
    if (this.failSet?.(key)) throw new Error('STORAGE_ERROR simulado');
    this.damaged.delete(key);
    this.disk.set(key, value);
    if (key === this.crashKey) this.crashed = true;
  }

  async remove({ key }: { key: string }) {
    await this.gate();
    if (this.failRemove?.(key)) throw new Error('STORAGE_ERROR simulado');
    this.damaged.delete(key);
    this.disk.delete(key);
    return { pendingCleanup: false };
  }

  private gate(): Promise<void> {
    return this.crashed ? new Promise<void>(() => undefined) : Promise.resolve();
  }
}
