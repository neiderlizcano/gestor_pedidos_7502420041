/**
 * Aviso de una sola lectura entre pantallas de pedidos (por ejemplo, «Pedido creado» al pasar del
 * formulario al detalle). Separado de los avisos de sesión para que el login nunca lo muestre.
 */
let pending: string | null = null;

export function setOrderNotice(message: string): void {
  pending = message;
}

export function takeOrderNotice(): string | null {
  const message = pending;
  pending = null;
  return message;
}
