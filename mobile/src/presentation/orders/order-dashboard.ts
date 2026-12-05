import { ORDER_STATES, type Order } from '../../domain/model/Order';
import { groupOrders, summarizeOrders } from '../../domain/model/report-rules';

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
}

export function searchOrders(orders: readonly Order[], search: string, state: string | null): Order[] {
  const words = fold(search).trim().split(/\s+/).filter(Boolean);
  return orders.filter((order) => {
    if (state !== null && order.estado !== state) return false;
    if (!words.length) return true;
    const fields = [String(order.id), fold(order.cliente), fold(order.proveedor), fold(order.ciudad)];
    return words.every((word) => {
      if (/^#\d+$/.test(word)) return fields[0] === word.slice(1);
      return fields.some((field) => field.includes(word));
    });
  });
}

export function describeLoadedOrders(orders: readonly Order[]) {
  const groups = groupOrders(orders, (order) => order.estado);
  const catalog = new Map<string, number>(ORDER_STATES.map((state, index) => [state, index]));
  const position = (state: string) => catalog.get(state) ?? ORDER_STATES.length;
  groups.sort((a, b) => position(a.key) - position(b.key) || a.key.localeCompare(b.key, 'es'));
  return { summary: summarizeOrders(orders), groups };
}

export type OrderMilestone = 'confirmed' | 'planned' | 'unknown';

/** Las fechas no confirman hitos. Solo los estados con significado conocido lo hacen. */
export function describeOrderMilestones(state: string): readonly [OrderMilestone, OrderMilestone, OrderMilestone] {
  switch (state) {
    case 'Pendiente':
    case 'En preparación':
      return ['confirmed', 'planned', 'planned'];
    case 'Enviado':
      return ['confirmed', 'confirmed', 'planned'];
    case 'Entregado':
      return ['confirmed', 'confirmed', 'confirmed'];
    default:
      return ['confirmed', 'unknown', 'unknown'];
  }
}
