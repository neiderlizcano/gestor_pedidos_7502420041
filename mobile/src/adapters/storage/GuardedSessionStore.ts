import { AuthError } from '../../domain/exceptions/AuthError';
import type { BarrierState, SessionBarrier } from '../../domain/ports/out/SessionBarrier';
import type { InspectableSessionStore, SessionStore, StoredItem } from '../../domain/ports/out/SessionStore';

const MARKER_PREFIX = 'provisional-v1:';
// Formato estricto: cualquier otra cosa es una marca dañada
const MARKER_FORMAT = /^provisional-v1:[A-Za-z0-9-]{8,64}$/;
const barrierError = () => new AuthError('STORAGE', 'No se pudo confirmar la barrera de sesión provisional.');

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

/**
 * Almacenamiento que usa directamente el SDK de Supabase, con la barrera de sesión provisional.
 *
 * Para el SDK (SessionStore): la clave de sesión solo se entrega si la barrera está ausente y
 * verificada, o si es la marca de la operación en curso en este proceso. Con una marca ajena
 * (un login que no llegó a confirmarse, por ejemplo tras un cierre inesperado), dañada o
 * ilegible, el SDK recibe null: no puede leer, restaurar ni renovar esa sesión. No llama nunca
 * al SDK (sin recursión).
 *
 * Etiqueta en el registro: mientras una operación tiene la barrera, la sesión que escribe el SDK
 * se guarda con la marca delante, en el mismo registro (cifrado en Android). Así el carácter
 * provisional viaja con los datos, en una sola escritura atómica: aunque la marca aparte se pierda
 * (dañada y descartada) y no se pueda reponer ni borrar la sesión, el registro sigue diciendo que
 * es provisional y ninguna instancia posterior la restaura.
 *
 * Punto de confirmación (commit): 1) se retira la marca aparte y se comprueba (la sesión sigue
 * etiquetada, no restaurable); 2) la sesión se reescribe sin etiqueta con escritura verificada.
 * Esa reescritura es el punto de confirmación: antes, nada es restaurable; después, la sesión está
 * confirmada. Un cierre inesperado en cualquier punto deja uno de los dos estados, nunca otro.
 *
 * Para el servicio (SessionBarrier): distingue barrera ausente, provisional válida e incierta.
 * Una marca dañada solo se ve una vez en Android (el plugin la descarta al leerla), así que al
 * detectarla se deja otra marca de inmediato y el proceso la recuerda hasta invalidar.
 *
 * Exclusión: el SDK (al arrancar) y el servicio (initialize) leen la barrera a la vez. Todas las
 * operaciones sobre ella (inspect, arm, commit, invalidate y la lectura de la sesión para el SDK)
 * se ejecutan de una en una. Así ninguna lectura cae entre el descarte de una marca dañada y su
 * reposición, y la comprobación de la barrera y la lectura de la sesión son atómicas.
 *
 * Todo vive en el mismo almacenamiento que la sesión: en Android, el cifrado con el Keystore y la
 * invalidación persistente de C4-03B, sin cambios.
 */
export class GuardedSessionStore implements SessionStore, SessionBarrier {
  // Marca de la operación en curso en este proceso (la única que puede leer su sesión provisional)
  private ownMarker: string | null = null;
  // Se vio una marca dañada: hasta invalidar, todo se trata como incierto
  private quarantined = false;
  // Cola de exclusión de las operaciones sobre la barrera
  private lock: Promise<void> = Promise.resolve();

  constructor(
    private readonly base: InspectableSessionStore,
    readonly sessionKey: string,
    readonly barrierKey: string,
  ) {}

  // --- SessionStore (SDK)

  async getItem(key: string): Promise<string | null> {
    if (key !== this.sessionKey) return this.base.getItem(key);
    // Comprobación y lectura en la misma sección exclusiva
    return this.exclusive(async () => {
      const barrier = await this.inspectNow();
      if (barrier.kind === 'absent' || (barrier.kind === 'provisional' && barrier.ownedHere)) {
        const stored = await this.base.getItem(key);
        if (stored === null) return null;
        const tag = tagOf(stored);
        if (tag === null) return stored;
        // Etiquetada: solo la ve la operación que la escribió
        return tag === this.ownMarker ? untagged(stored) : null;
      }
      // Sesión provisional ajena o estado incierto: el SDK no la ve
      return null;
    });
  }

  setItem(key: string, value: string): Promise<void> {
    if (key !== this.sessionKey) return this.base.setItem(key, value);
    // Con una operación en curso, lo que escribe el SDK queda etiquetado como provisional
    return this.exclusive(() =>
      this.base.setItem(key, this.ownMarker ? tagged(this.ownMarker, value) : value),
    );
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
    return this.exclusive(() => this.armNow());
  }

  commit(): Promise<void> {
    return this.exclusive(() => this.commitNow());
  }

  close(): void {
    this.ownMarker = null;
  }

  invalidate(): Promise<void> {
    return this.exclusive(() => this.invalidateNow());
  }

  // --- Implementación (siempre dentro de exclusive)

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
    await this.quarantine();
    return { kind: 'uncertain', cause: 'damaged' };
  }

  // Sin marca aparte, decide la etiqueta del propio registro de sesión
  private async sessionRecordState(): Promise<BarrierState> {
    let session: StoredItem;
    try {
      session = await this.base.readItem(this.sessionKey);
    } catch {
      return { kind: 'uncertain', cause: 'unreadable' };
    }
    if (session.state === 'present') {
      const tag = tagOf(session.value);
      if (tag !== null) return { kind: 'provisional', ownedHere: tag === this.ownMarker };
    }
    // Sin sesión, sesión dañada (ya descartada por el plugin) o sesión confirmada sin etiqueta
    return { kind: 'absent' };
  }

  private async armNow(): Promise<void> {
    const marker = newMarker();
    if (!(await this.writeVerified(marker))) throw barrierError();
    this.ownMarker = marker;
  }

  private async commitNow(): Promise<void> {
    try {
      // 1. Se retira la marca aparte; la sesión sigue etiquetada y no es restaurable
      await this.base.removeItem(this.barrierKey);
      const after = await this.base.readItem(this.barrierKey);
      if (after.state !== 'absent') throw barrierError();
      // 2. Punto de confirmación: la sesión se reescribe sin etiqueta y se comprueba
      const session = await this.base.readItem(this.sessionKey);
      if (session.state === 'present') {
        const tag = tagOf(session.value);
        if (tag !== null) {
          if (tag !== this.ownMarker) throw barrierError();
          const plain = untagged(session.value);
          await this.base.setItem(this.sessionKey, plain);
          const written = await this.base.readItem(this.sessionKey);
          if (written.state !== 'present' || written.value !== plain) throw barrierError();
        }
      }
    } catch {
      throw barrierError();
    }
    this.ownMarker = null;
  }

  private async invalidateNow(): Promise<void> {
    this.ownMarker = null;
    // 1. Marca ajena verificada: si el proceso muere ahora, la sesión sigue bloqueada
    await this.writeVerified(newMarker());
    // 2. Borrar la sesión y comprobarlo (una dañada ya la descartó el plugin)
    try {
      await this.base.removeItem(this.sessionKey);
      const session = await this.base.readItem(this.sessionKey);
      if (session.state === 'present') throw barrierError();
    } catch {
      // La marca, si se pudo escribir, mantiene el bloqueo
      throw barrierError();
    }
    // 3. Sin sesión que proteger, se retira la marca
    try {
      await this.base.removeItem(this.barrierKey);
      const after = await this.base.readItem(this.barrierKey);
      if (after.state !== 'absent') throw barrierError();
    } catch {
      // Una marca residual sin sesión solo provoca otra invalidación vacía
      throw barrierError();
    }
    this.quarantined = false;
  }

  private async quarantine(): Promise<void> {
    this.quarantined = true;
    this.ownMarker = null;
    await this.writeVerified(newMarker());
  }

  private async writeVerified(marker: string): Promise<boolean> {
    try {
      await this.base.setItem(this.barrierKey, marker);
      const read = await this.base.readItem(this.barrierKey);
      return read.state === 'present' && read.value === marker;
    } catch {
      return false;
    }
  }
}
