# Gestor de Pedidos — Unidad 4

**Universidad de Cartagena · Ingeniería de Software**<br>
**Desarrollo de Aplicaciones Móviles · Ejercicio 17 — Pedidos**<br>
**Autor · Neider Yessid Lizcano Suescun**

Gestor de Pedidos es una aplicación Android que permite gestionar pedidos, seguir sus estados y consultar reportes. Cada cuenta accede únicamente a sus propios pedidos y datos de perfil.

## Cómo funciona

1. **Inicio de sesión.** El usuario crea una cuenta e inicia sesión con su correo. Si olvida su contraseña, puede restablecerla con un código recibido por correo.
2. **Mis pedidos.** El usuario puede crear, buscar, filtrar, consultar, editar y eliminar sus pedidos.
3. **Reportes.** Los resultados se ajustan a los filtros elegidos y a los datos de la cuenta activa.
4. **Perfil.** El usuario puede consultar y actualizar sus datos y elegir entre los temas claro, oscuro y del sistema.

## Reportes disponibles

| Reporte | Filtros |
| --- | --- |
| Pedidos por estado y fechas | Estado, tipo de fecha e intervalo |
| Pedidos por ubicación | País, departamento o ciudad |
| Perfil por nombre o usuario | Campo, texto y coincidencia exacta o por prefijo |
| Perfil por correo | Correo exacto del perfil propio |

## Tecnologías

La aplicación está desarrollada con Ionic Vue, TypeScript y Capacitor. Se comunica con una API REST desarrollada con Spring Boot y alojada en Render. Para la persistencia utiliza PostgreSQL. Supabase Auth administra las credenciales. La tabla de usuarios almacena los datos de perfil. La arquitectura hexagonal separa el dominio y los casos de uso de los adaptadores. En la presentación, el patrón Modelo–Vista–Modelo de Vista (MVVM) separa las vistas de su estado y comportamiento.

## Instalación y demostración

- [Descargar GestorPedidos_Unidad4.apk](https://github.com/neiderlizcano/gestor_pedidos_7502420041/releases/download/v4.0.0/GestorPedidos_Unidad4.apk). Requiere Android 7.0 o posterior.
- **Compilación desde el código fuente.** [Guía de instalación y compilación](docs/COMPILACION_UNIDAD_4.md).
- **Video demostrativo.** Enlace pendiente.
