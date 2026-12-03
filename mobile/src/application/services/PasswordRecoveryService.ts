import { isAuthError, type AuthErrorCode } from '../../domain/exceptions/AuthError';
import type { PasswordRecoveryGateway, RecoveryTicket } from '../../domain/ports/out/PasswordRecoveryGateway';
import type {
  PasswordRecoveryUseCases,
  RecoveryState,
  RecoveryStateListener,
} from '../ports/in/password-recovery-use-cases';

// Espera local antes de poder reenviar el código. Los límites reales del servicio son aparte (429)
export const RESEND_COOLDOWN_MS = 60_000;

const INITIAL: RecoveryState = {
  step: 'email',
  email: null,
  busy: false,
  error: null,
  codeSentAt: null,
  resendAvailableAt: null,
};

/**
 * Rechazos que el servidor confirma (no aplicó el cambio): se puede corregir la contraseña con la
 * misma recuperación verificada, sin pedir otro código.
 */
const REJECTED_UPDATE = new Set<AuthErrorCode>(['WEAK_PASSWORD', 'SAME_PASSWORD', 'RATE_LIMITED']);

const codeOf = (error: unknown): AuthErrorCode => (isAuthError(error) ? error.code : 'UNKNOWN');

export interface PasswordRecoveryOptions {
  readonly now?: () => number;
  /**
   * Tras cambiar la contraseña: cierra la sesión local de la app de la cuenta cuya contraseña
   * cambió (userId), también la que pueda resultar de un login o una renovación pedidos antes. Una
   * sesión de otra cuenta no se toca. Nunca abre sesión. Se llama en el acto y no se espera.
   */
  readonly closeLocalSession?: (userId: string) => Promise<void>;
}

/**
 * Recuperación de contraseña por código OTP, independiente del estado de sesión de la app:
 * verificar el código nunca concede acceso. Todo vive en memoria; al reiniciar la app no se
 * restaura nada.
 *
 * Concurrencia: cada acción que inicia una petición toma una generación nueva, y cambiar de correo
 * o cancelar también. La respuesta de una generación anterior se ignora; si trae una recuperación
 * verificada, se descarta. Mientras una petición está en curso no se aceptan otras (busy).
 *
 * Cambio de contraseña: un rechazo confirmado por el servidor (contraseña débil o repetida, límite
 * de peticiones) permite corregir; una recuperación caducada obliga a pedir otro código; un
 * resultado incierto (red, plazo o respuesta inesperada) nunca se repite solo: la recuperación se
 * descarta y el estado 'uncertain' lo explica.
 */
export class PasswordRecoveryService implements PasswordRecoveryUseCases {
  private current: RecoveryState = INITIAL;
  private generation = 0;
  private ticket: RecoveryTicket | null = null;
  private readonly listeners = new Set<RecoveryStateListener>();
  private readonly now: () => number;
  private readonly closeLocalSession: (userId: string) => Promise<void>;

  constructor(
    private readonly gateway: PasswordRecoveryGateway,
    options: PasswordRecoveryOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.closeLocalSession = options.closeLocalSession ?? (async () => undefined);
  }

  get state(): RecoveryState {
    return this.current;
  }

  subscribe(listener: RecoveryStateListener): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  async requestCode(email: string): Promise<boolean> {
    if (this.current.busy) return false;
    this.dropTicket();
    const generation = ++this.generation;
    this.set({ ...INITIAL, email, busy: true });
    try {
      await this.gateway.requestCode(email);
    } catch (error) {
      if (generation === this.generation) this.set({ ...INITIAL, email, error: codeOf(error) });
      return false;
    }
    if (generation !== this.generation) return false;
    this.set(this.codeSent(email));
    return true;
  }

  async resendCode(): Promise<boolean> {
    const { step, email, busy, resendAvailableAt } = this.current;
    if (busy || step !== 'code' || !email) return false;
    if (resendAvailableAt !== null && this.now() < resendAvailableAt) return false;
    // Una verificación del código anterior que llegue tarde ya no cuenta
    const generation = ++this.generation;
    this.set({ ...this.current, busy: true, error: null });
    try {
      await this.gateway.requestCode(email);
    } catch (error) {
      if (generation === this.generation) this.set({ ...this.current, busy: false, error: codeOf(error) });
      return false;
    }
    if (generation !== this.generation) return false;
    this.set(this.codeSent(email));
    return true;
  }

  async verifyCode(code: string): Promise<boolean> {
    const { step, email, busy } = this.current;
    if (busy || step !== 'code' || !email) return false;
    const generation = ++this.generation;
    this.set({ ...this.current, busy: true, error: null });
    let ticket: RecoveryTicket;
    try {
      ticket = await this.gateway.verifyCode(email, code);
    } catch (error) {
      if (generation === this.generation) this.set({ ...this.current, busy: false, error: codeOf(error) });
      return false;
    }
    // Respuesta de una recuperación anterior: no afecta a la actual y se descarta
    if (generation !== this.generation) {
      void this.gateway.discard(ticket);
      return false;
    }
    this.ticket = ticket;
    this.set({ ...this.current, step: 'password', busy: false, error: null });
    return true;
  }

  async updatePassword(password: string): Promise<boolean> {
    const { step, busy, email } = this.current;
    if (busy || step !== 'password') return false;
    const ticket = this.ticket;
    // Vencimiento efectivo informado por el servidor: vencida, se pide otro código
    if (!ticket || ticket.expiresAt <= this.now()) {
      this.dropTicket();
      this.set({ ...INITIAL, email, error: 'OTP_INVALID_OR_EXPIRED' });
      return false;
    }
    const generation = ++this.generation;
    this.set({ ...this.current, busy: true, error: null });
    try {
      await this.gateway.updatePassword(ticket, password);
    } catch (error) {
      const code = codeOf(error);
      // Cancelada mientras tanto: la recuperación ya se descartó al cancelar
      if (generation !== this.generation) return false;
      if (REJECTED_UPDATE.has(code)) {
        this.set({ ...this.current, busy: false, error: code });
        return false;
      }
      this.dropTicket();
      if (code === 'OTP_INVALID_OR_EXPIRED') this.set({ ...INITIAL, email, error: code });
      // Resultado incierto: no se repite; se explica y se permite empezar otra recuperación
      else this.set({ ...INITIAL, step: 'uncertain', email, error: code });
      return false;
    }
    // La contraseña cambió: la recuperación se descarta y la sesión local de ESA cuenta (si la
    // hubiera) se cierra, también si la persona salió del flujo mientras tanto
    if (this.ticket === ticket) this.ticket = null;
    void this.gateway.discard(ticket);
    // Se pide en el acto (la cuenta queda marcada antes de cualquier espera) y no se espera: el
    // cierre puede ir detrás de un login o una renovación pendientes en la cola de la sesión
    void this.closeLocalSession(ticket.userId).catch(() => undefined);
    if (generation === this.generation) this.set({ ...INITIAL, step: 'done' });
    return true;
  }

  changeEmail(): void {
    this.generation++;
    this.dropTicket();
    this.set({ ...INITIAL, email: this.current.email });
  }

  cancel(): void {
    this.generation++;
    this.dropTicket();
    this.set(INITIAL);
  }

  private codeSent(email: string): RecoveryState {
    const now = this.now();
    return { step: 'code', email, busy: false, error: null, codeSentAt: now, resendAvailableAt: now + RESEND_COOLDOWN_MS };
  }

  private dropTicket(): void {
    const ticket = this.ticket;
    this.ticket = null;
    if (ticket) void this.gateway.discard(ticket);
  }

  private set(next: RecoveryState): void {
    this.current = next;
    for (const listener of this.listeners) listener(next);
  }
}
