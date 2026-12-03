import { AuthError, isAuthError } from '../../domain/exceptions/AuthError';
import {
  hasVerifiableExpiry, isSessionExpired, isSessionValidAt,
  type AuthSession, type RemoteSignOut, type SessionState, type SignOutResult, type SignUpResult,
} from '../../domain/model/AuthSession';
import type { AuthGateway, CurrentSessionOptions } from '../../domain/ports/out/AuthGateway';
import type { BarrierState, SessionBarrier, StoredAccount } from '../../domain/ports/out/SessionBarrier';
import type { AuthUseCases, SessionStateListener } from '../ports/in/auth-use-cases';

const storageError = () => new AuthError('STORAGE', 'No se pudo confirmar el almacenamiento de la sesión.');
const timeoutError = () => new AuthError('TIMEOUT', 'La operación de autenticación tardó demasiado.');
const cancelledError = () => new AuthError('TIMEOUT', 'La operación venció en espera y no se ejecutó.');
const notSentError = () => new AuthError('TIMEOUT', 'La operación venció antes de llamar al proveedor y no se envió.');
const unverifiableError = () => new AuthError('SESSION_EXPIRED', 'La sesión no tiene un vencimiento válido.');
const passwordChangedError = () => new AuthError('SESSION_EXPIRED', 'La contraseña de la cuenta cambió: hay que iniciar sesión de nuevo.');
const unconfirmedError = () =>
  new AuthError('STORAGE', 'No se pudo confirmar a tiempo el estado de autorización guardado.');

// Espera máxima para confirmar la retirada de la marca de autorización pendiente
const DEFAULT_RECOVERY_WRITE_TIMEOUT_MS = 5_000;

/**
 * Margen en el que el proveedor puede renovar por su cuenta al leer la sesión. supabase-js 2.119
 * renueva cuando faltan 90 s o menos (EXPIRY_MARGIN_MS); se añaden 30 s (un ciclo de su renovador
 * automático) y, al usarlo, el plazo de la operación. Fuera de él la lectura no usa la red.
 */
export const PROVIDER_RENEWAL_MARGIN_MS = 120_000;

export interface AuthServiceOptions {
  // Reloj del dispositivo en milisegundos (inyectable en pruebas)
  readonly now?: () => number;
  // Plazo máximo de cada operación desde que se pide; 0 lo desactiva
  readonly operationTimeoutMs?: number;
  /**
   * Espera máxima para confirmar la retirada de la marca de autorización pendiente (punto de
   * confirmación de recover() y de una renovación en plazo). Sin confirmación a tiempo, quien llama
   * recibe STORAGE y este proceso no concede acceso; 0 espera sin límite.
   */
  readonly recoveryWriteTimeoutMs?: number;
  // Programa una tarea; devuelve la función que la cancela
  readonly schedule?: (task: () => void, delayMs: number) => () => void;
  /**
   * Barrera de sesión provisional. En la app es el almacenamiento protegido que usa el SDK
   * (createSupabaseAuth). Sin ella se usa una barrera del proceso, sin persistencia (pruebas).
   */
  readonly sessionBarrier?: SessionBarrier;
}

const defaultSchedule = (task: () => void, delayMs: number) => {
  const id = setTimeout(task, delayMs);
  return () => clearTimeout(id);
};

// setTimeout no admite esperas mayores de unos 24,8 días
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Barrera sin persistencia, solo para usar el servicio sin almacenamiento real (pruebas con una
 * pasarela simulada o configuración ausente). La app usa GuardedSessionStore.
 */
class ProcessSessionBarrier implements SessionBarrier {
  private armed = false;
  constructor(private readonly readStored: () => Promise<unknown>) {}
  async inspect(): Promise<BarrierState> {
    return this.armed ? { kind: 'provisional', ownedHere: false } : { kind: 'absent' };
  }
  async arm(): Promise<void> {
    this.armed = true;
  }
  async commit(): Promise<void> {
    this.armed = false;
  }
  close(): void {}
  async invalidate(): Promise<void> {
    this.armed = false;
  }
  async fenceForSignOut(): Promise<boolean> {
    this.armed = true;
    return true;
  }
  openForSignOut(): void {}
  // Sin persistencia, la recuperación pendiente solo vive en memoria (awaitingRecovery)
  async requireRecovery(): Promise<void> {}
  async clearRecovery(begin?: () => boolean): Promise<void> {
    if (begin && !begin()) throw storageError();
  }
  async hasStoredSession(): Promise<boolean> {
    return (await this.readStored().catch(() => undefined)) !== null;
  }
  // Sin persistencia: I5 solo se aplica en memoria (operaciones y publicación)
  async recordPasswordChange(): Promise<boolean> {
    return false;
  }
  async clearPasswordChange(): Promise<void> {}
  async storedAccount(): Promise<StoredAccount> {
    try {
      const stored = (await this.readStored()) as { user?: { id?: string } } | null;
      return stored ? { kind: 'present', userId: stored.user?.id ?? null } : { kind: 'absent' };
    } catch {
      return { kind: 'unreadable' };
    }
  }
}

/**
 * Ciclo de vida de una operación en cola:
 * - queued: en espera. Si vence aquí pasa a cancelled y nunca se ejecuta.
 * - running: en curso. Si vence (por el temporizador o por el reloj) pasa a abandoned: quien
 *   llama recibe TIMEOUT y su resultado no puede conceder acceso.
 * - committing: empezó la confirmación de un login o registro, dentro del plazo. Desde aquí el
 *   plazo ya no la interrumpe: quien llama recibe el resultado real de la confirmación (éxito o
 *   error), nunca un TIMEOUT de una sesión que pueda quedar confirmada.
 * - done: terminó dentro del plazo.
 */
type OperationStatus = 'queued' | 'running' | 'committing' | 'done' | 'cancelled' | 'abandoned';

/**
 * Origen de la operación:
 * - explicit: la pide la persona usuaria (entrar, registrarse, salir, «Reintentar»);
 * - automatic: la pide la app (arranque, navegación, vencimiento, volver al primer plano);
 * - event: aviso del SDK. Solo lee lo guardado: nunca renueva ni concede acceso tras un TIMEOUT.
 */
type OperationKind = 'explicit' | 'automatic' | 'event';

class Operation {
  status: OperationStatus = 'queued';
  // Ya usó su única renovación forzada de una sesión sin vencimiento comprobable
  forcedRefreshUsed = false;
  // La sesión quedó confirmada (punto de confirmación iniciado en plazo y completado)
  committed = false;
  // La marca de autorización pendiente está en disco por esta operación: puede usar la red
  authorizationPending = false;
  // Escritura de esa marca (una por operación): true si quedó verificada
  intentWrite: Promise<boolean> | null = null;
  // La confirmación se dio por no confirmada (STORAGE): si aún no empezó, ya no empieza
  confirmationAbandoned = false;

  constructor(
    readonly kind: OperationKind,
    // Vencimiento absoluto (reloj del dispositivo), fijado al pedir la operación; null sin plazo
    readonly deadlineAt: number | null,
    // Orden de petición (creciente): distingue lo pedido antes y después de un cambio de contraseña
    readonly seq: number,
  ) {}
}

/**
 * Coordina el estado de sesión. El SDK de Supabase es la única autoridad que renueva tokens.
 * - Cola: las operaciones se ejecutan una tras otra; el estado visible sale de lo guardado.
 * - Vigencia: solo una sesión con vencimiento finito y futuro da acceso. Vencer no borra nada.
 * - Plazo absoluto: fijado al pedir la operación y comprobado al salir de la cola, justo antes
 *   del proveedor y al completar. Aunque el temporizador se retrase, una operación vencida no
 *   envía credenciales ni concede acceso.
 * - Sesión provisional: un login o registro escribe y verifica una barrera persistente antes de
 *   llamar al proveedor. El SDK usa un almacenamiento protegido que no le entrega una sesión
 *   provisional ajena ni incierta.
 *
 * Invariantes (lo informado coincide con lo que restaura una instancia nueva):
 * - I1 login/registro: el resultado es signedIn si y solo si la sesión quedó confirmada en disco.
 *   El punto de confirmación es la reescritura de la sesión sin etiqueta; nada posterior la
 *   convierte en error, y si esa escritura falla decide lo que quedó en disco.
 * - I2 logout: desde que se pide, una marca persistente (escrita sin esperar a la cola) impide
 *   restaurar la sesión, aunque el cierre venza o el proceso termine. Ningún plazo de otra
 *   operación sustituye 'signingOut'.
 * - I3 red: ninguna operación de red que pueda crear o renovar una sesión (login, registro,
 *   refresh, renovación forzada) empieza con el plazo vencido. La revocación sí puede empezar
 *   después: solo reduce el acceso y es parte de la limpieza.
 * - I4 autorización persistente (marca de recuperación, <sesión>:recovery). La autorización de la
 *   app es independiente de que el SDK tenga tokens: con la marca en disco ninguna instancia
 *   concede acceso sin una recuperación explícita (recover o login nuevo) que termine bien.
 *   I4a escritura previa: una operación que lee la sesión a través del proveedor cuando este puede
 *   renovarla escribe y verifica la marca ANTES de cualquier petición. Si no puede escribirla,
 *   no envía nada (STORAGE). Así, si la renovación pudo empezar, la marca ya está en disco cuando
 *   la operación vence, se informa TIMEOUT o el proceso muere: nunca se escribe después.
 *   Una operación que vence sin haber enviado nada (en la cola, leyendo el almacenamiento o
 *   escribiendo la marca) no deja marca nueva: la sesión confirmada no cambió. Si escribió la
 *   marca tarde, la retira antes de soltar la cola (si no puede, queda: falla cerrado).
 *   I4b confirmación: retirar la marca (verificado) es el punto de confirmación de recover() y de
 *   una renovación terminada en plazo. Empieza solo dentro del plazo (comprobado en la sección
 *   exclusiva del almacenamiento) y desde entonces el plazo no la interrumpe. Si falla o no se
 *   confirma en recoveryWriteTimeoutMs: STORAGE, sin acceso en este proceso y sin informar éxito.
 *   Una confirmación que termina después de ese STORAGE no cambia el estado de este proceso; la
 *   siguiente apertura sigue lo que haya en disco. Si aún no había empezado, ya no empieza.
 *   I4c respuestas antiguas: solo la operación en curso (serializada por la cola) escribe o retira
 *   la marca. Una operación que vence en la cola no escribe nada, así que no puede deshacer el
 *   resultado confirmado de una operación posterior.
 *   I3 (refresh del SDK): mientras una operación de la app espera al proveedor, la primera petición
 *   que emite sesión solo sale si la marca está en disco y el plazo no venció (SessionRequestGate);
 *   los reintentos del SDK de esa misma renovación sí salen. Fuera de una operación de la app, las
 *   renovaciones automáticas del SDK no tienen ese plazo y no conceden acceso.
 * - Renovación: los avisos del SDK solo releen lo guardado (sin renovar), así que
 *   TOKEN_REFRESHED nunca inicia otra renovación. La renovación forzada de una sesión sin
 *   vencimiento comprobable es, como mucho, una por operación no originada por un aviso.
 * - Cierre de sesión: 'signingOut' desde que se pide; nada vuelve a mostrar contenido privado.
 * - I5 cambio de contraseña confirmado (closeSessionsOf). Invariante: desde que la app sabe que
 *   la contraseña de la cuenta U cambió, ninguna sesión de U obtenida por una operación pedida
 *   antes llega a ser visible, confirmada ni restaurable; solo una operación posterior puede volver
 *   a hacer efectiva una sesión de U. Se aplica en los tres puntos donde una sesión se hace efectiva:
 *   - restaurar: registro persistente de U, escrito en el acto (SessionBarrier.recordPasswordChange);
 *     una sesión de U no se restaura mientras exista;
 *   - confirmar: el login (commit) y la retirada de la marca de recuperación (clearRecovery)
 *     consultan, dentro de la sección exclusiva y justo antes de su escritura, si la operación es
 *     anterior al cambio; si lo es, no confirman;
 *   - mostrar: publish nunca muestra 'signedIn' de U a una operación anterior (SESSION_EXPIRED).
 *   La sesión guardada de U se cierra con las garantías de I2 solo si se identifica como de U (visible
 *   o leída en la cola); una lectura fallida no se trata como ausencia ni como otra cuenta: no se
 *   borra nada y el registro impide restaurarla. Las demás cuentas y las operaciones posteriores no
 *   cambian.
 */
export class AuthApplicationService implements AuthUseCases {
  private current: SessionState = { status: 'initializing' };
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<SessionStateListener>();
  private unsubscribeGateway: (() => void) | null = null;
  // Hay un cierre de sesión sin confirmar en este proceso
  private pendingInvalidation = false;
  // Hubo un TIMEOUT: el acceso solo vuelve con una operación explícita que termine bien
  private awaitingRecovery = false;
  // Operación que se está ejecutando ahora (la cola garantiza que hay como mucho una)
  private running: Operation | null = null;
  // Cierres de sesión pedidos y aún sin terminar: mientras haya alguno, solo ellos fijan el estado
  private readonly signOuts = new Set<Operation>();
  private cancelExpiryTimer: (() => void) | null = null;
  private readonly now: () => number;
  private readonly operationTimeoutMs: number;
  private readonly recoveryWriteTimeoutMs: number;
  private readonly schedule: (task: () => void, delayMs: number) => () => void;
  private readonly barrier: SessionBarrier;
  // Número de la última operación pedida
  private sequence = 0;
  // I5: por cuenta, la primera operación posterior al último cambio de contraseña confirmado
  private readonly passwordChangedFrom = new Map<string, number>();

  constructor(
    private readonly gateway: AuthGateway,
    options: AuthServiceOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.operationTimeoutMs = options.operationTimeoutMs ?? 0;
    this.recoveryWriteTimeoutMs = options.recoveryWriteTimeoutMs ?? DEFAULT_RECOVERY_WRITE_TIMEOUT_MS;
    this.schedule = options.schedule ?? defaultSchedule;
    this.barrier = options.sessionBarrier ?? new ProcessSessionBarrier(() => this.readStored());
  }

  get state(): SessionState {
    return this.current;
  }

  initialize(): Promise<SessionState> {
    this.unsubscribeGateway ??= this.gateway.onSessionChange(() => {
      // El aviso solo programa una lectura de lo guardado
      void this.enqueue((op) => this.reconcile(op), { kind: 'event' }).catch(() => undefined);
    });
    return this.enqueue((op) => this.reconcile(op), { kind: 'automatic' });
  }

  revalidate(): Promise<SessionState> {
    return this.enqueue((op) => this.revalidateWith(op), { kind: 'automatic' });
  }

  recover(): Promise<SessionState> {
    return this.enqueue((op) => this.revalidateWith(op), { kind: 'explicit' });
  }

  signIn(email: string, password: string): Promise<SessionState> {
    return this.enqueue(async (op) => {
      const stored = await this.startSession(op, () => this.gateway.signInWithPassword(email, password));
      // Si hay un cierre pendiente se devuelve lo visible ('signingOut'), no la sesión
      return this.publish(this.toState(stored));
    }, { kind: 'explicit' });
  }

  signUp(email: string, password: string): Promise<SignUpResult> {
    return this.enqueue(async (op): Promise<SignUpResult> => {
      const stored = await this.startSession(op, () => this.gateway.signUp(email, password));
      // Sin sesión: confirmación por correo pendiente (o correo ya registrado; no se distingue)
      if (!stored) return { status: 'confirmationRequired', email };
      this.publish(this.toState(stored));
      return { status: 'signedIn', session: stored };
    }, { kind: 'explicit' });
  }

  signOut(): Promise<SignOutResult> {
    const op = this.createOperation('explicit');
    this.signOuts.add(op);
    // Barrera inmediata: aunque el cierre espere en la cola, ya no se muestra nada privado
    this.apply({ status: 'signingOut' });
    // I2: constancia persistente en el acto, sin esperar a la cola
    const fenced = this.barrier.fenceForSignOut().catch(() => false);
    const finish = () => {
      this.signOuts.delete(op);
      // Venció en espera: la intención de salir se mantiene y el próximo intento invalida
      if (op.status === 'cancelled') this.pendingInvalidation = true;
      // Defensa: la barrera nunca queda puesta sin un cierre en curso
      if (this.signOuts.size === 0 && this.current.status === 'signingOut') {
        const timedOut = op.status === 'cancelled' || op.status === 'abandoned';
        this.apply({ status: 'unavailable', reason: timedOut ? 'TIMEOUT' : 'STORAGE' });
      }
    };
    return this.enqueue(() => this.runSignOut(fenced), { op, onFinish: finish });
  }

  /**
   * I5. En el acto, antes de cualquier espera: todo lo pedido hasta ahora queda como anterior al
   * cambio (en memoria) y empieza la escritura del registro persistente de la cuenta. Después:
   * - si la sesión visible es de esa cuenta, signOut (marca persistente inmediata, I2);
   * - si no, un cierre condicional en la cola, detrás de lo pendiente, que identifica lo guardado.
   * La identidad solo sale de la sesión visible o de lo guardado, nunca de una sesión anterior.
   */
  async closeSessionsOf(userId: string): Promise<void> {
    const from = this.sequence + 1;
    this.passwordChangedFrom.set(userId, from);
    const recorded = this.barrier.recordPasswordChange(userId).catch(() => false);
    const state = this.current;
    let closed: Promise<boolean>;
    if (state.status === 'signedIn' && state.session.user.id === userId) {
      closed = this.signOut().then(() => true, () => false);
    } else {
      // Sin plazo: siempre llega a ejecutarse, aunque la cola vaya lenta
      const op = new Operation('automatic', null, ++this.sequence);
      closed = this.enqueue((running) => this.closeIfStoredIs(running, userId), { op }).catch(() => false);
    }
    const [, done] = await Promise.all([recorded, closed]);
    // Todo lo anterior al cambio ya terminó (iba antes en la cola) y no queda sesión de esa cuenta:
    // el registro ya no protege nada. Si un cambio más reciente lo sustituyó, se conserva
    if (done) await this.barrier.clearPasswordChange(userId, () => this.passwordChangedFrom.get(userId) === from);
  }

  subscribe(listener: SessionStateListener): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  // I5: operación pedida antes del último cambio de contraseña confirmado de esa cuenta
  private beforePasswordChange(op: Operation | null, userId: string): boolean {
    const from = this.passwordChangedFrom.get(userId);
    return op !== null && from !== undefined && op.seq < from;
  }

  /**
   * I5: cierre condicional (en la cola, tras todo lo pedido antes del cambio). Solo cierra una
   * sesión guardada identificada como de esa cuenta. Sin sesión, de otra cuenta, sin identificar o
   * ilegible: no toca nada (el registro persistente impide restaurar una sesión de esa cuenta).
   */
  // Resuelve true si no queda sesión de esa cuenta (cerrada, ausente o de otra cuenta)
  private async closeIfStoredIs(op: Operation, userId: string): Promise<boolean> {
    const account = await this.barrier.storedAccount().catch(() => ({ kind: 'unreadable' as const }));
    if (account.kind === 'unreadable') return false;
    if (account.kind === 'absent' || (account.userId !== null && account.userId !== userId)) return true;
    // Sin identificar (valor que el SDK tampoco puede usar): no se toca
    if (account.userId === null) return false;
    this.signOuts.add(op);
    this.apply({ status: 'signingOut' });
    const fenced = this.barrier.fenceForSignOut().catch(() => false);
    try {
      await this.runSignOut(fenced);
      return true;
    } catch {
      // runSignOut ya publicó el estado (unavailable) y la marca mantiene el bloqueo
      return false;
    } finally {
      this.signOuts.delete(op);
      if (this.signOuts.size === 0 && this.current.status === 'signingOut') {
        this.apply({ status: 'unavailable', reason: 'STORAGE' });
      }
    }
  }

  private revalidateWith(op: Operation): Promise<SessionState> {
    // Con el token vencido se oculta el contenido privado hasta confirmar una sesión vigente
    if (this.current.status === 'signedIn' && isSessionExpired(this.current.session, this.now())) {
      this.publish({ status: 'refreshing' });
    }
    return this.reconcile(op);
  }

  /**
   * Login o registro protegido por la barrera persistente. Orden:
   * 1. comprobaciones previas y plazo; 2. barrera escrita y verificada (si no, no se envía nada);
   * 3. plazo justo antes del proveedor; 4. llamada (el SDK guarda la sesión etiquetada como
   * provisional); 5. persistencia confirmada (lectura sin renovar); 6. vigencia; 7. último control
   * del plazo; 8. confirmación (marca retirada y sesión reescrita sin etiqueta).
   * El punto de confirmación empieza en el paso 8 y el plazo ya no lo interrumpe: lo informado a
   * quien llama coincide siempre con lo que queda restaurable. Si algo falla antes o durante la
   * confirmación, la sesión sigue etiquetada (no restaurable) y se invalida.
   */
  private async startSession(op: Operation, call: () => Promise<AuthSession | null>): Promise<AuthSession | null> {
    await this.ensureCanStartSession(op);
    await this.assertBeforeProvider(op);
    await this.barrier.arm();
    try {
      let session: AuthSession | null;
      try {
        await this.assertBeforeProvider(op);
        session = await this.callProvider(call);
      } catch (error) {
        // Sin respuesta válida el SDK no guarda nada, salvo una escritura a medias (STORAGE)
        if (isAuthError(error) && error.code === 'STORAGE') await this.invalidateProvisional();
        else await this.releaseUnused();
        throw error;
      }
      if (!session) {
        // Registro pendiente de confirmación: no hay sesión que proteger
        await this.releaseUnused();
        if (this.isAbandoned(op)) throw timeoutError();
        return null;
      }

      const stored = await this.confirmStored(session);
      if (!stored) return await this.rejectProvisional(null, storageError());
      if (!isSessionValidAt(stored, this.now())) return await this.rejectProvisional(stored, unverifiableError());
      // Último control del plazo: vencido aquí, no se confirma nada
      if (this.isAbandoned(op)) return await this.rejectProvisional(stored, timeoutError());
      op.status = 'committing';
      try {
        // I5: la barrera pregunta, justo antes de cada escritura que confirma, si la operación es
        // anterior a un cambio de contraseña de la cuenta de la sesión
        await this.barrier.commit((account) => !this.beforePasswordChange(op, account ?? stored.user.id));
      } catch {
        op.status = 'running';
        const error = this.beforePasswordChange(op, stored.user.id) ? passwordChangedError() : storageError();
        return await this.rejectProvisional(stored, error);
      }
      op.status = 'running';
      // I5 también puede llegar mientras el almacenamiento completa la escritura final.
      if (this.beforePasswordChange(op, stored.user.id)) {
        return await this.rejectProvisional(stored, passwordChangedError());
      }
      op.committed = true;
      return stored;
    } finally {
      this.barrier.close();
    }
  }

  // No se guardó sesión: se retira la barrera (si no se puede, la próxima lectura la invalida)
  private async releaseUnused(): Promise<void> {
    await this.barrier.commit().catch(() => undefined);
  }

  /**
   * La sesión provisional no se confirma: se revoca si es vigente (el SDK puede leerla sin
   * renovarla) y se invalida en el almacenamiento. Si no se puede, queda bloqueada.
   */
  private async rejectProvisional(stored: AuthSession | null, error: AuthError): Promise<never> {
    // Revocación de la sesión que no se confirma (solo reduce el acceso: vale también fuera de plazo)
    if (stored && isSessionValidAt(stored, this.now())) await this.gateway.signOut().catch(() => undefined);
    await this.invalidateProvisional();
    // Persistencia o barrera sin confirmar: se mantiene el bloqueo hasta reintentar la invalidación
    if (error.code === 'STORAGE') this.markStorageFailure();
    throw error;
  }

  private async invalidateProvisional(): Promise<void> {
    try {
      await this.barrier.invalidate();
      if ((await this.readStored()) !== null) throw storageError();
    } catch {
      this.markStorageFailure();
    }
  }

  private async runSignOut(fenced: Promise<boolean>): Promise<SignOutResult> {
    this.pendingInvalidation = true;
    const isFenced = await fenced;
    let remoteSignOut: RemoteSignOut;
    // La marca del cierre oculta la sesión; este cierre la lee solo para revocarla
    if (isFenced) this.barrier.openForSignOut();
    try {
      remoteSignOut = await this.gateway.signOut();
    } catch (error) {
      // Solo llega aquí un fallo del borrado local: la marca (si quedó) mantiene el bloqueo
      this.publish({ status: 'unavailable', reason: 'STORAGE' });
      throw isAuthError(error) && error.code === 'STORAGE' ? error : storageError();
    } finally {
      this.barrier.close();
    }
    // Borrado comprobado sin el proveedor y retirada de las marcas
    try {
      await this.barrier.invalidate();
    } catch {
      this.publish({ status: 'unavailable', reason: 'STORAGE' });
      throw storageError();
    }
    // El cierre se confirma leyendo de nuevo lo guardado
    let stored: AuthSession | null;
    try {
      stored = await this.readStored();
    } catch (error) {
      this.publish({ status: 'unavailable', reason: isAuthError(error) ? error.code : 'STORAGE' });
      throw isAuthError(error) ? error : storageError();
    }
    if (stored !== null) {
      this.publish({ status: 'unavailable', reason: 'STORAGE' });
      throw storageError();
    }
    this.pendingInvalidation = false;
    this.publish({ status: 'signedOut' });
    // Con 'unconfirmed' la sesión local está cerrada, pero el servidor no confirmó la revocación
    return { localSession: 'closedAndVerified', remoteSignOut };
  }

  // Comprobaciones comunes antes de entrar o registrarse
  private async ensureCanStartSession(op: Operation): Promise<void> {
    if (this.current.status === 'initializing') await this.reconcile(op).catch(() => undefined);
    if (this.pendingInvalidation) throw storageError();
    const conflict = () => new AuthError('CONFLICT', 'Cierra la sesión actual antes de entrar con otra cuenta.');
    if (this.current.status === 'signedIn') throw conflict();
    // Con un cierre pendiente el estado visible es 'signingOut': decide lo guardado.
    // Así otra cuenta no reemplaza en silencio a la que se está cerrando.
    // La sesión que se cierra está oculta: se pregunta al almacenamiento sin abrirla
    if (this.signOuts.size > 0 && (await this.barrier.hasStoredSession())) throw conflict();
  }

  private async callProvider<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      // Una escritura a medias deja datos sin confirmar: se exige invalidarlos
      if (isAuthError(error) && error.code === 'STORAGE') this.markStorageFailure();
      throw error;
    }
  }

  // Persistencia: lo guardado (leído sin renovar) corresponde a esta cuenta; si no, null
  private async confirmStored(session: AuthSession): Promise<AuthSession | null> {
    const stored = await this.readStored().catch(() => undefined);
    return stored && stored.user.id === session.user.id ? stored : null;
  }

  /**
   * Alinea el estado visible con lo guardado. Una sesión provisional o con barrera dañada se
   * invalida en lugar de restaurarse; si la barrera no se puede leer, no se restaura ni se borra.
   */
  private async reconcile(op: Operation): Promise<SessionState> {
    // Con un cierre pedido, lo decide ese cierre (que además revoca la sesión en el servidor)
    if (this.signOuts.size > 0) return this.current;
    const barrier = await this.barrier.inspect();
    if (barrier.kind === 'uncertain' && barrier.cause === 'unreadable') {
      return this.publish({ status: 'unavailable', reason: 'STORAGE' });
    }
    if (barrier.kind === 'recoveryRequired') return this.reconcileRecovery(op);
    if (barrier.kind !== 'absent') {
      // Nunca confirmada (o sin poder saberlo): no se restaura
      try {
        await this.barrier.invalidate();
      } catch {
        return this.publish({ status: 'unavailable', reason: 'STORAGE' });
      }
    }
    if (this.pendingInvalidation) {
      // Tras un cierre fallido no se restaura nada: se reintenta la invalidación
      try {
        await this.gateway.signOut();
      } catch {
        return this.publish({ status: 'unavailable', reason: 'STORAGE' });
      }
    }
    let stored: AuthSession | null;
    const options = this.readOptions(op);
    if (options.source !== 'storage') {
      // I3: una lectura del proveedor puede renovar por red
      await this.assertBeforeProvider(op);
      // I4a: si puede renovar, la marca va a disco antes de cualquier petición
      await this.armPendingAuthorization(op);
    }
    try {
      stored = await this.gateway.currentSession(options);
    } catch (error) {
      // Terminó en plazo: el resultado es cierto y la marca previa se retira (o STORAGE)
      if (op.authorizationPending && !this.isAbandoned(op)) await this.confirmAuthorization(op);
      // Sin red la sesión guardada se conserva; el estado no da acceso privado
      const reason = isAuthError(error) ? error.code : 'UNKNOWN';
      this.publish({ status: 'unavailable', reason });
      throw error;
    }
    if (this.pendingInvalidation || barrier.kind !== 'absent') {
      if (stored) return this.publish({ status: 'unavailable', reason: 'STORAGE' });
      this.pendingInvalidation = false;
    }
    if (op.authorizationPending) await this.confirmAuthorization(op, stored?.user.id ?? null);
    return this.publish(this.toState(stored));
  }

  /**
   * I4a: la marca de autorización pendiente se escribe (verificada) antes de una lectura que puede
   * renovar. Solo se omite si el estado confirmado de este proceso es una sesión lejos de vencer:
   * el proveedor no renovará y nada cambia sin confirmación. Al arrancar (sin estado confirmado),
   * con el token vencido o cerca de vencer, o sin vencimiento comprobable, se escribe siempre.
   */
  private async armPendingAuthorization(op: Operation): Promise<void> {
    if (!this.renewalPossible()) return;
    const written = await this.writePendingAuthorization(op);
    if (this.isAbandoned(op)) {
      op.status = 'abandoned';
      throw await this.timedOut(op, notSentError());
    }
    if (written) return;
    // No se envía nada. Sin estado de autorización fiable, solo «Reintentar» devuelve el acceso
    // (un aviso del SDK con una sesión renovada por su cuenta no basta)
    this.awaitingRecovery = true;
    this.publish({ status: 'unavailable', reason: 'STORAGE' });
    throw storageError();
  }

  // Marca de autorización pendiente, escrita y verificada una sola vez por operación
  private writePendingAuthorization(op: Operation): Promise<boolean> {
    op.intentWrite ??= this.barrier.requireRecovery().then(
      () => {
        op.authorizationPending = true;
        return true;
      },
      () => false,
    );
    return op.intentWrite;
  }

  // El proveedor puede renovar al leer la sesión: salvo una sesión confirmada lejos de vencer
  private renewalPossible(): boolean {
    const state = this.current;
    if (state.status !== 'signedIn' || !hasVerifiableExpiry(state.session)) return true;
    return (state.session.expiresAt as number) - this.now() <= PROVIDER_RENEWAL_MARGIN_MS + this.operationTimeoutMs;
  }

  /**
   * I4b: punto de confirmación de la autorización: retirar la marca (verificado). Empieza solo
   * dentro del plazo (begin se evalúa en la sección exclusiva del almacenamiento) y desde entonces
   * el plazo no la interrumpe. Resultado:
   * - confirmada: la operación queda confirmada (su resultado vale aunque el plazo venza ahora);
   * - no empezó por el plazo: TIMEOUT y la marca se conserva;
   * - fallo o sin confirmar en recoveryWriteTimeoutMs: STORAGE y sin acceso en este proceso.
   */
  private async confirmAuthorization(op: Operation, account: string | null = null): Promise<void> {
    let started = false;
    let passwordChanged = false;
    const begin = () => {
      // I5: operación anterior a un cambio de contraseña de esa cuenta: la marca se conserva
      if (account !== null && this.beforePasswordChange(op, account)) {
        passwordChanged = true;
        return false;
      }
      if (op.confirmationAbandoned || this.isAbandoned(op)) return false;
      op.status = 'committing';
      started = true;
      return true;
    };
    const clearing = this.barrier.clearRecovery(begin).then(
      () => 'confirmed' as const,
      () => 'failed' as const,
    );
    const outcome = await this.boundedByConfirmation(clearing);
    if (op.status === 'committing') op.status = 'running';
    // I5: sin confirmar y sin acceso (publish lo decide); la marca mantiene la sesión sin restaurar
    if (passwordChanged) return;
    if (outcome === 'confirmed') {
      op.authorizationPending = false;
      op.committed = true;
      return;
    }
    if (outcome === 'failed' && !started) {
      op.status = 'abandoned';
      throw await this.timedOut(op, timeoutError());
    }
    // Fallida o sin confirmar: si aún no empezó, ya no empieza; si empezó, su final no cambia nada aquí
    op.confirmationAbandoned = true;
    this.awaitingRecovery = true;
    this.publish({ status: 'unavailable', reason: 'STORAGE' });
    throw outcome === 'failed' ? storageError() : unconfirmedError();
  }

  private boundedByConfirmation<T>(task: Promise<T>): Promise<T | 'unconfirmed'> {
    if (this.recoveryWriteTimeoutMs <= 0) return task;
    return new Promise((resolve) => {
      const cancel = this.schedule(() => resolve('unconfirmed'), this.recoveryWriteTimeoutMs);
      void task.then((value) => {
        cancel();
        resolve(value);
      });
    });
  }

  /**
   * I4: sesión confirmada pendiente de recuperación tras un TIMEOUT. Solo una operación explícita
   * la lee a través del proveedor (que la renueva si hace falta) y concede acceso; si termina con
   * una sesión vigente, se retira la marca. Las demás no conceden acceso ni usan la red.
   * I4b: la retirada verificada de la marca es el punto de confirmación de la recuperación.
   */
  private async reconcileRecovery(op: Operation): Promise<SessionState> {
    if (op.kind !== 'explicit') {
      this.awaitingRecovery = true;
      return this.publish({ status: 'unavailable', reason: 'TIMEOUT' });
    }
    const options = this.readOptions(op);
    await this.assertBeforeProvider(op);
    // La marca ya está en disco: esta operación puede usar la red
    op.authorizationPending = true;
    let stored: AuthSession | null;
    try {
      stored = await this.gateway.currentSession(options);
    } catch (error) {
      // Sin renovación la recuperación sigue pendiente: la marca se conserva
      const reason = isAuthError(error) ? error.code : 'UNKNOWN';
      this.publish({ status: 'unavailable', reason });
      throw error;
    }
    const next = this.toState(stored);
    // Sin sesión vigente no hay acceso que confirmar; la marca no cambia nada
    if (next.status !== 'signedIn') return this.publish(next);
    await this.confirmAuthorization(op, next.session.user.id);
    return this.publish(next);
  }

  /**
   * Cómo se lee la sesión en una reconciliación:
   * - aviso del SDK: solo lo guardado, sin renovar (TOKEN_REFRESHED no inicia otra renovación);
   * - resto: el SDK (que renueva un token vencido) y, como mucho, una renovación forzada.
   */
  private readOptions(op: Operation): CurrentSessionOptions {
    if (op.kind === 'event' || this.pendingInvalidation) return { source: 'storage' };
    const force = !op.forcedRefreshUsed;
    op.forcedRefreshUsed = true;
    return {
      source: 'provider',
      forceRefreshIfUnverifiable: force,
      // I3 e I4a: una renovación solo empieza dentro del plazo y con la marca ya en disco
      canUseNetwork: () => op.authorizationPending && !this.isAbandoned(op),
      // «Reintentar» o login: renovación real aunque el SDK guarde un fallo reciente
      retryRecentRefreshFailure: op.kind === 'explicit',
    };
  }

  // Una sesión vencida o sin vencimiento comprobable no se presenta como vigente (ni se borra)
  private toState(session: AuthSession | null): SessionState {
    if (!session) return { status: 'signedOut' };
    if (!isSessionValidAt(session, this.now())) return { status: 'unavailable', reason: 'SESSION_EXPIRED' };
    return { status: 'signedIn', session };
  }

  // Lectura de lo guardado sin renovar
  private async readStored(): Promise<AuthSession | null> {
    return this.gateway.currentSession({ source: 'storage' });
  }

  private markStorageFailure(): void {
    this.pendingInvalidation = true;
    this.publish({ status: 'unavailable', reason: 'STORAGE' });
  }

  // --- Cola y plazos

  private createOperation(kind: OperationKind): Operation {
    return new Operation(kind, this.operationTimeoutMs > 0 ? this.now() + this.operationTimeoutMs : null, ++this.sequence);
  }

  private isExpired(op: Operation): boolean {
    return op.deadlineAt !== null && this.now() >= op.deadlineAt;
  }

  // Abandonada por el temporizador o, si este se retrasa, por el reloj
  private isAbandoned(op: Operation): boolean {
    return op.status === 'abandoned' || (op.status === 'running' && this.isExpired(op));
  }

  // Última comprobación antes de llamar al proveedor: vencida, no se envía nada
  private async assertBeforeProvider(op: Operation): Promise<void> {
    if (!this.isAbandoned(op)) return;
    op.status = 'abandoned';
    throw await this.timedOut(op, notSentError());
  }

  private enqueue<T>(
    operation: (op: Operation) => Promise<T>,
    { kind = 'explicit', op = this.createOperation(kind), onFinish }: { kind?: OperationKind; op?: Operation; onFinish?: () => void } = {},
  ): Promise<T> {
    const run = this.queue.then(() => this.runOperation(op, operation, onFinish));
    // La cola espera a la operación real, aunque quien llama ya haya recibido TIMEOUT
    this.queue = run.catch(() => undefined);
    return this.withDeadline(op, run, onFinish);
  }

  private async runOperation<T>(op: Operation, operation: (op: Operation) => Promise<T>, onFinish?: () => void): Promise<T> {
    // Venció antes de empezar: no se ejecuta (onFinish ya se llamó al cancelarla)
    if (op.status === 'cancelled') throw cancelledError();
    // Plazo al iniciar: el temporizador pudo retrasarse
    if (this.isExpired(op)) {
      op.status = 'cancelled';
      const outcome = this.timedOut(op, cancelledError());
      onFinish?.();
      throw await outcome;
    }
    op.status = 'running';
    this.running = op;
    try {
      let result: T;
      try {
        result = await operation(op);
      } catch (error) {
        // Fuera de plazo: un TIMEOUT, o cualquier fallo con la marca pendiente en disco, es TIMEOUT
        const late = isAuthError(error) && (error.code === 'TIMEOUT' || (op.authorizationPending && error.code !== 'STORAGE'));
        if (late && !op.committed && this.isAbandoned(op)) {
          op.status = 'abandoned';
          throw await this.timedOut(op, error.code === 'TIMEOUT' ? error : timeoutError());
        }
        throw error;
      }
      // Plazo al completar: fuera de plazo el resultado no vale (salvo una sesión ya confirmada)
      if (!op.committed && this.isAbandoned(op)) {
        op.status = 'abandoned';
        throw await this.timedOut(op, timeoutError());
      }
      // Una operación explícita que termina bien es la recuperación tras un TIMEOUT
      if (op.kind === 'explicit') this.awaitingRecovery = false;
      return result;
    } finally {
      // I4c: la cola no avanza con una escritura de la marca de esta operación aún pendiente
      if (op.intentWrite) await op.intentWrite;
      this.running = null;
      if (op.status === 'running') op.status = 'done';
      onFinish?.();
    }
  }

  private withDeadline<T>(op: Operation, run: Promise<T>, onFinish?: () => void): Promise<T> {
    const { deadlineAt } = op;
    if (deadlineAt === null) return run;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cancel = this.schedule(() => {
        if (settled) return;
        // La confirmación empezó en plazo: se espera su resultado real en lugar de informar TIMEOUT
        if (op.status === 'committing') return;
        settled = true;
        const wasQueued = op.status === 'queued';
        op.status = wasQueued ? 'cancelled' : 'abandoned';
        // I4a: TIMEOUT solo con la marca en disco si la renovación pudo empezar (ver timedOut)
        const outcome = this.timedOut(op, wasQueued ? cancelledError() : timeoutError());
        if (wasQueued) onFinish?.();
        void outcome.then(reject);
      }, Math.max(deadlineAt - this.now(), 0));
      run.then(
        (value) => {
          if (settled) return;
          settled = true;
          cancel();
          resolve(value);
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          cancel();
          reject(error);
        },
      );
    });
  }

  /**
   * Vencimiento de una operación: en el acto este proceso deja de conceder acceso hasta una
   * recuperación explícita. Devuelve el error para quien llama:
   * - operación que venció en la cola (no se ejecutó): TIMEOUT sin escribir nada (I4c);
   * - con su marca ya verificada en disco, o sin renovación posible: TIMEOUT;
   * - en curso, con una renovación posible (suya o del SDK por su cuenta, como la del arranque) y
   *   la marca aún sin confirmar: se escribe ahora y se espera como mucho recoveryWriteTimeoutMs.
   *   TIMEOUT solo con la marca verificada; si no, STORAGE. Mientras tanto no se muestra TIMEOUT.
   */
  private async timedOut(op: Operation, error: AuthError): Promise<AuthError> {
    // Una lectura por aviso del SDK no tiene a nadie esperando ni usa la red: vencida, solo se descarta
    if (op.kind === 'event') return error;
    this.awaitingRecovery = true;
    const uncertain = op.status === 'abandoned' && !op.authorizationPending && (op.intentWrite !== null || this.renewalPossible());
    if (!uncertain) {
      this.showTimedOut(op);
      return error;
    }
    // Sin contenido privado mientras se confirma la marca (sin afirmar todavía TIMEOUT)
    if (this.current.status === 'signedIn' && !this.otherSignOutVisible(op)) this.apply({ status: 'refreshing' });
    const written = await this.boundedByConfirmation(this.writePendingAuthorization(op));
    if (written === true) {
      this.showTimedOut(op);
      return error;
    }
    if (!this.otherSignOutVisible(op)) this.apply({ status: 'unavailable', reason: 'STORAGE' });
    return unconfirmedError();
  }

  private showTimedOut(op: Operation): void {
    if (this.current.status === 'unavailable' && this.current.reason === 'STORAGE') return;
    // I2: con un cierre pedido, su estado no lo sustituye el plazo de otra operación
    if (!this.otherSignOutVisible(op)) this.apply({ status: 'unavailable', reason: 'TIMEOUT' });
  }

  private otherSignOutVisible(op: Operation): boolean {
    const otherClosing = [...this.signOuts].some((closing) => closing !== op);
    return otherClosing && this.current.status === 'signingOut';
  }

  /**
   * Estado que fija una operación de la cola, con tres barreras:
   * - una operación fuera de plazo no puede conceder acceso (ni signedIn ni refreshing);
   * - tras un TIMEOUT, solo una operación explícita puede volver a concederlo;
   * - durante un cierre de sesión solo ese cierre fija el estado.
   */
  private publish(requested: SessionState): SessionState {
    const op = this.running;
    // I5: una operación anterior al cambio de contraseña de esa cuenta nunca la muestra
    const next: SessionState =
      requested.status === 'signedIn' && this.beforePasswordChange(op, requested.session.user.id)
        ? { status: 'unavailable', reason: 'SESSION_EXPIRED' }
        : requested;
    const grantsAccess = next.status === 'signedIn' || next.status === 'refreshing';
    if (grantsAccess && op && !op.committed && this.isAbandoned(op)) return this.current;
    if (grantsAccess && this.awaitingRecovery && op?.kind !== 'explicit') return this.current;
    if (this.signOuts.size > 0 && !(op && this.signOuts.has(op))) return this.current;
    return this.apply(next);
  }

  private apply(next: SessionState): SessionState {
    if (sameState(this.current, next)) return this.current;
    this.current = next;
    this.scheduleExpiryCheck();
    for (const listener of this.listeners) listener(next);
    return next;
  }

  // Al vencer el token se revalida; el SDK lo renueva o informa el fallo
  private scheduleExpiryCheck(): void {
    this.cancelExpiryTimer?.();
    this.cancelExpiryTimer = null;
    const state = this.current;
    if (state.status !== 'signedIn' || !hasVerifiableExpiry(state.session)) return;
    const delay = Math.min(Math.max((state.session.expiresAt as number) - this.now(), 0), MAX_TIMER_MS);
    this.cancelExpiryTimer = this.schedule(() => {
      void this.revalidate().catch(() => undefined);
    }, delay);
  }
}

function sameState(a: SessionState, b: SessionState): boolean {
  if (a.status !== b.status) return false;
  if (a.status === 'signedIn' && b.status === 'signedIn') {
    return a.session.user.id === b.session.user.id && a.session.expiresAt === b.session.expiresAt;
  }
  if (a.status === 'unavailable' && b.status === 'unavailable') return a.reason === b.reason;
  return true;
}
