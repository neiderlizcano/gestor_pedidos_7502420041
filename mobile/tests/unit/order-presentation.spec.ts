import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import type { Order } from '../../src/domain/model/Order';
import OrderRouteStrip from '../../src/presentation/design/OrderRouteStrip.vue';
import OrderListCard from '../../src/presentation/orders/OrderListCard.vue';
import { describeOrderMilestones, searchOrders } from '../../src/presentation/orders/order-dashboard';

vi.mock('@ionic/vue', () => ({ IonIcon: { render: () => null } }));

const FIRST: Order = {
  id: 17, estado: 'En preparación', fecha: '2026-05-01', fechaEnvio: '2026-05-02', fechaEntrega: '2026-05-05',
  cliente: 'Distribución Álamo', proveedor: 'Logística de prueba', ciudad: 'Medellín', departamento: 'Antioquia',
  pais: 'Colombia', nomenclaturaVivienda: 'Dirección de prueba', valor: '104000.10', propina: '1.05',
};
const SECOND: Order = { ...FIRST, id: 171, estado: 'En aduana', cliente: 'Cliente B', proveedor: 'Proveedor B', ciudad: 'Cali' };

describe('búsqueda en los pedidos cargados', () => {
  it.each([
    ['#17', [FIRST]], ['medellin', [FIRST]], ['ALAMO logistica', [FIRST]], ['cliente cali', [SECOND]],
    ['provEEdor b', [SECOND]], ['no coincide', []], ['   ', [FIRST, SECOND]],
  ])('busca el criterio %s', (query, expected) => {
    expect(searchOrders([FIRST, SECOND], query, null)).toEqual(expected);
  });
});

describe('seguimiento del pedido', () => {
  it.each([
    ['Pendiente', ['confirmed', 'planned', 'planned']],
    ['En preparación', ['confirmed', 'planned', 'planned']],
    ['Enviado', ['confirmed', 'confirmed', 'planned']],
    ['Entregado', ['confirmed', 'confirmed', 'confirmed']],
    ['Cancelado', ['confirmed', 'unknown', 'unknown']],
    ['En aduana', ['confirmed', 'unknown', 'unknown']],
  ])('deduce los hitos a partir de %s', (state, expected) => {
    expect(describeOrderMilestones(state)).toEqual(expected);
  });

  it('distingue en el texto fechas previstas y eventos confirmados; los reportes conservan sus fechas neutras', async () => {
    const dates = { fecha: FIRST.fecha, fechaEnvio: FIRST.fechaEnvio, fechaEntrega: FIRST.fechaEntrega };
    const status = await renderToString(createSSRApp(OrderRouteStrip, { ...dates, milestones: describeOrderMilestones('Enviado') }));
    expect(status.match(/Confirmado/g)).toHaveLength(2);
    expect(status.match(/Fecha prevista/g)).toHaveLength(1);
    const report = await renderToString(createSSRApp(OrderRouteStrip, dates));
    expect(report).toContain('aria-label="Fechas del pedido"');
    expect(report).not.toMatch(/Confirmado|Fecha prevista|Sin confirmar/);
  });

  it('presenta el estado histórico en una tarjeta enlazada sin exponer campos adicionales', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/pedidos/:id', component: defineComponent({ render: () => null }) }],
    });
    const app = createSSRApp({ render: () => h(OrderListCard, { order: SECOND }) }).use(router);
    await router.push('/pedidos/171');
    const html = await renderToString(app);
    expect(html).toContain('href="/pedidos/171"');
    expect(html).toContain('En aduana');
    expect(html).toContain('state--other');
    expect(html).toContain('Cali, Antioquia');
    expect(html).not.toContain(SECOND.nomenclaturaVivienda);
  });
});
