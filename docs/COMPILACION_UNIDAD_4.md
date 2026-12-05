# Instalación y compilación de Unidad 4

El cliente Ionic se encuentra en `mobile/`. Necesitas Node.js 24 y npm 11 o superior. Para compilar el APK de pruebas, instala JDK 21 y Android SDK Platform 36. El APK requiere Android 7.0 o posterior (API 24) y se compila con SDK objetivo 36.

## Preparar el proyecto

Desde PowerShell, clona la rama y prepara la configuración local.

```powershell
git clone --branch Unidad_4 https://github.com/neiderlizcano/gestor_pedidos_7502420041.git
Set-Location gestor_pedidos_7502420041/mobile
npm.cmd ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Completa `.env.local` con los campos de la [plantilla de configuración](../mobile/.env.example). La autenticación requiere el origen HTTPS de Supabase (`VITE_SUPABASE_URL`) y la clave pública del cliente (`VITE_SUPABASE_PUBLISHABLE_KEY`) del proyecto autorizado. `VITE_NATIVE_API_BASE_URL` define el origen HTTPS en Android y apunta a Render por defecto. En el navegador, con `VITE_API_BASE_URL` vacía, Vite usa su proxy de desarrollo. Utiliza solo configuración pública en las variables del cliente.

## Ejecutar y compilar

Para usar el navegador, ejecuta `npm.cmd run dev` desde `mobile/` y abre `http://localhost:5174`. Puedes ejecutar las comprobaciones en otra terminal.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

Configura `JAVA_HOME` para JDK 21 y `ANDROID_HOME` para tu SDK. Desde `mobile/`, sincroniza Capacitor y compila el APK debug.

```powershell
npx.cmd cap sync android
Set-Location android
.\gradlew.bat :app:assembleDebug
```

El resultado queda en `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. También puedes abrir `mobile/android/` en Android Studio. Consulta la [matriz de validación](VALIDACION_C4-07B.md) para ver qué pruebas se ejecutaron y cuáles siguen pendientes.
