# Gestor de Pedidos | Unidad 4

**Universidad de Cartagena · Ingeniería de Software**<br>
**Desarrollo de Aplicaciones Móviles · Ejercicio 17 — Pedidos**<br>
**Autor — Neider Yessid Lizcano Suescun**

Aplicación Android para gestionar el perfil y los pedidos de cada cuenta, con cuatro reportes sobre datos propios.

## Descargar e instalar

**APK definitivo — enlace pendiente de validación en dispositivo físico.** Cuando esté disponible, descarga el archivo desde GitHub y ábrelo en un dispositivo con Android 7.0 (API 24) o posterior para instalarlo.

Para ejecutar la aplicación desde el código fuente, consulta la [guía de instalación y compilación](docs/COMPILACION_UNIDAD_4.md).

## Funcionalidades

- Registro, inicio y cierre de sesión, restauración de la sesión y recuperación de contraseña por correo con código OTP.
- Alta, consulta y edición del perfil propio con correo de solo lectura. Eliminación de cuenta con confirmación.
- Creación, consulta, edición y eliminación de pedidos, con búsqueda, filtros y seguimiento de fechas.
- Navegación adaptativa, temas Claro, Oscuro y Sistema, y diagnóstico de conexión.

### Reportes parametrizados

| Reporte | Filtros |
| --- | --- |
| Pedidos por estado y fechas | Estado, tipo de fecha e intervalo inclusivo |
| Pedidos por ubicación | País, departamento o ciudad. Se requiere al menos un filtro. |
| Perfil por nombre o usuario | Campo, término y coincidencia exacta o por prefijo |
| Perfil por correo | Correo exacto del perfil propio |

## Tecnologías y arquitectura

**Cliente** · Ionic Vue 9, Vue 3, Vue Router, TypeScript, Vite y Capacitor 8.<br>
**Servicios** · Spring Boot en Render, Supabase Auth y PostgreSQL con seguridad por fila (RLS).

```mermaid
flowchart LR
    V["Vistas Ionic y modelos de vista (MVVM)"] --> C["Puertos de entrada y casos de uso"] --> D["Dominio"]
    C --> S["Puertos de salida"]
    A["Adaptadores"] -. implementan .-> S
    A --> E["API REST, Supabase Auth y almacenamiento Android"]
```

Supabase Auth administra las credenciales. La tabla `usuarios` almacena los datos del perfil y excluye las contraseñas. [Esquema de usuarios y pedidos](database/schema.sql)

## Galería

Las capturas usan datos ficticios. Selecciona una miniatura para ampliarla.

| Login | Inicio | Mis pedidos | Detalle | Formulario |
| --- | --- | --- | --- | --- |
| <a href="screenshots/c4-07a-2/03-celular-estandar-login.png"><img src="screenshots/c4-07a-2/03-celular-estandar-login.png" width="156" alt="Inicio de sesión"></a> | <a href="screenshots/c4-07a-2/04-celular-estandar-inicio.png"><img src="screenshots/c4-07a-2/04-celular-estandar-inicio.png" width="156" alt="Inicio"></a> | <a href="screenshots/c4-07a-3/17-celular-tarjetas.png"><img src="screenshots/c4-07a-3/17-celular-tarjetas.png" width="156" alt="Mis pedidos"></a> | <a href="screenshots/c4-07a-3/02-celular-detalle.png"><img src="screenshots/c4-07a-3/02-celular-detalle.png" width="156" alt="Detalle de pedido"></a> | <a href="screenshots/c4-07a-3/04-celular-edicion.png"><img src="screenshots/c4-07a-3/04-celular-edicion.png" width="156" alt="Formulario de pedido"></a> |

| Reporte de pedidos | Mi perfil | Apariencia oscura | Reporte de perfil | Perfil en escritorio |
| --- | --- | --- | --- | --- |
| <a href="screenshots/unidad-4/reporte-pedidos-estado-fechas.png"><img src="screenshots/unidad-4/reporte-pedidos-estado-fechas.png" width="156" alt="Resultados del reporte de pedidos por estado y fechas"></a> | <a href="screenshots/c4-07a-4/01-celular-perfil.png"><img src="screenshots/c4-07a-4/01-celular-perfil.png" width="156" alt="Mi perfil"></a> | <a href="screenshots/c4-07a-4/05-oscuro-apariencia.png"><img src="screenshots/c4-07a-4/05-oscuro-apariencia.png" width="156" alt="Apariencia oscura"></a> | <a href="screenshots/unidad-4/reporte-perfil-nombre.png"><img src="screenshots/unidad-4/reporte-perfil-nombre.png" width="156" alt="Resultado del reporte de perfil por nombre"></a> | <a href="screenshots/c4-07a-4/03-escritorio-perfil.png"><img src="screenshots/c4-07a-4/03-escritorio-perfil.png" width="156" alt="Perfil adaptable"></a> |

## Pruebas y entrega

- **Verificadas** · 774 pruebas Vitest, typecheck y compilaciones web y Android debug. En emulador pasaron 39 pruebas instrumentadas y dos fases de reinicio ejecutadas por separado.
- **Pendientes** · Validación autenticada en dispositivo físico y comprobación de la paginación con suficientes registros autorizados. [Matriz de pruebas](docs/VALIDACION_C4-07B.md)
- **Video demostrativo** · Enlace pendiente.

[Unidad 3 · Android nativo](android/README.md) · [Unidad 2 · Kodular](docs/ENTREGA_V9.md)
