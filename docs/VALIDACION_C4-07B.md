# Validación integral C4-07B

Ejecutada el 5 de diciembre de 2026, hora de Colombia. Rama `Unidad_4` del worktree `gestor_pedidos_c4_ionic`.

C4-07A.4 quedó publicado en el commit [7da001397547b1b89648f893b4c2bea70ce800cd](https://github.com/neiderlizcano/gestor_pedidos_7502420041/commit/7da001397547b1b89648f893b4c2bea70ce800cd). Se comprobaron 35 rutas, incluidos dos traslados, y 13 PNG sintéticos sin metadatos textuales ni EXIF. El SHA remoto se verificó con `git ls-remote` y el worktree quedó limpio antes de C4-07B.

## Entornos y resultado de compilación

- **APK del SHA publicado.** Compilada desde `git archive` con los adaptadores del proyecto y las variables públicas existentes. SHA-256 `5cdf4f217e7d762dbe0c953e3b58d09f11731a7bff8c3be4d849525a5b696bf3`.
- **Candidata debug C4-07B.** Compilada desde el mismo SHA más la corrección local de apariencia. SDK mínimo 24, SDK objetivo y de compilación 36, Java 21 y Capacitor 8. Los bytes de los JS y CSS empaquetados coinciden con el build web. La inspección del APK confirmó la configuración pública HTTPS y no detectó adaptadores sintéticos, archivos de entorno o claves administrativas. SHA-256 `025fd8f6eb33ab3d9fe4f569c42789ee2294ddee429d76b39033d0c4c8f3ee66`.
- **APK sintética y Chrome.** Copia temporal con adaptadores en memoria y paquete Android independiente. Sus cuentas, direcciones, importes y respuestas se simularon. Las comprobaciones físicas de interfaz utilizaron un emulador Android API 37 con WebView 145.0.7632.218. No se usó un dispositivo físico.
- **Servicios reales.** Solo diagnóstico público de Render y lectura de ajustes públicos de autenticación de Supabase. Sin sesiones de usuario, envíos de correo ni escrituras.

## Matriz de pruebas

| ID | Módulo | Caso | Entorno | Resultado esperado | Resultado obtenido | Estado | Evidencia | Observaciones |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ENT-01 | Compilación | SHA, SDK y configuración pública | CLI, APK real | Binario trazable al código verificado | APK del SHA publicado y candidata local identificadas por SHA-256 | Aprobada | `git archive`, Gradle, `aapt`, ZIP | Candidata debug |
| ENT-02 | Privacidad | Ausencia de fixtures y claves administrativas | APK real | Adaptadores reales y entorno cliente autorizado | Orígenes esperados; escaneo de archivos y bundle sin coincidencias privadas | Aprobada | `public-env.ts`, `supabase-config.ts`, inspección ZIP | La clave cliente no aparece en el informe |
| AUT-01 | Regresión | Vitest completo | CLI, simulación | Pasa la suite | 771/771 sobre HEAD; 774/774 en 49 archivos con corrección | Aprobada | Vitest | 3 pruebas nuevas |
| AUT-02 | Regresión | Typecheck, build web y Android, whitespace | CLI | Sin errores | Pasaron typecheck, build, sync, Gradle y `git diff --check` | Aprobada | `vue-tsc`, Vite, Capacitor, Gradle | Vite conserva el aviso de chunk grande |
| AUT-03 | Instrumentación | Suite regular, paquete y Keystore | Emulador real, datos de prueba | Suite sin fallos | 39 aprobadas, 0 fallidas, 2 omitidas por requerir argumentos | Aprobada | `am instrument`, códigos 0 y -4 | Igual en HEAD y candidata |
| AUT-04 | Instrumentación | Preparar barrera, detener, verificar en otro proceso | Emulador real, datos de prueba | Sesión inválida permanece bloqueada y se admite una nueva | `prepare` 1/1 y `verify` 1/1 por separado en ambas APK | Aprobada | `ProcessRestartInstrumentedTest` | Las dos omisiones de AUT-03 quedan cubiertas |
| NAV-01 | Navegación | Atrás del sistema con historial y teclado | Emulador, sintético | Regresa de pantalla o esconde primero el teclado | Apariencia → Perfil; teclado oculto sin abandonar la edición | Aprobada | ADB `KEYCODE_BACK` | A 360 dp el teclado oculta la barra; área visible de 194 px CSS |
| NAV-02 | Pedidos y perfil | Atrás con borrador, continuar y descartar | Emulador y Chrome, sintético | Diálogo; continuar conserva y descartar permite salir | Ambos avisos verificados; cancelar mantuvo ruta y descartar permitió volver | Aprobada | `draft-exit.spec.ts`, ADB y CDP | Guardia compartida |
| NAV-03 | Sesión | Cerrar sesión con aviso de borrador abierto | Emulador y Chrome, sintético | Login, sin diálogo ni datos anteriores | El cierre retiró el diálogo y desmontó la vista de perfil | Aprobada | CDP, `draft-exit.spec.ts` | Cierre simulado |
| NAV-04 | Seguridad | Ruta privada directa sin sesión | Emulador, APK real | Solicita login y oculta navegación privada | `/pedidos` llevó a login sin barra privada | Aprobada | Candidata Android por CDP | No se inició sesión |
| NAV-05 | Seguridad | Cambio de A a B y respuesta anterior | Emulador, Chrome y Vitest, sintético | Solo se muestra B; se descarta la respuesta anterior | El perfil previo desapareció y pasaron las pruebas de respuestas tardías | Aprobada | Pruebas de vistas, perfil y pedidos | Aislamiento REST real pendiente |
| TEM-01 | Apariencia | Detención forzada inmediata tras Oscuro | Emulador, sintético | Reaparece el tema confirmado | HEAD volvió a Claro 3/3; candidata conservó Oscuro 3/3 | Corregida | Tema visible antes del `force-stop`; proceso nuevo después | Ventana previa a la confirmación cubierta aparte en Vitest |
| TEM-02 | Apariencia | Inicio desde fondo, cierre desde Recientes y Sistema | Emulador y Chrome, sintético | Tema restaurado; Sistema sigue al dispositivo | Fondo y Recientes conservaron Oscuro; Sistema respondió a ambos cambios | Aprobada | ADB, WebView, Chromium y pruebas de apariencia | Chrome sigue usando almacenamiento del navegador |
| PED-01 | Pedidos | Calendario cancelado y fechas opcionales vacías | Chrome y Vitest, sintético | Cancelar conserva campos vacíos | Envío y entrega siguieron sin fecha; cero escrituras | Aprobada | `DateField.vue`, CDP, reglas de pedidos | Se renderizó el calendario de Ionic |
| PED-02 | Pedidos | Alta, consulta, actualización, eliminación, persistencia, búsqueda, filtros y validaciones | Vitest y Chrome, sintético | Contratos, propietario, validación y estados coherentes | Pasaron reglas, adaptador y modelos de vista; lista, detalle y formulario visibles | Aprobada en simulación | `order-*.spec.ts` | Paridad funcional con datos reales pendiente |
| PER-01 | Perfil | Consultar, crear y actualizar; sin editar correo | Vitest y Chrome, sintético | Datos propios; alta y edición solo de campos permitidos | Edición, alta, correo de solo lectura y validación comprobados | Aprobada en simulación | `profile-*.spec.ts`, recorrido Chrome | Escrituras reales requieren autorización |
| PER-02 | Perfil | Cancelar o confirmar eliminación, HTTP 400 | Vitest y Chrome, sintético | Cancelar no envía; 400 tiene mensaje específico; éxito cierra sesión | El flujo cancelado hizo cero llamadas, el error conservó la sesión y el éxito simulado mostró el aviso | Aprobada en simulación | `profile-http.spec.ts`, recorrido Chrome | Ninguna cuenta real eliminada |
| ERR-01 | Escrituras | Respuesta incierta tras guardar | Vitest y Chrome, sintético | Bloquea reintento hasta reconciliar | Perfil bloqueó Guardar y volvió a habilitarlo al consultar; pruebas de pedidos pasaron | Aprobada | `profile-view-model.spec.ts`, `order-view-models.spec.ts`, Chrome | No se inducen fallas sobre datos reales |
| VIS-01 | Interfaz | Login, Registro, Recuperación, Inicio, Pedidos, detalle, formulario, cuatro reportes, Perfil y Apariencia | Chrome y emulador, sintético | Muestra representativa legible y navegación adaptable | 15 comprobaciones de disposición en Chrome; teclado y barra verificados en Android | Aprobada | CDP, revisión visual; horizontales a 800 CSS px y escritorio a 1280 | Fotos de QA fuera de Git |
| REAL-01 | Render | Salud pública HTTP | CLI y candidata Android | JSON UP y pantalla Disponible | Primer intento en CLI agotó 70 s; dos siguientes HTTP 200 en 536 y 814 ms; Android Disponible en 807 ms de consulta | Aprobada con incidencia | `GET /actuator/health`, Diagnóstico | Causa del primer timeout sin confirmar |
| REAL-02 | Supabase | Correspondencia operativa de URL y clave cliente | CLI, servicio real | Ajustes públicos accesibles | HTTP 200 en 1.476 ms | Aprobada | `GET /auth/v1/settings` | No valida credenciales de usuario ni OTP |
| REAL-03 | Autenticación | Login, logout, restauración y acceso privado autenticado | Android conectado | Cuenta controlada inicia, reabre y sale sin datos residuales | Pendiente de inicio de sesión manual | Pendiente de usuario | `auth-*.spec.ts`, prueba real de acceso sin sesión NAV-04 | Introducir contraseña directamente en la APK |
| REAL-04 | Autenticación | Registro y recuperación por correo y OTP | Android conectado | Registro permitido; OTP cambia contraseña y obliga a autenticar de nuevo | Simulación aprobada; envío y recepción reales pendientes | Pendiente de usuario | `password-recovery-*.spec.ts`, `recovery-forms.spec.ts` | Cuenta desechable; autorización para crearla; OTP solo en la APK |
| REAL-05 | Perfil | Consulta del perfil propio con sesión | Android conectado | Nombre, username y correo coinciden con la cuenta de prueba | Pendiente de sesión controlada | Pendiente de usuario | PER-01 | Lectura únicamente |
| REAL-06 | Perfil | Crear, editar y eventualmente eliminar el perfil/cuenta autorizados | Android conectado | Campos correctos, confirmación explícita y estado posterior consistente | Sin ejecución real | Pendiente de autorización | PER-01, PER-02 | No probar eliminación en la cuenta habitual |
| REAL-07 | Pedidos | Crear, consultar, editar, eliminar y reabrir un pedido propio | Android conectado | Persisten los cambios; eliminación solo del pedido autorizado | Sin ejecución real | Pendiente de autorización | PED-01, PED-02 | Un pedido de prueba si se autoriza, con ID conocido |
| REAL-08 | Pedidos | Búsqueda, filtros y validaciones en registros propios | Android conectado | Solo coincidencias de la cuenta; datos inválidos se rechazan | Pendiente de sesión y registros de prueba existentes | Pendiente de usuario | PED-02 | Casos que no guardan se pueden ejecutar sin autorización de escritura |
| REAL-09 | Reportes de perfil | Nombre/username y correo propio | Vitest, Chrome; API pendiente | Coincidencia del perfil autorizado y vacío sin coincidencias | Contratos, errores y estados pasaron en simulación | Pendiente de usuario para API | `report-http.spec.ts`, `report-view-models.spec.ts` | Después de login de la cuenta de prueba |
| REAL-10 | Reportes de pedidos | Estado/fechas y ubicación, vacíos, error y Cargar más | Vitest, Chrome; API pendiente | Solo pedidos propios; paginación sin duplicados; errores manejados | Contratos y paginación pasaron en simulación | Pendiente de usuario para API | `report-rules.spec.ts`, `report-view-models.spec.ts` | Cargar más en real solo si ya hay suficientes registros autorizados |
| REAL-11 | Seguridad | Aislamiento con dos cuentas controladas e ID de pedido conocido | Android conectado | B solo accede a sus pedidos; el pedido de A no se muestra después del cambio | Cambio de vista aprobado con mocks; aislamiento REST real pendiente | Pendiente de usuario | NAV-05, contratos de pedido | Sin enumerar IDs; usar solo datos de las dos cuentas autorizadas |

## Hallazgo y corrección

**Medio, corregido localmente.** En Android, elegir Oscuro y ejecutar de inmediato `am force-stop` hacía que el nuevo proceso recuperara Claro. En el SHA publicado ocurrió 3/3 veces aun cuando el tema ya se había aplicado y `localStorage` devolvía Oscuro. Tras enviar la app al fondo se recuperó Oscuro normalmente. El resultado coincide con el [lote diferido de escritura del WebView de Chromium](https://chromium.googlesource.com/chromium/src/%2B/b14fe8287f63afff6b08eeff8743bf8d6dfb4db8/components/services/storage/dom_storage/local_storage_impl.cc).

Android guarda ahora una sola preferencia visual en un archivo privado dedicado de `SharedPreferences`. El [guardado síncrono de Android](https://developer.android.com/reference/android/content/SharedPreferences.Editor#commit()) se ejecuta en el hilo de plugins de Capacitor. La interfaz confirma y aplica la selección después de que el guardado informa éxito. Si falla, mantiene el tema anterior y permite reintentar. Si todavía no hay valor nativo, respeta el que guardó el WebView. La app conserva el comportamiento web y el almacenamiento seguro de sesión. Una detención anterior a la confirmación puede conservar el tema anterior.

**Bajo, observación operativa.** El primer diagnóstico de Render agotó el plazo de la consulta de CLI. No se reprodujo en los dos reintentos ni en el diagnóstico Android. La medición no separa procesamiento del servidor de tránsito de red.

**Mejora opcional.** Vite sigue avisando de un chunk inicial minificado mayor de 500 kB. El cambio local sube aproximadamente 0,42 kB el total JS/CSS comprimido. No se modificó el empaquetado para resolver este aviso.

No se detectaron hallazgos críticos o altos en los casos ejecutados.

## Rendimiento

| Medición | HEAD publicado | Candidata |
| --- | ---: | ---: |
| APK debug | 4.676.397 B | 5.124.876 B |
| JS y CSS sin compresión | 1.781.023 B | 1.781.878 B |
| JS y CSS gzip nivel 6, sumados por archivo | 450.399 B | 450.815 B |
| Arranque frío de la Activity, tres muestras | — | 1.649, 2.021 y 1.783 ms |
| Desde ADB hasta observar Login en frío | — | 3.950, 6.244 y 4.414 ms |
| Reapertura desde fondo, mismo PID, hasta observar Login | — | 636, 632 y 557 ms |
| Render desde Diagnóstico | — | 807 ms de consulta, 910 ms hasta observar el resultado desde el host |

Los tiempos de observación de Login incluyen ADB, conexión al inspector y comprobación de la pantalla. Son medidas de laboratorio de un emulador sin sesión. El tiempo de Render mide la consulta completa, incluida la red.

Las entradas comprimidas del APK suman solo 1.401 B adicionales. Casi toda la diferencia de tamaño de los dos APK corresponde a bytes del contenedor fuera de esas entradas.

## Intervención y dictamen

Para cerrar REAL-03 a REAL-11, abrir la candidata en un Android de prueba y usar dos cuentas controladas. Escribir contraseña y OTP directamente en sus pantallas. Primero verificar login, consultar el perfil, los cuatro reportes y un pedido propio con ID conocido, reabrir la aplicación y cerrar sesión. Repetir la lectura del ID de prueba con la segunda cuenta controlada. Para registro OTP, alta de un pedido o cualquier eliminación se requiere una autorización específica; la cuenta habitual queda fuera de las eliminaciones.

**Candidata debug apta para la validación final. APK definitivo pendiente.** Quedan la confirmación en dispositivo físico con sesiones controladas y los casos reales de la matriz que requieren intervención. La corrección y este informe quedan locales, sin staging, commit ni push. El SHA publicado sigue siendo `7da001397547b1b89648f893b4c2bea70ce800cd`.
