import { AuthError } from '../../domain/exceptions/AuthError';
import type { BarrierState, SessionBarrier, StoredAccount } from '../../domain/ports/out/SessionBarrier';
import type { InspectableSessionStore, SessionStore, StoredItem } from '../../domain/ports/out/SessionStore';

const MARKER_PREFIX = 'provisional-v1:';
// Formato estricto: cualquier otra cosa es una marca dañada
const MARKER_FORMAT = /^provisional-v1:[A-Za-z0-9-]{8,64}$/;
// Marca de recuperación pendiente: cualquier contenido cuenta (falla cerrado)
const RECOVERY_MARKER = 'recovery-v1';
// I5: registro de cambio de contraseña de una cuenta (cualquier contenido cuenta: falla cerrado)
const PASSWORD_CHANGED_MARKER = 'password-changed-v1';
const barrierError = () => new AuthError('STORAGE', 'No se pudo confirmar la barrera de sesión.');

const randomId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const newMarker = () => `${MARKER_PREFIX}${randomId()}`;

/**
 * Etiqueta provisional dentro del propio registro de sesión: la marca, un salto de línea y el
 * valor del SDK. El valor del SDK es JSON y nunca empieza por el prefijo, así que no hay
 * ambigüedad. Una etiqueta con el prefijo pero mal formada se trata como provisional ajena
 * (falla cerrado).
 */
const TAG_SEPARATOR = '\n';
const tagged = (marker: string, value: string) => `${marker}${TAG_SEPARATOR}${value}`;
function tagOf(stored: string): string | null {
  if (!stored.startsWith(MARKER_PREFIX)) return null;
  const end = stored.indexOf(TAG_SEPARATOR);
  return end < 0 ? stored : stored.slice(0, end);
}
const untagged = (stored: string) => stored.slice(stored.indexOf(TAG_SEPARATOR) + TAG_SEPARATOR.length);

// Cuenta del valor que guarda el SDK (JSON con user.id); null si no se puede identificar
function accountOf(value: string): string | null {
  try {
    const id = (JSON.parse(value) as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id === 'string' && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Almacenamiento que usa directamente el SDK de Supabase, con la barrera de sesión.
 *
 * Para el SDK (SessionStore): la clave de sesión solo se entrega si la sesión está confirmada (también
 * si está pendiente de recuperación: eso lo decide el servicio), o a la operación en curso que tiene
 * derecho a leerla (login o registro propio, cierre que la revoca). En cualquier otro caso el SDK recibe null:
 * no puede leer, restaurar ni renovar esa sesión. No llama nunca al SDK (sin recursión).
 *
 * Registros en el mismo almacenamiento (cifrado en Android, sin cambios en C4-03B):
 * - la sesión, etiquetada con la marca mientras una operación la tiene (viaja con los datos);
 * - la marca aparte (<sesión>:provisional): login en curso o cierre pedido;
 * - la marca de recuperación (<sesión>:recovery): tras un TIMEOUT, exige recover();
 * - I5, por cuenta (<sesión>:password-changed:<cuenta>): su contraseña cambió. Una sesión de esa
 *   cuenta no se restaura (se trata como provisional ajena) ni se confirma, salvo por una operación
 *   posterior al cambio, que lo retira en su confirmación.
 *
 * Punto de confirmación (commit): se retiran la marca aparte y la de recuperación (comprobado) y
 * la sesión se reescribe sin etiqueta. Esa escritura es el punto de confirmación; si falla, decide
 * lo que quedó en disco. Antes, nada es restaurable; después, la sesión está confirmada y ningún
 * fallo posterior lo cambia.
 *
 * Las lecturas y retiradas de marcas se serializan con el acceso a la sesión. Las escrituras de
 * requireRecovery y recordPasswordChange pueden empezar sin esperar a esa cola.
 */
export class GuardedSessionStore implements SessionStore, SessionBarrier {
  // Marca de la operación en curso en este proceso (la única que puede leer su sesión provisional)
  private ownMarker: string | null = null;
  // Se vio una marca dañada: hasta invalidar, todo se trata como incierto
  private quarantined = false;
  private lock: Promise<void> = Promise.resolve();
  private readonly recoveryKey: string;
  // Indica qué cambio sigue pendiente en este proceso, aunque su registro no se pueda escribir.
  private readonly pendingPasswordChanges = new Map<string, symbol>();

  constructor(
    private readonly base: InspectableSessionStore,
    readonly sessionKey: string,
    readonly barrierKey: string,
  ) {
    this.recoveryKey = `${sessionKey}:recovery`;
  }

  // --- SessionStore (SDK)

  getItem(key: string): Promise<string | null> {
    if (key !== this.sessionKey) return this.base.getItem(key);
    // Comprobación y lectura en la misma sección exclusiva
    return this.exclusive(async () => {
      const barrier = await this.inspectNow();
      const readable =
        barrier.kind === 'absent' || barrier.kind === 'recoveryRequired' || (barrier.kind === 'provisional' && barrier.ownedHere);
      if (!readable) return null;
      const stored = await this.base.getItem(key);
      if (stored === null) return null;
      const tag = tagOf(stored);
      if (tag === null) {
        // I5 pudo comenzar mientras se esperaba la lectura. Solo el cierre dueño de la barrera
        // puede usar en ese caso la sesión anterior para revocarla.
        if (barrier.kind !== 'provisional' && this.pendingPasswordChanges.size > 0) {
          const account = accountOf(stored);
          if (account !== null && this.pendingPasswordChanges.has(account)) return null;
        }
        return stored;
      }
      // Etiquetada: solo la ve la operación que la escribió
      return tag === this.ownMarker ? untagged(stored) : null;
    });
  }

  setItem(key: string, value: string): Promise<void> {
    if (key !== this.sessionKey) return this.base.setItem(key, value);
    // Con una operación en curso, lo que escribe el SDK queda etiquetado como provisional
    return this.exclusive(() => this.base.setItem(key, this.ownMarker ? tagged(this.ownMarker, value) : value));
  }

  removeItem(key: string): Promise<void> {
    if (key !== this.sessionKey) return this.base.removeItem(key);
    return this.exclusive(() => this.base.removeItem(key));
  }

  // --- SessionBarrier (servicio)

  inspect(): Promise<BarrierState> {
    return this.exclusive(() => this.inspectNow());
  }

  arm(): Promise<void> {
    return this.exclusive(async () => {
      const marker = newMarker();
      if (!(await this.writeVerified(this.barrierKey, marker))) throw barrierError();
      this.ownMarker = marker;
    });
  }

  commit(canConfirm?: (userId: string | null) => boolean): Promise<void> {
    return this.exclusive(() => this.commitNow(canConfirm));
  }

  close(): void {
    this.ownMarker = null;
  }

  invalidate(): Promise<void> {
    return this.exclusive(() => this.invalidateNow());
  }

  fenceForSignOut(): Promise<boolean> {
    return this.exclusive(async () => {
      // Nadie vuelve a leer la sesión (ni una operación en curso) hasta que el cierre la revoque
      const marker = newMarker();
      const fenced = await this.writeVerified(this.barrierKey, marker);
      this.ownMarker = null;
      this.signOutMarker = fenced ? marker : null;
      return fenced;
    });
  }

  openForSignOut(): void {
    this.ownMarker = this.signOutMarker;
  }

  /**
   * Fuera de la sección exclusiva: la marca solo restringe el acceso, y una lectura del SDK retenida
   * (que ocupa la sección) no debe retrasar la respuesta a un TIMEOUT. Si se cruza con la retirada
   * (clearRecovery o una invalidación), la lectura de verificación de una de las dos lo detecta y esa
   * operación falla: ninguna informa un estado que el disco no tenga.
   */
  async requireRecovery(): Promise<void> {
    if (!(await this.writeVerified(this.recoveryKey, RECOVERY_MARKER))) throw barrierError();
  }

  /**
   * I5. Fuera de la sección exclusiva, como requireRecovery: solo añade una restricción, y debe
   * llegar a disco aunque haya una confirmación en curso (que lo consultará antes de su escritura
   * final o, si ya la hizo, quedará sin restaurar al reabrir).
   */
  recordPasswordChange(userId: string): Promise<boolean> {
    this.pendingPasswordChanges.set(userId, Symbol());
    return this.writeVerified(this.passwordChangedKey(userId), PASSWORD_CHANGED_MARKER);
  }

  clearPasswordChange(userId: string, stillCurrent: () => boolean): Promise<void> {
    return this.exclusive(async () => {
      if (!stillCurrent()) return;
      const pending = this.pendingPasswordChanges.get(userId);
      try {
        await this.removeVerified(this.passwordChangedKey(userId));
      } catch {
        return;
      }
      if (this.pendingPasswordChanges.get(userId) === pending) this.pendingPasswordChanges.delete(userId);
    });
  }

  storedAccount(): Promise<StoredAccount> {
    return this.exclusive(async () => {
      let session: StoredItem;
      try {
        session = await this.base.readItem(this.sessionKey);
      } catch {
        return { kind: 'unreadable' };
      }
      if (session.state === 'absent') return { kind: 'absent' };
      if (session.state !== 'present') return { kind: 'unreadable' };
      const value = tagOf(session.value) === null ? session.value : untagged(session.value);
      return { kind: 'present', userId: accountOf(value) };
    });
  }

  clearRecovery(begin?: () => boolean): Promise<void> {
    return this.exclusive(async () => {
      // Decide ya dentro de la sección exclusiva: si quien la pidió desiste, la marca no se toca
      if (begin && !begin()) throw barrierError();
      await this.removeVerified(this.recoveryKey);
    });
  }

  hasStoredSession(): Promise<boolean> {
    return this.exclusive(async () => {
      try {
        return (await this.base.readItem(this.sessionKey)).state === 'present';
      } catch {
        return true;
      }
    });
  }

  // --- Implementación (siempre dentro de exclusive)

  // Marca del cierre pedido, para que ese cierre pueda leer la sesión y revocarla
  private signOutMarker: string | null = null;

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lock.then(task);
    this.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async inspectNow(): Promise<BarrierState> {
    if (this.quarantined) return { kind: 'uncertain', cause: 'damaged' };
    let item: StoredItem;
    try {
      item = await this.base.readItem(this.barrierKey);
    } catch {
      return { kind: 'uncertain', cause: 'unreadable' };
    }
    if (item.state === 'absent') return this.sessionRecordState();
    if (item.state === 'present' && MARKER_FORMAT.test(item.value)) {
      return { kind: 'provisional', ownedHere: item.value === this.ownMarker };
    }
    // Dañada o con formato inválido: se recuerda y se vuelve a bloquear en disco
    this.quarantined = true;
    this.ownMarker = null;
    await this.writeVerified(this.barrierKey, newMarker());
    return { kind: 'uncertain', cause: 'damaged' };
  }

  // Sin marca aparte, deciden la etiqueta del registro y la marca de recuperación
  private async sessionRecordState(): Promise<BarrierState> {
    let session: StoredItem;
    try {
      session = await this.base.readItem(this.sessionKey);
    } catch {
      return { kind: 'uncertain', cause: 'unreadable' };
    }
    if (session.state !== 'present') return { kind: 'absent' };
    const tag = tagOf(session.value);
    if (tag !== null) return { kind: 'provisional', ownedHere: tag === this.ownMarker };
    // I5: sesión de una cuenta cuya contraseña cambió: nadie la restaura (como provisional ajena)
    const account = accountOf(session.value);
    if (account !== null) {
      if (this.pendingPasswordChanges.has(account)) return { kind: 'provisional', ownedHere: false };
      let changed: StoredItem;
      try {
        changed = await this.base.readItem(this.passwordChangedKey(account));
      } catch {
        return { kind: 'uncertain', cause: 'unreadable' };
      }
      // Android descarta un registro dañado al leerlo. Reponerlo evita que otra apertura trate
      // la pérdida como ausencia. Si falla la reposición, este proceso sigue bloqueando la cuenta.
      if (changed.state === 'damaged' && !this.pendingPasswordChanges.has(account)) {
        await this.recordPasswordChange(account);
      }
      if (changed.state !== 'absent' || this.pendingPasswordChanges.has(account)) {
        return { kind: 'provisional', ownedHere: false };
      }
    }
    let recovery: StoredItem;
    try {
      recovery = await this.base.readItem(this.recoveryKey);
    } catch {
      return { kind: 'uncertain', cause: 'unreadable' };
    }
    // Cualquier contenido (también dañado) exige recuperación: falla cerrado
    if (recovery.state !== 'absent') return { kind: 'recoveryRequired' };
    return { kind: 'absent' };
  }

  private async commitNow(canConfirm?: (userId: string | null) => boolean): Promise<void> {
    try {
      // 1. Marca aparte fuera (comprobado); la sesión, si es de esta operación, sigue etiquetada
      await this.removeVerified(this.barrierKey);
      const session = await this.base.readItem(this.sessionKey);
      const tag = session.state === 'present' ? tagOf(session.value) : null;
      if (session.state !== 'present' || tag === null) {
        // Nada que confirmar: sin sesión (registro pendiente) o una sesión anterior que esta
        // operación no escribió. Su marca de recuperación, si la hay, se conserva.
        this.ownMarker = null;
        return;
      }
      if (tag !== this.ownMarker) throw barrierError();
      const plain = untagged(session.value);
      const account = accountOf(plain);
      const pending = account === null ? undefined : this.pendingPasswordChanges.get(account);
      // I5: decide quien llama (¿operación anterior a un cambio de contraseña de la cuenta?). Se
      // evalúa en el mismo turno en que empieza cada escritura que la haría efectiva
      const allowed = () => !canConfirm || canConfirm(account);
      if (!allowed()) throw barrierError();
      if (account !== null) {
        // Operación posterior al cambio: su registro deja de aplicar (lo sustituye esta sesión)
        const changed = await this.base.readItem(this.passwordChangedKey(account));
        if (changed.state !== 'absent') {
          if (!allowed()) throw barrierError();
          await this.removeVerified(this.passwordChangedKey(account));
        }
      }
      // La sesión nueva sustituye a la anterior: su recuperación pendiente deja de aplicar
      await this.removeVerified(this.recoveryKey);
      if (!allowed()) throw barrierError();
      // 2. Punto de confirmación: la sesión se reescribe sin etiqueta
      try {
        await this.base.setItem(this.sessionKey, plain);
      } catch {
        // La escritura pudo llegar o no: decide lo que quedó en disco
        const after = await this.base.readItem(this.sessionKey).catch(() => null);
        if (!(after?.state === 'present' && after.value === plain)) throw barrierError();
      }
      // Una notificación más reciente puede haberse intercalado durante la escritura final.
      if (account !== null && this.pendingPasswordChanges.get(account) === pending) {
        this.pendingPasswordChanges.delete(account);
      }
    } catch {
      throw barrierError();
    }
    // Confirmada: ningún fallo posterior la convierte en provisional
    this.ownMarker = null;
  }

  private async invalidateNow(): Promise<void> {
    this.ownMarker = null;
    // 1. Marca verificada: si el proceso muere ahora, la sesión sigue bloqueada
    await this.writeVerified(this.barrierKey, newMarker());
    // 2. Borrar la sesión y comprobarlo (una dañada ya la descartó el plugin)
    try {
      await this.base.removeItem(this.sessionKey);
      const session = await this.base.readItem(this.sessionKey);
      if (session.state === 'present') throw barrierError();
    } catch {
      // La marca, si se pudo escribir, mantiene el bloqueo
      throw barrierError();
    }
    // 3. Sin sesión que proteger, se retiran las marcas
    await this.removeVerified(this.barrierKey);
    await this.removeVerified(this.recoveryKey).catch(() => undefined);
    this.quarantined = false;
    this.signOutMarker = null;
  }

  private passwordChangedKey(userId: string): string {
    return `${this.sessionKey}:password-changed:${encodeURIComponent(userId)}`;
  }

  private async writeVerified(key: string, value: string): Promise<boolean> {
    try {
      await this.base.setItem(key, value);
      const read = await this.base.readItem(key);
      return read.state === 'present' && read.value === value;
    } catch {
      return false;
    }
  }

  private async removeVerified(key: string): Promise<void> {
    try {
      await this.base.removeItem(key);
      const after = await this.base.readItem(key);
      if (after.state !== 'absent') throw barrierError();
    } catch {
      throw barrierError();
    }
  }
}
