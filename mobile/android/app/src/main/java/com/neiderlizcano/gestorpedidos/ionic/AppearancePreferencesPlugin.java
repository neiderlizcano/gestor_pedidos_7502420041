package com.neiderlizcano.gestorpedidos.ionic;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppearancePreferences")
public class AppearancePreferencesPlugin extends Plugin {

    private static final String FILE = "gestor_pedidos_appearance";
    private static final String MODE = "mode";

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void read(PluginCall call) {
        JSObject result = new JSObject();
        result.put(MODE, preferences().getString(MODE, null));
        call.resolve(result);
    }

    @PluginMethod
    public void save(PluginCall call) {
        String mode = call.getString(MODE);
        if (!"light".equals(mode) && !"dark".equals(mode) && !"system".equals(mode)) {
            call.reject("Preferencia de apariencia inválida");
            return;
        }

        // Capacitor ejecuta las llamadas de plugins en su hilo de trabajo.
        if (preferences().edit().putString(MODE, mode).commit()) {
            call.resolve();
        } else {
            call.reject("No se pudo persistir la apariencia");
        }
    }
}
