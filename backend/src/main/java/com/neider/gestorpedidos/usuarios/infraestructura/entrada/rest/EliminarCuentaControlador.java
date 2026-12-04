package com.neider.gestorpedidos.usuarios.infraestructura.entrada.rest;

import java.io.IOException;

import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.EliminarCuentaPropia;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("persistencia")
public class EliminarCuentaControlador {
    private final EliminarCuentaPropia eliminar;

    public EliminarCuentaControlador(EliminarCuentaPropia eliminar) {
        this.eliminar = eliminar;
    }

    @DeleteMapping("/api/v1/usuarios/me")
    public ResponseEntity<Void> eliminar(HttpServletRequest solicitud)
            throws IOException, ServletRequestBindingException {
        // No hay representacion de entrada. La ausencia de cuerpo se comprueba con los bytes
        // reales, leidos por CuerpoEliminacionFiltro antes de que FormContentFilter los consuma.
        // Content-Type sin cuerpo se tolera: HttpURLConnection de Android (CapacitorHttp) lo
        // anade a todo DELETE y el proxy de Render puede quitar Content-Length: 0. Si el
        // filtro no se ejecuto, no hay prueba de ausencia de cuerpo y se rechaza. Transfer-Encoding
        // sin bytes tampoco se rechaza: el proxy puede reencuadrar la peticion.
        Object cuerpoPresente = solicitud.getAttribute(CuerpoEliminacionFiltro.CUERPO_PRESENTE);
        if (!Boolean.FALSE.equals(cuerpoPresente)
                || solicitud.getQueryString() != null || solicitud.getContentLengthLong() > 0
                || !solicitud.getParameterMap().isEmpty()
                || solicitud.getInputStream().read() != -1) {
            throw new ServletRequestBindingException("La eliminacion no admite cuerpo ni parametros.");
        }
        eliminar.ejecutar();
        return ResponseEntity.noContent().build();
    }
}
