import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue';

export type FlowResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

export interface OperationFlow<Op extends string> {
  // Operación en curso; solo una a la vez
  readonly busy: Ref<Op | null>;
  // Ejecuta en el flujo actual; undefined si el flujo cambió entretanto (la respuesta se ignora)
  run<T>(operation: Op, task: () => Promise<T>): Promise<FlowResult<T> | undefined>;
  // Empieza otro flujo (al salir de la pantalla): lo pendiente ya no modifica nada
  restart(): void;
}

// Mismo patrón que el ViewModel de «Mi perfil»: cada visita a la pantalla es un flujo
export function useOperationFlow<Op extends string>(): OperationFlow<Op> {
  let flow = 0;
  const busy = ref<Op | null>(null) as Ref<Op | null>;

  async function run<T>(operation: Op, task: () => Promise<T>): Promise<FlowResult<T> | undefined> {
    const current = flow;
    busy.value = operation;
    try {
      const value = await task();
      return current === flow ? { ok: true, value } : undefined;
    } catch (error) {
      return current === flow ? { ok: false, error } : undefined;
    } finally {
      if (current === flow) busy.value = null;
    }
  }

  function restart(): void {
    flow += 1;
    busy.value = null;
  }

  // Un cambio de cuenta puede destruir el outlet sin una transición entre páginas.
  if (getCurrentScope()) onScopeDispose(restart);

  return { busy, run, restart };
}
