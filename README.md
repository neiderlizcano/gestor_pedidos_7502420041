# Gestor de Pedidos

**Universidad de Cartagena · Ingeniería de Software**
**Desarrollador:** Neider Lizcano
**Unidad 3 · Desarrollo de Aplicaciones Móviles · Ejercicio 17 — Pedidos**

Gestor de Pedidos administra pedidos y el perfil propio de cada usuario mediante una API REST. El repositorio conserva dos entregas académicas que comparten el backend Java Spring Boot, Supabase Auth y PostgreSQL en Supabase, con despliegue del backend en Render.

| Componente | Entrega y acceso |
| --- | --- |
| **Unidad 4: Ionic Vue (en desarrollo)** | Ionic Vue 9, TypeScript y Capacitor 8 con arquitectura hexagonal en `mobile/`. [Instalación, variables, pruebas y compilación](#unidad-4--cliente-ionic-vue-mobile). |
| **Unidad 3: Android nativo** | Kotlin, Jetpack Compose y Material 3. [Código, instalación, configuración y pruebas](android/README.md). Abrir `android/` en Android Studio. |
| **Unidad 2: Kodular** | Entrega V9 preservada: [APK](app/GestorPedidos_V9.apk), [fuente AIA](app/GestorPedidos_V9.aia) e [informe histórico](docs/ENTREGA_V9.md). Su documentación completa se conserva más abajo. |
| **Backend compartido** | Spring Boot con arquitectura hexagonal. [Despliegue y ejecución](backend/DESPLIEGUE_RENDER.md), [usuarios](backend/API_USUARIOS.md) y [pedidos](backend/API_PEDIDOS.md). |
| **Base de datos y cuenta** | [Esquema PostgreSQL y RLS](database/schema.sql), [integración JDBC/RLS](backend/INTEGRACION_JDBC_RLS.md) y [eliminación de cuenta](database/DELETE_CUENTA_PROPIA.md). |
| **Reportes** | [API de usuarios](backend/API_REPORTES_USUARIOS.md), [API de pedidos](backend/API_REPORTES_PEDIDOS.md) y [uso desde Android](android/README.md#reportes-parametrizados). |

## Tecnologías y arquitectura compartida

| Área | Tecnologías utilizadas |
| --- | --- |
| Android, Unidad 3 | Kotlin, Android Studio, Jetpack Compose, Material 3, MVVM, ViewModel, StateFlow y corrutinas |
| Comunicación Android | Retrofit, OkHttp y Gson; clientes separados para Auth y Spring |
| Compilación Android | Gradle Wrapper, Kotlin DSL y catálogo de versiones |
| Móvil, Unidad 2 | Kodular, TinyDB, ubicación y acelerómetro |
| Backend | Java 17, Spring Boot 4.1.2, Spring Security, Bean Validation, JDBC y Maven |
| Persistencia y autenticación | PostgreSQL en Supabase, RLS, Supabase Auth/JWT y Edge Function de eliminación |
| Despliegue y verificación | Render, Git/GitHub, Postman, JUnit, Mockito, MockWebServer y AndroidX Test |

```mermaid
flowchart LR
    Android["Android Kotlin · Unidad 3"] -->|"Registro, login y recuperación HTTPS"| Auth["Supabase Auth"]
    Kodular["Kodular · Unidad 2"] --> Auth
    Android -->|"API REST + JWT"| API["Spring Boot · Render"]
    Kodular -->|"API REST + JWT"| API
    API -->|"Validación de cuenta"| Auth
    API -->|"JDBC + identidad validada + RLS"| BD["Supabase PostgreSQL"]
    API -->|"Eliminar cuenta propia"| Edge["Edge Function"]
    Edge --> Auth
```

Android utiliza MVVM y repositorios. Spring conserva la arquitectura hexagonal: dominio, casos de uso, puertos y adaptadores REST/JDBC/HTTP. Las reglas de negocio y la autorización pertenecen al backend; el móvil no accede directamente a las tablas ni recibe privilegios administrativos.

## Funcionalidades académicas de Unidad 3

| Requisito | Implementación y alcance |
| --- | --- |
| Aplicación Android Studio en Kotlin | Proyecto nativo en `android/`, interfaz Compose y Material 3 |
| Persistencia por API REST y backend en nube | Repositorios Android → Spring Boot en Render → PostgreSQL en Supabase |
| CRUD de dos tablas | Pedidos propios y perfil propio de `usuarios`; sin administración global |
| Dos reportes parametrizados por tabla | Pedidos por estado/fechas y ubicación; perfil por nombre y por correo. La API también admite username |
| Login y recuperación por correo | Supabase Auth REST: registro, login, OTP, cambio de contraseña, sesión y logout |
| Funcionalidades del dispositivo | Acelerómetro y ubicación GPS/asistida. El estudiante confirmó su aceptación docente para esta entrega |
| Atributos del ejercicio 17 | Los 13 atributos de Pedido y la asociación del propietario validado |
| Código y APK público | Código integrado y [APK Debug de Unidad 3](android/apk/GestorPedidos_Unidad3.apk) preparados en este árbol; publicación en GitHub pendiente. V9 se conserva como entrega distinta |
| Evidencias académicas | Validaciones técnicas descritas abajo; capturas Android, video y documento final pendientes de vincular |

La ubicación solo se solicita al pulsar **Usar mi ubicación** en Crear o Actualizar pedido. No se realiza seguimiento en segundo plano. Proximidad no es una funcionalidad activa de la interfaz final.

## Estructura del repositorio

```text
mobile/        Cliente Ionic Vue + Capacitor de Unidad 4, pruebas Vitest
android/       Aplicación Kotlin, recursos, pruebas, Gradle Wrapper y APK en apk/
backend/       Spring Boot hexagonal, pruebas y documentación REST
database/      Esquema PostgreSQL, RLS y documentación de cuenta
supabase/      Edge Function y archivos necesarios de Supabase
app/           Fuentes y APK históricos de Kodular; se preservan V8 y V9
apk/           Reserva anterior; el APK de Unidad 3 está en android/apk/
docs/          Documentación académica e histórica publicable
screenshots/   Evidencias publicadas y revisadas de Unidad 2
```

La documentación privada de coordinación y la configuración local no forman parte del paquete académico.

## Clonar y ejecutar

Repositorio: [neiderlizcano/gestor_pedidos_7502420041](https://github.com/neiderlizcano/gestor_pedidos_7502420041).

```powershell
git clone https://github.com/neiderlizcano/gestor_pedidos_7502420041.git
Set-Location gestor_pedidos_7502420041
```

Los pasos Android requieren una revisión publicada que contenga `android/`. A la fecha de esta documentación, la versión integrada está en la rama local `feature/android-crud`; clonar el `main` público de Unidad 2 no descarga cambios locales aún no publicados.

- **Android:** seguir [requisitos, configuración segura y comandos](android/README.md#instalaci?n-y-compilaci?n). Requiere JDK 25 para Gradle, SDK 37 y Android 8.0/API 26 o superior para instalar.
- **Kodular:** descargar el APK V9 o importar su AIA en Kodular Creator, según la sección histórica.
- **Backend:** Java 17 y Maven. Consultar [variables y despliegue](backend/DESPLIEGUE_RENDER.md). La API persistente requiere el perfil Spring `persistencia` y configuración de servidor autorizada; no es necesario desplegar otro backend para utilizar el servicio existente.
- **Postman:** consultar [contratos, evidencia histórica y preparación de una exportación saneada](android/README.md#api-rest-y-postman). No hay una colección pública exportada enlazada en esta entrega.

Las tres propiedades públicas Android se configuran fuera del repositorio: `GESTOR_AUTH_URL`, `GESTOR_AUTH_PUBLIC_KEY` y `GESTOR_API_URL`. Nunca utilizar claves privilegiadas, contraseñas de base de datos ni tokens personales como configuración de la aplicación.

## Validación y estado de entrega

Registro de suites: **15 de noviembre de 2026, hora de Colombia**. No se repitieron las suites JVM/instrumentadas al preparar la entrega; sí se verificaron compilación, firma, instalación y apertura del APK final.

| Evidencia Android | Resultado y procedencia |
| --- | --- |
| Suite JVM | 310 pruebas, 0 fallos, errores u omisiones; XML locales del 15/11/2026 |
| Instrumentación completa anterior | 77 pruebas aprobadas, según resultado comunicado por el estudiante; no se conserva ese XML completo en la salida actual |
| Regresión posterior al cierre de Lint | 14 pruebas de ubicación y 5 de formularios, 19 aprobadas; XML locales del 15/11/2026 |
| Android Lint | 0 errores y 28 advertencias; informe local del 15/11/2026 |
| Samsung físico | Validación funcional comunicada por el estudiante; no se presenta como una nueva ejecución automatizada |
| APK Debug | assembleDebug satisfactorio en esta preparación; firma v2 e instalación/apertura en emulador verificadas. Publicación pendiente |

Las ejecuciones instrumentadas anteriores y dirigidas no se suman como casos independientes. Los resultados históricos del backend y Kodular se conservan en [ENTREGA_V9.md](docs/ENTREGA_V9.md) y en la sección siguiente; no son pruebas del cliente Kotlin. El [README Android](android/README.md#pruebas-y-evidencias) detalla fechas, alcance y limitaciones.

## APK, capturas y material académico

- **APK nativo preparado:** [GestorPedidos_Unidad3.apk](android/apk/GestorPedidos_Unidad3.apk), versión 0.1.0 (código 1), Android 8.0/API 26+, 11.683.863 bytes y firma Debug v2 verificada. SHA-256: `2c1d3b0009f9297f3b7f54b12591ea416ea2910c10fb0fcb9886e4f1268e2507`. El enlace estará disponible en GitHub después de publicar esta revisión; el commit final de entrega aún no se ha creado.
- **Capturas Android:** pendientes de seleccionar y publicar sin datos personales ni credenciales. Las capturas enlazadas en la sección Kodular pertenecen a Unidad 2.
- **Video Unidad 3:** pendiente de enlace verificable en YouTube o Vimeo; debe mostrar rostro, voz propia, explicación del código y funcionamiento.
- **Word/PDF Unidad 3:** pendiente de archivo público verificado con nombre completo, código estudiantil, correo institucional, ejercicio, actividad y enlaces de repositorio/video.

Los archivos publicables se entregan mediante operaciones Git revisadas. No se incluyen credenciales, sesiones Postman, configuración del equipo ni archivos internos de herramientas.

---

## Unidad 4 — Cliente Ionic Vue (`mobile/`)

Cliente multiplataforma con inicio de sesión, registro y navegación autenticada sobre Supabase Auth, y una pantalla pública de diagnóstico que comprueba `GET /actuator/health` del backend en Render. Las funciones de pedidos y perfil se incorporarán en los siguientes cortes. El proyecto nativo de Capacitor está en `mobile/android/` y es independiente del proyecto Kotlin de Unidad 3 en `android/`.

### Arquitectura

```text
mobile/src/
  domain/        Modelos (ApiStatus, AuthSession), puertos AuthGateway/SessionStore y errores tipados; sin frameworks
  application/   Puertos de entrada (casos de uso) y servicios de salud y sesión
  adapters/      HTTP, Supabase Auth y almacenamiento de sesión (memoria y Android cifrado)
  bootstrap/     Configuración pública y composición de dependencias
  presentation/  App, router, vistas Ionic, tema y mensajes; auth/ con guardas, formularios y avisos
mobile/tests/    Pruebas unitarias con Vitest
```

### Requisitos

- Node.js 24 (LTS) y npm 11 o superior.
- Para Android: JDK 21, Android SDK con la plataforma 36 (`compileSdk`/`targetSdk` 36, `minSdk` 24) y Android Studio o `adb` para instalar. Detalles en [Compilación Android](#compilación-android-capacitor).

### Instalación

```powershell
Set-Location mobile
npm ci
Copy-Item .env.example .env.local
```

`npm ci` instala exactamente las versiones de `package-lock.json`. El archivo `.env.local` está excluido de Git.

### Variables de entorno

Solo llegan al cliente las cuatro variables `VITE_*` de esta tabla (lista cerrada en `src/bootstrap/public-env.ts`). Son públicas: quedan incrustadas en el código compilado. No se deben colocar claves privadas, tokens ni contraseñas.

| Variable | Uso | Valor por defecto |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Base de la API en el navegador. Vacía = mismo origen, atendido por el proxy de Vite (única excepción de desarrollo); si tiene valor, debe ser un origen HTTPS | vacía |
| `VITE_NATIVE_API_BASE_URL` | Origen HTTPS del backend para la app nativa; no usa el proxy de Vite | `https://gestor-pedidos-api.onrender.com` |
| `VITE_SUPABASE_URL` | Raíz HTTPS del proyecto Supabase, sin `/auth/v1` | sin valor |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave `sb_publishable_…` o JWT heredado con `role: anon` | sin valor |
| `API_PROXY_TARGET` | Destino del proxy de `npm run dev` y `npm run preview`; no llega a la app | `https://gestor-pedidos-api.onrender.com` |

Si `VITE_NATIVE_API_BASE_URL` no es una URL HTTPS absoluta, la app nativa abre igualmente y muestra «Configuración inválida» en lugar de intentar la conexión. Sin variables de Supabase la app compila y la autenticación queda en `MISCONFIGURED`; el resto de la app sigue funcionando.

**Exposición de variables:** `vite.config.ts` desactiva la exposición automática de Vite con `envPrefix: []`, que Vite 7.3 admite. Publica solo la lista cerrada, ya validada y normalizada, mediante `define` (`__GESTOR_PUBLIC_ENV__`). `import.meta.env` no contiene variables `VITE_*`.
- Las tres URL públicas (`VITE_API_BASE_URL`, `VITE_NATIVE_API_BASE_URL` y `VITE_SUPABASE_URL`) se validan antes de publicarse con `parsePublicOrigin`.
  - Deben ser un origen HTTPS: sin usuario, contraseña, parámetros, fragmentos ni ruta.
  - Si una no cumple, el servidor de desarrollo o el build se detienen antes de servir o compilar. El error nombra la variable, sin mostrar su valor.
- Cualquier otra `VITE_*` se ignora. La consola del build muestra su nombre, nunca su valor.
- `public-env-exposure.spec.ts` lo comprueba con valores sintéticos en dos sitios:
  - los recursos que sirve un servidor de desarrollo real (`/`, `/@vite/env`, `/@vite/client` y los módulos de arranque);
  - el JavaScript de un build de producción.
- Con la configuración anterior (prefijo `VITE_` y `import.meta.env` completo) esa prueba falla en ambos casos.

**Comprobación previa al build:** `buildPublicEnv` se ejecuta antes de `dev` y `build`, y detiene el proceso si:
- cualquier variable `VITE_*` contiene `sb_secret_…` o un JWT con `role: service_role`;
- la configuración de Supabase está a medias o es inválida. Solo se aceptan una URL `https://` sin credenciales, ruta ni parámetros, y una clave `sb_publishable_…` o un JWT heredado con `role: anon` (si declara `ref`, debe coincidir con el proyecto).

Leer el payload del JWT solo indica qué tipo de clave declara; no comprueba su firma ni prueba que sea auténtica.

### Autenticación y almacenamiento de sesión

Infraestructura de C4-03B, usada por las pantallas de C4-03C (ver [Pantallas de acceso y navegación](#pantallas-de-acceso-y-navegación)).

- **Contratos:** `AuthGateway` y `SessionStore` (dominio), `AuthUseCases` y `AuthApplicationService` (aplicación).
  - **Estados de sesión:** `initializing`, `signedOut`, `signedIn`, `refreshing`, `signingOut` y `unavailable`. `refreshing` indica que el token de acceso venció y se está renovando. `signingOut` indica que se pidió cerrar sesión y aún no se verificó. `unavailable` indica que no se pudo confirmar lo guardado, por red, plazo o almacenamiento. En ninguno de ellos hay acceso privado.
  - **Vencimiento verificable:** solo da acceso una sesión con `expiresAt` finito y futuro. `null` significa «no verificable», nunca «sin vencimiento»: si el SDK guarda `expires_at` ausente, `0`, `NaN`, `Infinity`, texto o un valor que desborda al pasarlo a milisegundos, el adaptador lo convierte en `null`. Como el SDK la daría por vigente y nunca la renovaría, se le pide **una única** renovación forzada (`refreshSession`) por intento: arranque, revalidación o «Reintentar». Un número negativo o pasado sí es comprobable (está vencido) y lo renueva el propio SDK al leerlo. El SDK es la **única autoridad** que renueva tokens.
  - **Sin ciclos:** los avisos del SDK (`TOKEN_REFRESHED`, `SIGNED_IN`…) solo leen lo guardado a través del almacenamiento protegido, sin llamar a `getSession`. Así un aviso nunca provoca otra renovación, aunque el servidor devuelva una y otra vez un vencimiento vencido o no comprobable. Sin red, el acceso sigue bloqueado y el refresh token se conserva; si el servidor rechaza el refresh token, el SDK descarta la sesión. Una sesión vencida o no verificable queda `unavailable/SESSION_EXPIRED` sin borrarse.
  - **Códigos de `AuthError`:** `INVALID_CREDENTIALS`, `EMAIL_NOT_CONFIRMED`, `RATE_LIMITED`, `SESSION_EXPIRED`, `CONFLICT`, `WEAK_PASSWORD`, `INVALID_EMAIL`, `SIGNUP_DISABLED`, `NETWORK`, `TIMEOUT`, `STORAGE`, `MISCONFIGURED` y `UNKNOWN`.
- **Supabase:** `@supabase/supabase-js` 2.119.2 (versión exacta en `package.json`) solo se usa dentro de `adapters/supabase/`.
  - El SDK guarda la sesión mediante el `SessionStore` elegido y es el único que renueva el JWT (`autoRefreshToken`).
  - **Única dependencia de un detalle interno:** tras un refresh fallido por red, el SDK devuelve ese fallo durante 60 s sin llamar al servidor, por cualquier vía pública. Solo «Reintentar» lo descarta (`sdk-refresh-failure-cache.ts`, con comprobación de forma); las operaciones automáticas lo respetan. `auth-network-recovery.spec.ts` falla si cambia la versión instalada o el comportamiento verificado.
  - En Android, la renovación se pausa en segundo plano y se reanuda al volver, con `@capacitor/app`.
  - El dominio solo recibe identificador, correo y vencimiento, nunca los tokens.
- **Clave de almacenamiento:** incluye el identificador del proyecto (`gestor-pedidos-auth:<ref>`), así que una sesión de otro proyecto no se reutiliza.
- **Concurrencia:**
  - **Cola de operaciones:** `AuthApplicationService` ejecuta inicializar, entrar, salir y reconciliar de una en una. Sin esa cola, el SDK deja ganar a la respuesta más tardía, lo que se reproduce en `auth-sdk-integration.spec.ts`.
  - **Cambio de cuenta:** entrar con otra cuenta sin cerrar la actual se rechaza con `CONFLICT`, también si el cierre ya se pidió pero sigue guardada la sesión anterior.
  - **Estado visible:** se deriva siempre de `getSession()`. Los eventos del SDK solo programan una nueva lectura; nunca se usa la sesión que traen.
  - **Renovación durante un cierre:** la resuelve el propio SDK con su *commit guard*, que descarta los tokens rotados si el almacenamiento cambió (`AuthRefreshDiscardedError`). No hay un segundo gestor de renovación.
- **Sesión provisional (barrera persistente):** un login o registro no confirmado nunca se restaura, ni en otra instancia ni tras reiniciar.
  - **Dónde se aplica:** en el almacenamiento que usa **directamente** el SDK (`adapters/storage/GuardedSessionStore.ts`), no solo en el servicio. `createSupabaseAuth` es el único cableado: el SDK, la pasarela y el servicio comparten esa instancia. Para la clave de sesión, el SDK solo recibe el valor si la barrera está ausente y verificada, o si la marca es de la operación en curso en este proceso. En cualquier otro caso recibe `null`, así que no puede leer, restaurar ni renovar una sesión provisional, tampoco al crearse el cliente. El almacén nunca llama al SDK.
  - **Estados de la barrera:** `absent` (verificada), `provisional` (marca `provisional-v1:<id>` con formato estricto, propia o ajena) e `uncertain` (dañada o ilegible). Ante incertidumbre falla cerrado: no se restaura nada.
  - **Corrupción en Android:** el puerto `SessionStore` se amplió con `readItem`, que distingue `absent`, `present` y `damaged`. En Android, `recovered: true` del plugin es `damaged`. El plugin solo lo informa en la lectura que descarta el archivo, así que al verlo se escribe otra marca en el acto y el proceso la recuerda hasta invalidar. `getItem` no cambia para el SDK.
  - **Exclusión:** al arrancar, el SDK lee la sesión mientras `initialize()` inspecciona la barrera. Todas las operaciones sobre la barrera, incluida la comprobación y la lectura de la sesión para el SDK, se ejecutan de una en una. Sin esto, una segunda lectura caía justo después del descarte de la marca dañada, la veía «ausente» y, si además fallaba la escritura de la marca de reemplazo, la siguiente apertura restauraba la sesión. Lo cubren `auth-provisional.spec.ts` (casos 7 y 8) y `GuardedSessionStore.spec.ts`.
  - **Etiqueta en el propio registro de sesión:** mientras una operación tiene la barrera, la sesión que escribe el SDK se guarda como la marca, un salto de línea y el valor del SDK, en el mismo registro y con la misma escritura cifrada del plugin. El carácter provisional viaja así con los datos: aunque la marca aparte se pierda (dañada y descartada) y además no se pueda reponer ni borrar la sesión, el registro sigue siendo provisional y ninguna instancia posterior lo restaura. Una sesión sin etiqueta (incluido el formato de C4-03B) y sin marca es una sesión confirmada.
  - **Punto de confirmación único:** la confirmación de un login o registro empieza solo si el plazo no ha vencido. Desde ese momento el plazo ya no la interrumpe: quien llama recibe el resultado real (éxito o error), nunca un `TIMEOUT` de una sesión que pueda quedar confirmada. La confirmación retira la marca y después reescribe la sesión sin etiqueta. Esa escritura atómica es el punto de confirmación: un cierre inesperado antes deja la sesión etiquetada (no restaurable) y después, confirmada. Si la escritura se completa, ningún fallo posterior (una lectura o una limpieza) convierte el resultado en error. Si la escritura falla, decide lo que quedó en disco. Lo cubren `auth-residual-risks.spec.ts` y `auth-audit-findings.spec.ts`, comprobando siempre después de reabrir el almacenamiento.
  - **Invariantes** (lo informado coincide con lo que restaura una instancia nueva):
    - **I1, login y registro:** `signedIn` si y solo si la sesión quedó confirmada en disco.
    - **I2, logout:** desde que se pide, una marca persistente escrita **sin esperar a la cola** impide restaurar la sesión, aunque el cierre venza en la cola o el proceso termine. El plazo de otra operación no sustituye `signingOut`; el del propio cierre lo deja en `unavailable/TIMEOUT`.
    - **I3, red:** ninguna operación de red que pueda crear o renovar una sesión (login, registro, refresh, renovación forzada) empieza con el plazo vencido. La revocación sí puede empezar después, porque solo reduce el acceso. El refresh que el SDK hace por su cuenta durante una operación de la app también se controla (`SessionRequestGate`, en el transporte): la primera petición solo sale con la marca de autorización en disco y el plazo vigente; los reintentos del SDK de esa misma renovación sí salen. Las renovaciones automáticas del SDK fuera de una operación de la app no tienen ese plazo y nunca conceden acceso por sí solas.
    - **I4, autorización persistente:** la autorización de la app es independiente de que el SDK tenga tokens. La marca de recuperación (`<clave de sesión>:recovery`) se escribe y verifica **antes** de cualquier lectura que pueda renovar (arranque, token vencido o próximo a vencer); si no se puede escribir, no se envía nada (`STORAGE`) y solo «Reintentar» devuelve el acceso. Si la renovación termina en plazo, retirar la marca es el punto de confirmación; si la operación vence, la marca ya está en disco, así que `TIMEOUT` solo se informa con la marca verificada y ninguna instancia concede acceso sin `recover()` o un login nuevo. Una operación que vence en la cola no escribe nada, para no deshacer un resultado posterior ya confirmado. La marca no oculta la sesión al SDK: ocultársela en mitad de un refresh le haría descartar los tokens rotados.
    - **I4b, `recover()`:** devuelve éxito solo con la marca retirada y verificada. La retirada empieza dentro del plazo y no espera más de 5 s su confirmación; sin ella responde `STORAGE`, sin acceso en este proceso, y una retirada que termina después no cambia ese resultado.
  - **Límite (no es un defecto de diseño):**
    - si el almacenamiento no completa ninguna operación persistente (no puede escribir la etiqueta ni la marca), no se puede dejar constancia de nada. En ese caso el login falla antes de enviar credenciales o la sesión no llega a guardarse;
    - si una operación de almacenamiento no responde nunca durante la confirmación, quien llama espera esa respuesta en lugar de recibir `TIMEOUT`, porque informar `TIMEOUT` sin saber si la sesión quedó confirmada sería incoherente;
    - el cifrado protege los datos en reposo, pero no puede evitar que un almacenamiento defectuoso confirme una escritura que luego pierde;
    - un «Reintentar» pulsado mientras el SDK sigue reintentando una renovación anterior (hasta unos 40 s, con 10 s por petición) espera en la cola y puede vencer; un segundo intento funciona;
    - la validación real se hizo en el emulador (con el reloj adelantado para vencer el token); falta repetirla en un dispositivo físico: muerte del proceso por el sistema, red móvil y tiempos del almacenamiento cifrado.
  - **Orden de un login o registro:**
    1. barrera escrita y releída (si falla, no se envían credenciales);
    2. plazo comprobado justo antes del proveedor;
    3. llamada al proveedor;
    4. persistencia confirmada, leyendo lo guardado sin renovar;
    5. vigencia (vencimiento finito y futuro);
    6. último control del plazo (vencido aquí, se invalida sin confirmar);
    7. confirmación: retirada de la barrera comprobada y reescritura de la sesión sin etiqueta (punto de confirmación, que el plazo ya no interrumpe).
    - Cualquier fallo antes o durante la confirmación deja la sesión etiquetada y la invalida.
  - **Invalidación** (`invalidate`), segura ante cierres inesperados:
    1. una marca ajena verificada;
    2. borrar la sesión y comprobarlo;
    3. retirar la marca.
    - Si el borrado falla, la marca se queda y el estado es `unavailable/STORAGE` hasta reintentar.
    - Una barrera ilegible no borra nada.
  - **Pruebas:** `auth-provisional.spec.ts` (seis reproducciones con el SDK real), `auth-hardening.spec.ts`, `GuardedSessionStore.spec.ts` y `ProvisionalBarrierInstrumentedTest.java`, este último sobre el Keystore real del emulador. La persistencia de la autorización, los plazos y la recuperación tras perder la red, con cierre y reapertura del almacenamiento, están en `auth-authorization-persistence.spec.ts`, `auth-timeout-recovery.spec.ts` y `auth-network-recovery.spec.ts`.
- **Cierre de sesión:** usa `scope: 'local'`, así que el SDK borra la sesión del dispositivo antes de pedir la revocación al servidor. Los dos fallos se tratan por separado:
  - **Borrado local fallido:** el SDK relanza el error del almacenamiento. El estado pasa a `unavailable` con `STORAGE` y el error se propaga. Mientras tanto, inicializar reintenta la invalidación en lugar de restaurar la sesión anterior, y no se permite entrar con otra cuenta.
  - **Sesión local cerrada y verificada:** si al releer `getSession()` y el almacenamiento no queda sesión, `signOut()` resuelve con `{ localSession: 'closedAndVerified', remoteSignOut }`. Un fallo remoto nunca es `STORAGE`.
  - **Valores de `remoteSignOut`:**
    - `confirmed`: revocación confirmada con evidencia fiable;
    - `unconfirmed`: no verificable;
    - `notRequired`: no había sesión.
  - **El adaptador de Supabase nunca devuelve `confirmed`:** supabase-js 2.119 trata HTTP 401, 403 y 404 de `/logout` como éxito (`error: null`), y no expone el código HTTP. Así que «sin error» no prueba la revocación, y con sesión previa el resultado siempre es `unconfirmed`, también ante 204, 429, 5xx o sin red. Por eso no se repite la revocación ni se usa otro cliente para averiguar el código.
  - **Alcance de la revocación:** aunque el servidor revoque la sesión, los JWT de acceso ya emitidos siguen siendo válidos hasta que vencen.
  - **Confirmación:** el servicio solo informa `signedOut` después de releer y comprobar que no queda sesión.
- **Navegador:** `MemorySessionStore` guarda la sesión solo en memoria; al recargar la pestaña hay que iniciar sesión de nuevo. No se usan `localStorage`, `sessionStorage` ni Preferences.
  - Cada pestaña usa una clave con un identificador aleatorio. El SDK nombra su `BroadcastChannel` con esa clave, así que dos pestañas no comparten eventos ni tokens.
  - Esto se comprueba en `web-tab-isolation.spec.ts` con dos contextos JavaScript reales (`worker_threads`) y el SDK real. Con una clave compartida, la otra pestaña recibía `SIGNED_IN` con los tokens.
- **Android:** el plugin local `SecureSessionStorage` (`mobile/android/app/src/main/java/.../securestorage/`):
  - **Cifrado:** AES-256-GCM con una clave no exportable del Android Keystore **por elemento**, y el nombre lógico como dato autenticado.
  - **Escritura:** archivo temporal con `fsync`, renombrado y relectura. Solo se confirma si lo leído coincide con lo escrito; si no, se rechaza con `STORAGE_ERROR`.
  - **Borrado con marca persistente de invalidación:**
    1. Escribe y verifica un archivo `<id>.revoked` con el SHA-256 del texto cifrado que se revoca.
    2. Borra la clave del elemento y lo comprueba.
    3. Borra el archivo y lo comprueba.
    - **Resultado:** si clave y archivo desaparecen, retira la marca. Si no, pero la marca, la clave o el archivo quedaron confirmados, el valor ya no puede restaurarse: `remove` resuelve con `pendingCleanup: true` y la limpieza se completa al leer o escribir más tarde.
    - **Sin ninguna confirmación** (ni marca, ni clave, ni archivo), rechaza con `STORAGE_ERROR`. En ese caso no hay garantía y la app no declara el logout.
  - **Formato estricto de la marca:** solo es válida si es exactamente `revoked-v1:` seguido de 64 caracteres hexadecimales en minúscula, sin nada más.
  - **Lectura:** comprueba la marca antes de descifrar o devolver nada.
    - Responde `null` (falla cerrado) si la marca es inválida, está vacía, truncada o es ilegible, si coincide con el archivo actual, o si este no se puede leer.
    - Una marca inválida nunca se interpreta como el resumen de otro valor.
    - La lectura no retira marcas. La limpieza solo las retira cuando la clave y el archivo revocados ya no existen.
  - **Sesión nueva:**
    - Con una marca válida de un valor anterior, cada escritura usa otro IV y otro resumen, así que la marca no la bloquea. Solo se retira después de confirmar, con `read()`, la sesión nueva.
    - Con una marca inválida, antes de escribir se borra el material revocado. Si no se puede, la escritura se rechaza y la marca se conserva.
  - **Recuperación:** si un archivo está dañado, alterado, movido a otro nombre o sin su clave, descarta los datos y responde `null` con `recovered: true`.
  - **Ubicación:** `noBackupFilesDir/secure_session`, fuera de las copias de seguridad.
  - Se eligió un plugin local de unas 570 líneas de Java en lugar de uno externo para no depender del mantenimiento de terceros en el código que maneja los tokens.
- **Alcance del cifrado:** protege los tokens **en reposo**. El SDK de JavaScript los mantiene en la memoria de la WebView mientras la app está abierta, y el puente de Capacitor los transporta entre la WebView y el plugin.
- **Registros:** `capacitor.config.ts` fija `loggingBehavior: 'none'`. En compilaciones debug, Capacitor escribe en logcat los argumentos y respuestas de cada plugin, lo que incluiría la sesión. Los adaptadores tampoco registran contraseñas, OTP ni tokens; los errores solo muestran su código. Para depurar la WebView se puede usar `chrome://inspect`.

### Pantallas de acceso y navegación

| Ruta | Acceso | Contenido |
| --- | --- | --- |
| `/login` | Solo sin sesión | Inicio de sesión |
| `/registro` | Solo sin sesión | Creación de cuenta y aviso de confirmación por correo |
| `/inicio` | Con sesión | Cuenta actual y cierre de sesión |
| `/diagnostico` y `/acerca` | Públicas | Estado del servidor e información; no esperan a la sesión |

- **Guardas (`presentation/auth/route-guard.ts`):**
  - Antes de decidir, las rutas no públicas esperan a que termine la inicialización de la sesión, así que no hay redirecciones prematuras. Mientras tanto, `index.html` muestra un indicador de carga.
  - Sin sesión, una ruta privada lleva a `/login?redirect=…`. El destino solo se acepta si es una ruta interna; se rechazan URL externas, `//…` y bucles hacia `/login` o `/registro`.
- **Cambios de sesión:** `App.vue` es el único punto que mueve la vista cuando cambia la sesión. Tras entrar, lleva al destino guardado o a `/inicio`. Al cerrar sesión, al expirar o si el almacenamiento falla, lleva a `/login`. Las rutas públicas no se mueven.
- **Formularios (`presentation/auth/forms.ts`):**
  - Validan el correo, la contraseña y su confirmación al salir del campo y al enviar.
  - Al registrarse se exigen entre 8 y 72 caracteres (el límite de bcrypt), sin espacios al inicio ni al final; el servicio puede exigir más.
  - Muestran el estado de carga, ignoran envíos dobles y ofrecen un control para ver u ocultar la contraseña.
  - Los errores se muestran en español, uno por cada código de `AuthError`.
  - Usan `autocomplete` (`email`, `current-password`, `new-password`), etiquetas visibles y regiones `role="alert"` y `aria-live`.
- **Sesión vencida:**
  - Una ruta privada exige un token de acceso vigente según el reloj, aunque el SDK no haya emitido ningún evento.
  - **Se revalida** al navegar, cuando vence el token (temporizador del servicio) y al volver al primer plano (`appStateChange` en Android, `visibilitychange` en el navegador).
  - **Mientras se renueva**, el estado es `refreshing` y `/inicio` muestra «Verificando tu sesión…» en lugar del contenido privado.
  - **Resultado de la renovación:**
    - si sale bien, se vuelve a mostrar el contenido;
    - si falla la red o se agota el plazo, se pasa a `unavailable` y al login, **conservando el refresh token** para reintentar;
    - solo si el servidor rechaza el refresh token, el SDK descarta la sesión.
- **Registro:**
  - Si el proyecto no exige confirmar el correo, la sesión se guarda, se comprueba y la app entra.
  - Si lo exige, muestra «Revisa tu correo» sin abrir sesión.
  - **Privacidad:** las respuestas `user_already_exists` y `email_exists` se tratan igual que un registro pendiente de confirmación. El mensaje es el mismo («si el correo puede registrarse, recibirás un enlace…») y no afirma que se haya enviado nada.
  - El enlace de confirmación usa la URL configurada en el proyecto de Supabase. Después hay que iniciar sesión en la app.
- **Cierre de sesión:** desde `/inicio`.
  - **Barrera inmediata:** al pulsar «Cerrar sesión» el estado pasa a `signingOut` en el acto, aunque el cierre espere en la cola o `/logout` siga pendiente. `/inicio` muestra «Cerrando sesión…» sin datos privados y no se navega hasta tener el resultado. Mientras dure, ninguna otra operación (por ejemplo una renovación o un aviso del SDK que llega tarde) puede volver a publicar `signedIn`.
  - Con la sesión local cerrada y verificada, el login muestra «Cerraste sesión en este dispositivo. No se pudo confirmar el cierre en el servidor.». Con supabase-js 2.119 la revocación remota siempre queda como `unconfirmed`.
  - **Revocación remota no confirmada frente a fallo local:** la primera es un cierre válido (`signedOut`, con aviso); el fallo del borrado local es `unavailable/STORAGE`. Su mensaje dice que el cierre «no pudo completarse con seguridad» y ofrece reintentar, sin afirmar que los datos se hayan borrado. Reintentar repite la invalidación; nunca restaura la sesión anterior.
  - **Marca persistente inmediata:** al pedir el cierre se escribe y se verifica una marca en el almacenamiento, sin esperar a que la cola llegue al cierre. Desde ahí la sesión queda oculta al SDK y ninguna instancia la restaura. El cierre, cuando se ejecuta, la abre solo para revocarla en el servidor, la borra comprobándolo y retira la marca. Mientras haya un cierre pedido, las demás reconciliaciones le dejan decidir.
  - Si el cierre agota el plazo, el aviso dice que no se pudo confirmar. Aunque venza antes de empezar, la marca ya está en disco: al reiniciar no se restaura la cuenta, y el siguiente reintento invalida en lugar de restaurar. Si el proceso termina antes de que el cierre se ejecute, la sesión se borra en local al reabrir, pero no se revoca en el servidor.
  - **Vistas reutilizadas:** Ionic reutiliza la vista de login, así que el aviso no se lee al crearla. `useNoticeConsumer` lo toma en cada `ionViewWillEnter`, y también si llega con la vista ya visible. Se muestra una sola vez.

**Plazos y transporte de Auth:**
- **Transporte:** `adapters/supabase/auth-fetch.ts` es un `fetch` solo para Supabase Auth, con un **plazo total** (conexión, cabeceras y cuerpo) de 10 s por petición, que se configura en `AUTH_TIMEOUTS` de `auth-container.ts`.
  - Al agotarse, aborta con `AbortController` y el SDK recibe un error de red, así que conserva la sesión. Esta capa no reintenta.
  - El SDK puede reintentar por su cuenta una renovación durante unos 30 s; la app no añade más reintentos.
- **Plazo por operación:** cada operación del servicio tiene un plazo de 15 s.
  - Al agotarse, quien llama recibe `TIMEOUT` y el estado pasa a `unavailable/TIMEOUT`, con «Reintentar» en el login. El arranque nunca queda bloqueado y `/diagnostico` siempre está disponible.
  - **Plazo absoluto:** cada operación guarda su vencimiento (reloj del dispositivo) al pedirse. Se comprueba al salir de la cola, justo antes de cada llamada al SDK que pueda crear o renovar una sesión (también una revalidación que venció esperando la barrera) y al completar. Aunque el temporizador se retrase, una operación vencida nunca envía credenciales, y un resultado que llega fuera de plazo se trata como `TIMEOUT`: no concede acceso hasta un «Reintentar».
  - **Cancelación lógica en la cola:** se distingue una operación en espera de una en curso.
    - **En espera:** si vence antes de empezar, se marca cancelada y **nunca se ejecuta**, aunque la cola se libere después. Un login así no envía las credenciales.
    - **En curso:** la petición ya salió y no se puede deshacer. Se marca abandonada: la cola espera a que termine (el SDK nunca escribe dos sesiones a la vez), pero su resultado no puede conceder acceso (`signedIn` o `refreshing`). Si era un login o registro y el SDK guardó la sesión tarde, se borra y se revoca en lugar de adoptarla; si no se puede borrar, queda `unavailable/STORAGE`.
    - **Renovación tardía:** el refresh lo gestiona el SDK y renueva la sesión de la misma cuenta, así que el refresh token se conserva. Pero tras un `TIMEOUT` el acceso **solo** vuelve con una operación explícita que termine bien («Reintentar», que llama a `recover()`, o un login). Ni `TOKEN_REFRESHED` ni las revalidaciones automáticas (navegación, vencimiento, volver al primer plano) lo restablecen.
    - No hay reintentos automáticos de operaciones sensibles.
- **Android:** `CapacitorHttp` reemplaza `fetch` por un puente nativo (GET por un interceptor de la WebView y el resto por el puente de plugins) que **no propaga** el `AbortSignal`. Por eso Auth usa el `fetch` original de la WebView (`window.CapacitorWebFetch`), que pasa por la red de Chromium. El diagnóstico de salud sigue usando `CapacitorHttp`.
- **Comprobación en el emulador** (26/11/2026), con un servidor TCP local que acepta la conexión y nunca responde:
  - el login falló con «tardó demasiado» a los ~10 s;
  - la petición cancelada no se envía ni se procesa después;
  - pero Chromium mantuvo abierto el intento de conexión TCP/TLS hasta su propio límite de **30 s**, para reutilizarlo.
- **Pendiente antes de usar credenciales reales:**
  - comprobar con el proyecto real que Supabase Auth acepta CORS desde `https://localhost` (el origen de la WebView), porque esas peticiones ya no pasan por `CapacitorHttp`;
  - confirmar la cancelación con una conexión ya establecida, que no pudo reproducirse sin un certificado de confianza.
- **Sin configuración (`MISCONFIGURED`):** el login y el registro avisan que la autenticación no está configurada y desactivan el envío. El diagnóstico sigue disponible.

**Prueba con un proyecto real** (sin subir credenciales a Git):
1. Crear `mobile/.env.local`, excluido de Git, con `VITE_SUPABASE_URL=https://<proyecto>.supabase.co` y `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…`. Solo se aceptan variables públicas: el build se detiene con claves secretas o URL inválidas.
2. **Navegador:** `npm.cmd run dev` y abrir `http://localhost:5174`. La sesión vive solo en la memoria de la pestaña.
3. **Android:** `npm.cmd run build`, `npx.cmd cap sync android` y compilar como se indica más abajo. La sesión se guarda cifrada con el Keystore.
4. **Comprobar:**
   - registro con y sin confirmación por correo (según la configuración del proyecto);
   - login correcto, contraseña incorrecta y correo sin confirmar;
   - cierre de sesión y reapertura de la app.

### Ejecución, pruebas y compilación

| Comando | Resultado |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en `http://localhost:5174` con proxy hacia el backend |
| `npm test` | Pruebas (Vitest) de configuración, salud, autenticación, registro, adaptador Supabase, almacenamiento, formularios, guardas y transiciones de navegación. Incluye pruebas con el SDK real contra un servidor de Auth simulado y dos contextos en hilos separados |
| `npm run typecheck` | Verificación de tipos con `vue-tsc` |
| `npm run build` | Verificación de tipos y compilación web en `mobile/dist/` |
| `npm run preview` | Sirve `dist/` en `http://localhost:4174` con el mismo proxy |

La primera consulta puede tardar mientras Render despierta el servicio gratuito; la app distingue servicio disponible, caído, HTTP 503, HTTP 404, otros códigos HTTP, respuestas no válidas, tiempo agotado y falta de conexión. El plazo de 30 segundos cubre tanto la llegada de las cabeceras como la lectura completa del cuerpo.

### Proxy de desarrollo y despliegue web

- `npm run dev` y `npm run preview` reenvían `/actuator` y `/api` a `API_PROXY_TARGET` mediante el proxy configurado en `vite.config.ts`.
- La compilación estática de `mobile/dist/` no incluye ese proxy: fuera de Vite, una base vacía apunta al mismo servidor que entrega los archivos.
- Un hosting web necesitaría redirigir las rutas de la SPA (`/inicio`, `/acerca`, …) a `index.html` para que recargar o abrir un enlace directo no devuelva 404.
- Las peticiones a la API requerirían un proxy del propio hosting hacia el backend, o bien definir `VITE_API_BASE_URL` con una URL HTTPS absoluta cuyo backend permita ese origen mediante CORS.
- El objetivo principal del Corte 4 es generar la aplicación Android con Capacitor, que usa `VITE_NATIVE_API_BASE_URL` y no depende del proxy. El hosting web público no está configurado todavía.

### Compilación Android (Capacitor)

| Dato | Valor |
| --- | --- |
| Identificador | `com.neiderlizcano.gestorpedidos.ionic` (distinto del APK nativo de Unidad 3) |
| Nombre visible | Gestor de Pedidos |
| Permisos | Solo `INTERNET` |
| Plugins nativos | `@capacitor/app`: botón Atrás del sistema y ciclo de vida para pausar la renovación de sesión. Ionic lo usa para navegar y, en la pantalla raíz, `App.minimizeApp()` envía la app a segundo plano. Plugin local `SecureSessionStorage`: sesión cifrada con el Keystore |
| Herramientas del template | Capacitor 8.6, Android Gradle Plugin 8.13.0 y Gradle Wrapper 8.14.3 |

**JDK:** Capacitor 8 compila con Java 21, y Gradle 8.14.3 solo se ejecuta sobre JDK 17–24. El JDK 25 que incluyen las versiones recientes de Android Studio falla con `Unsupported class file major version 69`, y el JDK 17 no admite el nivel 21. Instalar un JDK 21 (por ejemplo Temurin 21) y apuntar `JAVA_HOME` a él solo en la sesión de compilación. No se debe subir el wrapper a Gradle 9.6, porque AGP 8.13 es incompatible. Si falta la plataforma 36, Gradle la descarga durante la primera compilación.

```powershell
Set-Location mobile
npm.cmd ci
npm.cmd run build
npx.cmd cap sync android
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jdk-21.0.13.1+2"   # ruta del JDK 21 instalado
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location android
.\gradlew.bat :app:assembleDebug
```

Pruebas del módulo `:app` (desde `mobile/android`, con las mismas variables de entorno):

```powershell
.\gradlew.bat :app:testDebugUnitTest            # pruebas locales (actualmente sin fuentes)
& "$env:ANDROID_HOME\platform-tools\adb.exe" devices   # debe listar un emulador o dispositivo
.\gradlew.bat :app:connectedDebugAndroidTest    # pruebas instrumentadas en el dispositivo
```

El informe queda en `app/build/reports/androidTests/connected/debug/`. El 25/11/2026, en el AVD API 37, pasaron 36 pruebas y se omitieron 2: las fases de reinicio, que se ejecutan aparte.

- `AppContextInstrumentedTest`: verifica que el paquete instalado sea `com.neiderlizcano.gestorpedidos.ionic`.
- `SecureFileStoreInstrumentedTest`: usa el Keystore real con un prefijo de prueba. Los fallos de disco y del Keystore se simulan con `FaultyStorage` (subclases de `StorageFiles` y `KeystoreKeyProvider`). Cubre:
  - **Operaciones básicas:** escritura, lectura, sobrescritura, borrado completo (clave, archivo y marca), claves independientes por elemento y lectura desde instancias nuevas del almacén;
  - **Contenido en disco:** solo texto cifrado;
  - **Fallos de escritura:** fallo de escritura o de renombrado, que conservan el valor anterior sin dejar temporales, y un renombrado que informa éxito sin hacerlo;
  - **Doble fallo de borrado** (clave y archivo): la marca bloquea la lectura posterior y la reapertura, y la limpieza se completa cuando el almacenamiento responde;
  - **Marca imposible de retirar:** sigue vigente en lecturas repetidas, pero no impide guardar una sesión nueva;
  - **Marcas inválidas** (vacía, solo `revoked-v1:`, resumen incompleto, caracteres no hexadecimales, mayúsculas, salto de línea final, prefijo distinto, o ilegible por ser un directorio): fallan cerrado en la lectura y en la reapertura, y no se retiran mientras el material revocado exista. Con almacenamiento sano, se borra el material y después la marca. Una sesión nueva se rechaza mientras la marca inválida no se pueda resolver;
  - **Marca válida:** bloquea el valor que revoca y se retira solo después de confirmar una sesión nueva;
  - **Triple fallo** (marca, clave y archivo): se informa sin declarar éxito;
  - **Borrado parcial:** archivo sobrante sin clave, o clave sobrante sin archivo;
  - **Datos dañados:** archivo alterado, truncado o movido de nombre;
  - **Ubicación:** uso de `noBackupFilesDir`.
- `ProcessRestartInstrumentedTest`: prueba con un **reinicio real del proceso**. Cada fase se lanza con una invocación distinta de `am instrument`, y la app se detiene entre ambas:
  - **`prepare`:** guarda una sesión y la invalida con fallo doble de clave y archivo. La sesión y la marca quedan en disco.
  - **`verify`:** desde el proceso nuevo, comprueba que la sesión no se restaura, que se completa la limpieza y que una sesión nueva se guarda y se lee.

  Ambas fases pasaron el 25/11/2026. Para repetirlas:

```powershell
.\gradlew.bat :app:installDebug :app:installDebugAndroidTest
$runner = "com.neiderlizcano.gestorpedidos.ionic.test/androidx.test.runner.AndroidJUnitRunner"
$test = "com.neiderlizcano.gestorpedidos.ionic.securestorage.ProcessRestartInstrumentedTest"
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell am instrument -w -e restartPhase prepare -e class "$test#prepare" $runner
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell am force-stop com.neiderlizcano.gestorpedidos.ionic
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell am instrument -w -e restartPhase verify -e class "$test#verify" $runner
```

Usar siempre el prefijo `:app:`. La tarea global `connectedDebugAndroidTest` también recorre el módulo generado `capacitor-cordova-android-plugins` y falla en `checkDebugAndroidTestDuplicateClasses`: su classpath de pruebas mezcla `kotlin-stdlib` 1.8.22 con `kotlin-stdlib-jdk7/jdk8` 1.6.21. Ese módulo no contiene pruebas y `npx cap sync` lo regenera, por lo que no se modifica.

- La APK queda en `mobile/android/app/build/outputs/apk/debug/app-debug.apk` y está excluida de Git. Para instalarla: `adb install -r` con esa ruta.
- Para abrir el proyecto en Android Studio: `npx.cmd cap open android`. Android Studio crea `local.properties` con la ruta del SDK; ese archivo tampoco se versiona.
- `npx.cmd cap sync android` copia `dist/` a `app/src/main/assets/public` y regenera la configuración nativa. Esos archivos se generan y no se versionan; el resto de `mobile/android/` sí se versiona para que el proyecto sea reproducible.
- Las variables `VITE_*` se fijan al compilar: después de cambiar `.env.local` hay que repetir `npm.cmd run build` y `npx.cmd cap sync android`.

En PowerShell con política `Restricted` no se pueden ejecutar scripts `.ps1`, como `npm.ps1` o `npx.ps1`. Por eso se usan `npm.cmd`, `npx.cmd`, `.\gradlew.bat` y `adb.exe`, que no dependen de esa política.

### Solicitudes HTTP en Android y CORS

- `capacitor.config.ts` activa `CapacitorHttp`. Dentro de la app, `fetch` se reemplaza por una solicitud nativa de Android, sin pasar por las reglas CORS del WebView. En el emulador, logcat lo confirma con `Handling CapacitorHttp request: …/_capacitor_http_interceptor_?u=https://gestor-pedidos-api.onrender.com/actuator/health`.
- Esto es necesario. En una prueba del 24/11/2026, el backend en Render no devolvió cabeceras `Access-Control-Allow-*` para ningún origen probado: `https://localhost` (el origen del WebView), `http://localhost:5174` y uno ajeno. Además, el preflight `OPTIONS` respondió 401. Un `fetch` del WebView sin `CapacitorHttp` sería bloqueado.
- El servidor de desarrollo web no tiene este problema porque usa el proxy de Vite.
- **Arranque en frío medido** en la misma fecha desde un equipo de escritorio, no desde la app:
  - Primer intento: sin respuesta en 90 s.
  - Segundo intento: HTTP 200 `UP` en unos 20 s.
  - Siguientes intentos: unos 0,5 s.
- La app espera 30 s, así que durante un arranque en frío lo esperable es «Tiempo de espera agotado», y un nuevo intento debería responder.
- Spring Security responde 401 a rutas desconocidas, así que una URL base equivocada dentro del mismo backend aparece como «Error del servidor (HTTP 401)» y no como 404.

### Verificación en emulador (24/11/2026)

Prueba con la APK debug en el AVD `Medium_Phone_API_37.0` (Android API 37) contra Render real:

| Escenario | Resultado observado |
| --- | --- |
| Servicio activo | «Disponible», HTTP 200, entre 515 y 1690 ms. El servicio ya estaba despierto, así que no se observó un arranque en frío desde la app |
| Wifi y datos desactivados | «Sin conexión», sin tiempo de respuesta; la región accesible anuncia el mensaje |
| Host no enrutable (compilación temporal con `VITE_NATIVE_API_BASE_URL=https://10.255.255.1`) | Android abandona la conexión a los ~21 s (`Failed to connect`) y la app muestra «Sin conexión» antes del plazo de 30 s |
| Latencia de 40 s con `adb emu network delay` | La imagen API 37 no aplicó la latencia, así que no sirvió para provocar el tiempo agotado |
| Navegación | Inicio → «Acerca de» → el botón «Volver» de la barra regresa a Inicio, igual que el botón Atrás del sistema. En Inicio, Atrás pasa la app a segundo plano sin cerrarla y al reabrirla conserva el estado |

- El estado «Tiempo de espera agotado» (servidor que acepta la conexión pero tarda más de 30 s) está cubierto por las pruebas unitarias. No se reprodujo en el dispositivo.
- La interceptación de `CapacitorHttp` no recibe el `AbortSignal`: la app informa el tiempo agotado a los 30 s, pero la solicitud nativa puede seguir abierta hasta que Android la cierre.

---

## Unidad 2 — Entrega académica Kodular V9

El contenido siguiente conserva la documentación de Unidad 2 y sus atribuciones. Las características, requisitos de Android, versiones, capturas, límites de seguridad y resultados de V9 se refieren exclusivamente al APK Kodular, no a la aplicación Kotlin de Unidad 3.

**Universidad de Cartagena · Ingeniería de Software**

**Desarrollador:** Neider Lizcano

**Entrega académica:** V9

Aplicación Android desarrollada en Kodular para administrar pedidos y el perfil
propio de cada usuario. Integra un backend Java Spring Boot con arquitectura
hexagonal, alojado en Render, con Supabase Auth y PostgreSQL protegido mediante RLS.

### Objetivo

Facilitar el registro, seguimiento, consulta y actualización de pedidos, manteniendo
separadas la interfaz móvil, las reglas de negocio, la autenticación y la persistencia.
Cada usuario opera exclusivamente sobre sus recursos.

### Archivos finales

| Archivo | Uso |
| --- | --- |
| [GestorPedidos_V9.apk](app/GestorPedidos_V9.apk) | Aplicación Android instalable |
| [GestorPedidos_V9.aia](app/GestorPedidos_V9.aia) | Proyecto fuente importable en Kodular Creator |
| [Informe de entrega V9](docs/ENTREGA_V9.md) | Hashes, integridad, firma, evidencias y limitaciones |

**V9 es el nombre de esta entrega**, no la versión interna de Android: ambos
artefactos conservan `versionName=1.0` y `versionCode=1`. El nombre interno del
proyecto Kodular es `GestorPedidos_FINAL_V2`. El APK requiere Android 6.0/API 23 o
superior y declara target API 36. Las versiones V8 se conservan como antecedentes.

### Funcionalidades implementadas

- Registro e inicio de sesión con Supabase Auth, renovación de sesión y cierre de sesión.
- Recuperación de contraseña: solicitud por correo, verificación del código OTP y
  actualización de la contraseña mediante Supabase Auth.
- Creación y consulta del perfil propio; actualización de nombre y username.
- Eliminación de la cuenta propia, con confirmación y borrado en cascada de perfil
  y pedidos. No es una eliminación aislada del perfil ni una operación reversible.
- CRUD de pedidos: crear, listar, consultar, editar y eliminar pedidos propios.
- Validación de fechas e importes: valor positivo, propina no negativa y fechas ordenadas.
- Cuatro reportes parametrizados, descritos en la tabla siguiente.
- Sensor de ubicación para asistir el registro de la ubicación del pedido.
- Acelerómetro para solicitar la actualización del listado de pedidos mediante movimiento.
- TinyDB para estado local de interfaz y datos de perfil; no se utiliza como fuente
  de autorización ni como base de datos de pedidos.

#### Reportes

Todos se limitan a los datos del usuario autenticado; no ofrecen búsqueda global de personas.

| Reporte | Parámetros principales | Resultado |
| --- | --- | --- |
| Perfil por nombre o username | `campo`, `termino`, `coincidencia` (`exacta`/`prefijo`) | Cero o un perfil propio |
| Perfil por correo | `correo` | Cero o un perfil propio |
| Pedidos por estado y fechas | `estado`, `desde`, `hasta`, `fechaBase` | Pedidos propios paginados |
| Pedidos por ubicación | `pais`, `departamento`, `ciudad`; al menos uno | Pedidos propios paginados |

Los reportes de pedidos admiten `pagina` desde cero y `tamano` entre 1 y 100.
Devuelven `contenido`, `pagina`, `tamano` y `haySiguiente`, sin totales agregados.

### Tecnologías

| Capa | Tecnologías |
| --- | --- |
| Aplicación móvil | Kodular, Android, TinyDB, Location Sensor y Accelerometer Sensor |
| Backend | Java 17, Spring Boot, Spring Security, Bean Validation y JDBC |
| Autenticación | Supabase Auth, JWT ES256 y recuperación por OTP |
| Persistencia | Supabase PostgreSQL, claves foráneas, restricciones e índices, RLS |
| Eliminación de cuenta | Supabase Edge Function `delete-my-account` y Auth Admin |
| Alojamiento y herramientas | Render, Maven, JUnit, Mockito, Postman, Git y GitHub |

### Arquitectura e integración

```mermaid
flowchart LR
    Movil["Kodular / Android"] -->|"Registro, login y OTP"| Auth["Supabase Auth"]
    Movil -->|"HTTPS REST + Bearer JWT"| API["Spring Boot en Render"]
    API -->|"Firma, claims y cuenta activa"| Auth
    API -->|"JDBC con identidad local y RLS"| BD["PostgreSQL: usuarios y pedidos"]
    API -->|"Eliminar cuenta propia"| Edge["Edge Function delete-my-account"]
    Edge -->|"Validación del usuario y Auth Admin"| Auth
    Auth -->|"FK: eliminación en cascada"| BD
```

El backend organiza los módulos `usuarios`, `pedidos` y `reportes` siguiendo
arquitectura hexagonal:

- **Dominio:** entidades y reglas de negocio, sin dependencias de HTTP ni Supabase.
- **Aplicación:** casos de uso y puertos de entrada/salida.
- **Adaptadores de entrada:** controladores REST y validación de solicitudes.
- **Adaptadores de salida:** repositorios JDBC, consultas de reportes e integración HTTP con Auth/Edge.
- **Configuración:** cableado de dependencias, Spring Security y contexto RLS por transacción.

Kodular obtiene la sesión en Supabase Auth y envía el JWT al backend. Las
operaciones de negocio se realizan mediante la API Spring, no mediante acceso
administrativo desde el móvil. La aplicación no es un proyecto Android/Gradle:
su fuente móvil es el archivo `.aia`; el `.apk` es el artefacto compilado.

#### API de negocio

| Recurso | Operaciones implementadas |
| --- | --- |
| Perfil propio | `POST /api/v1/usuarios`; `GET`, `PUT`, `DELETE /api/v1/usuarios/me` |
| Pedidos | `POST`, `GET /api/v1/pedidos`; `GET`, `PUT`, `DELETE /api/v1/pedidos/{id}` |
| Reportes | `GET /api/v1/reportes/usuarios/nombre-username`, `/usuarios/correo`, `/pedidos/estado-fechas`, `/pedidos/ubicacion` bajo `/api/v1/reportes` |
| Salud | `GET /actuator/health`, público y sin detalles internos |

La gestión de usuarios se limita a la **cuenta propia**: no hay CRUD administrativo
ni listado global de usuarios. POST/PUT de perfil reciben solo username y nombre;
la identidad y el correo proceden del JWT. Las contraseñas pertenecen a Supabase
Auth, no a `public.usuarios` ni al DTO de perfil.

### Autenticación y seguridad

- Spring Security valida firma ES256, emisor, expiración, audiencia, rol y UUID del JWT.
- `CuentaActivaFiltro` comprueba la cuenta mediante `GET /auth/v1/user` después de
  validar el JWT y antes de ejecutar el endpoint protegido; compara el ID con `sub`.
- No hay caché de cuentas activas. Una cuenta eliminada/no autorizada se rechaza
  con HTTP 401; un fallo de disponibilidad de Auth bloquea el acceso con HTTP 503.
- El backend obtiene el propietario del contexto validado, no de IDs suministrados
  por el cliente. JDBC aplica filtros de propietario y contexto RLS transaccional.
- Las políticas usan `usuarios.id = auth.uid()` y `pedidos.usuario_id = auth.uid()`.
  Las FK hacia `auth.users` eliminan los datos asociados al borrar la cuenta.
- La clave Supabase **publishable** incluida en el cliente es pública: no equivale
  a `service_role`, una clave secreta o una contraseña de base de datos.
- `CUENTA_PUBLISHABLE_KEY` sigue siendo compatible con el backend mediante
  `cuenta.publishable-key`; no es obligatorio agregar `SUPABASE_PUBLISHABLE_KEY`.

Estos controles no sustituyen una auditoría dinámica del móvil. El APK permite
HTTP sin cifrar y exporta sus actividades; el almacenamiento interno del SDK Auth
y sus copias de seguridad no están certificados por esta revisión. Los destinos
de integración encontrados son HTTPS. Consulte los límites en el informe V9.

### Instalación y uso

#### Requisitos

- Android 6.0/API 23 o superior y espacio suficiente para la instalación.
- Acceso a Internet y disponibilidad de Render/Supabase para operaciones remotas.
- Permiso de ubicación si se desea utilizar esa asistencia del dispositivo.
- Permiso de instalación desde la fuente de descarga elegida, solo para el APK confiable.

#### Pasos

1. Descargar el APK del enlace de archivos finales y comprobar su SHA-256 con el
   publicado en el informe V9. No desinstalar una versión con datos reales para
   resolver una actualización sin revisar antes compatibilidad y respaldo.
2. Instalarlo siguiendo las indicaciones de Android. No requiere instalar Java o Maven.
3. Registrarse e iniciar sesión; completar la confirmación por correo si la
   configuración de Supabase la solicita. Completar el perfil cuando corresponda.
4. Crear pedidos y gestionarlos desde **Mis pedidos**. Utilizar los filtros de reportes.
5. Desde el perfil, actualizar los datos propios o solicitar la eliminación de cuenta.
6. Para recuperar acceso, solicitar el código por correo y completar el flujo OTP.
7. Cerrar sesión al terminar. No compartir contraseñas, códigos OTP ni JWT.

**La entrega apunta a producción.** No ejecutar pruebas destructivas ni eliminar
cuentas de otras personas. Las pruebas técnicas deben emplear entornos aislados
y cuentas ficticias autorizadas.

Para revisar el código móvil, importar el AIA como proyecto separado en Kodular
Creator, sin sobrescribir el original. La compilación móvil se realiza allí.
Para requisitos de ejecución del backend, consultar su documentación específica;
no se requieren herramientas de desarrollo para utilizar el APK.

### Capturas de pantalla

Solo se publican capturas sin datos personales ni credenciales. Las restantes
permanecen fuera del repositorio hasta su saneamiento o autorización expresa.

| Captura | Contenido |
| --- | --- |
| [Reporte parametrizado por ubicación](screenshots/04_reportes.jpeg) | Filtro por país y resultado de un pedido de prueba: ID, fecha, estado, ciudad y valor; sin nombre ni correo |
| [Recuperación mediante OTP](screenshots/05_01_recuperacion.jpeg) | Diálogo de recuperación; no muestra correo, código OTP, contraseña ni JWT |

Las capturas de inicio, listado, perfil y recuperación con correo visible no se
incluyen porque contienen datos personales o no coinciden con el contenido
declarado. No se modificaron; requieren una versión saneada o autorización expresa.

### Estructura del repositorio

```text
app/                    AIA y APK; V9 es la entrega final, V8 se conserva
backend/                Backend hexagonal, pruebas y documentación técnica
database/               Esquema SQL, políticas RLS y documentación de eliminación
supabase/               Código y configuración de la Edge Function
docs/ENTREGA_V9.md      Registro académico/técnico de esta entrega
docs/historico/          Documentación histórica; NO_EJECUTAR no son migraciones activas
screenshots/            Capturas de evidencia; solo se publican las sanitizadas
```

No forman parte de la entrega los candidatos y diagnósticos de `app/salida/`,
archivos Postman locales con sesiones, `.env`, certificados ni configuración del
asistente. No utilizar inclusiones globales de Git para publicar esta entrega.

### Estado de validación y evidencias

- **Android V9:** el responsable confirmó que probó todas las funciones
  satisfactoriamente. Es una prueba declarada por el usuario, no repetida por el agente.
- **Backend:** suite local completa de 834 pruebas aprobadas; después del ajuste
  final de inyección HTTP se aprobaron 180 pruebas relacionadas. Son ejecuciones
  diferentes, no 1.014 casos independientes ni una nueva suite completa posterior.
- **Supabase real de pruebas:** el usuario comunicó éxito de las dos pruebas
  optativas del adaptador: cuenta activa y cuenta eliminada, una prueba cada una.
- **Integridad y firma:** ZIP/CRC de ambos artefactos correcto; `apksigner` de
  Android SDK Build Tools 36.0.0 verificó las firmas v1, v2 y v3 con código 0.
  v3.1 y v4 no están verificadas; dos entradas `META-INF/services` de Kotlin no
  están cubiertas por la firma JAR/v1. No se declara análisis antimalware ni
  certificación completa.
- **Capturas:** dos capturas sanitizadas integradas; las demás requieren
  saneamiento o autorización antes de publicarse.
- **Producción:** el usuario confirmó integración del PR #13 y despliegue correcto
  en Render. No se reprodujeron operaciones productivas durante esta preparación.

El detalle, la procedencia de cada evidencia y las limitaciones se encuentran en
[ENTREGA_V9.md](docs/ENTREGA_V9.md). Parte de la documentación previa del backend
conserva estados históricos; no debe interpretarse como una nueva ejecución.

#### Referencias técnicas

- [API de usuarios](backend/API_USUARIOS.md) y [API de pedidos](backend/API_PEDIDOS.md).
- [Reportes de usuarios](backend/API_REPORTES_USUARIOS.md) y [reportes de pedidos](backend/API_REPORTES_PEDIDOS.md).
- [Cuenta activa y JWT](backend/VALIDACION_CUENTA_ACTIVA.md).
- [Integración JDBC/RLS](backend/INTEGRACION_JDBC_RLS.md).
- [Eliminación de cuenta propia](database/DELETE_CUENTA_PROPIA.md).
- [Despliegue en Render](backend/DESPLIEGUE_RENDER.md).
