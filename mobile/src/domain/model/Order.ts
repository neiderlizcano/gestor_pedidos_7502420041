/**
 * Pedido propio tal como lo devuelve la API (PedidoRespuesta). Nunca incluye el propietario:
 * la API lo toma del JWT.
 * - Fechas: ISO «AAAA-MM-DD», con fecha ≤ fechaEnvio ≤ fechaEntrega.
 * - Importes: texto decimal con dos decimales exactos («1234.50»), para no perder precisión
 *   de NUMERIC(12,2). valor > 0 y propina ≥ 0.
 */
export interface Order {
  readonly id: number;
  readonly fecha: string;
  readonly fechaEnvio: string;
  readonly fechaEntrega: string;
  readonly cliente: string;
  readonly proveedor: string;
  readonly valor: string;
  readonly estado: string;
  readonly pais: string;
  readonly departamento: string;
  readonly ciudad: string;
  readonly nomenclaturaVivienda: string;
  readonly propina: string;
}

// Datos editables (PedidoSolicitud): todos obligatorios; el id lo asigna el servidor
export type OrderData = Omit<Order, 'id'>;

export type OrderField = keyof OrderData;

export const ORDER_FIELDS: readonly OrderField[] = [
  'fecha', 'fechaEnvio', 'fechaEntrega', 'cliente', 'proveedor', 'valor', 'estado',
  'pais', 'departamento', 'ciudad', 'nomenclaturaVivienda', 'propina',
];

/**
 * Estados para crear o cambiar un pedido: el mismo catálogo que la app de Unidad 3. La API guarda
 * el estado como texto sin catálogo propio, así que al editar se conserva tal cual un estado
 * recibido que no esté en esta lista.
 */
export const ORDER_STATES = ['Pendiente', 'En preparación', 'Enviado', 'Entregado', 'Cancelado'] as const;

export type CatalogOrderState = (typeof ORDER_STATES)[number];

export const isCatalogState = (estado: string): estado is CatalogOrderState =>
  (ORDER_STATES as readonly string[]).includes(estado);
