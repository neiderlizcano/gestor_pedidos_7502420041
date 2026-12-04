package com.neider.gestorpedidos.usuarios.infraestructura.entrada.rest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.nio.charset.StandardCharsets;

import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.EliminarCuentaPropia;

import jakarta.servlet.Filter;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.filter.FormContentFilter;

/** Peticiones sin longitud declarada (como tras el proxy de Render o en HTTP/2), con FormContentFilter real. */
class CuerpoEliminacionFiltroTest {
    private final EliminarCuentaPropia eliminar = mock(EliminarCuentaPropia.class);
    private final EliminarCuentaControlador controlador = new EliminarCuentaControlador(eliminar);

    @Test
    void formularioSinBytesNiLongitudLlegaAlCasoDeUso() throws Exception {
        controlador.eliminar(filtrar(sinLongitud(""), new CuerpoEliminacionFiltro(), new FormContentFilter()));
        verify(eliminar).ejecutar();
    }

    @Test
    void formularioSinParametrosQueElFiltroConsumeSeRechaza() throws Exception {
        var solicitud = filtrar(sinLongitud("&&"), new CuerpoEliminacionFiltro(), new FormContentFilter());
        assertThatThrownBy(() -> controlador.eliminar(solicitud)).isInstanceOf(ServletRequestBindingException.class);
        verifyNoInteractions(eliminar);
    }

    @Test
    void cuerpoJsonSinLongitudSeRechaza() throws Exception {
        var original = sinLongitud("{}");
        original.setContentType(MediaType.APPLICATION_JSON_VALUE);
        var solicitud = filtrar(original, new CuerpoEliminacionFiltro(), new FormContentFilter());
        assertThatThrownBy(() -> controlador.eliminar(solicitud)).isInstanceOf(ServletRequestBindingException.class);
        verifyNoInteractions(eliminar);
    }

    @Test
    void sinElFiltroNoHayPruebaDeAusenciaDeCuerpoYSeRechaza() throws Exception {
        var solicitud = filtrar(sinLongitud(""), new FormContentFilter());
        assertThatThrownBy(() -> controlador.eliminar(solicitud)).isInstanceOf(ServletRequestBindingException.class);
        verifyNoInteractions(eliminar);
    }

    @Test
    void elFiltroNoLeeOtrosMetodos() throws Exception {
        var original = sinLongitud("{\"username\":\"a\"}");
        original.setMethod("PUT");
        var solicitud = filtrar(original, new CuerpoEliminacionFiltro());
        assertThat(solicitud.getAttribute(CuerpoEliminacionFiltro.CUERPO_PRESENTE)).isNull();
        assertThat(solicitud.getInputStream().readAllBytes()).hasSize(16);
    }

    private static MockHttpServletRequest sinLongitud(String cuerpo) {
        var solicitud = new MockHttpServletRequest("DELETE", CuerpoEliminacionFiltro.RUTA) {
            @Override
            public long getContentLengthLong() { return -1; }

            @Override
            public int getContentLength() { return -1; }
        };
        solicitud.setContentType(MediaType.APPLICATION_FORM_URLENCODED_VALUE);
        solicitud.setContent(cuerpo.getBytes(StandardCharsets.UTF_8));
        return solicitud;
    }

    private static HttpServletRequest filtrar(MockHttpServletRequest solicitud, Filter... filtros) throws Exception {
        var cadena = new MockFilterChain(new HttpServlet() { }, filtros);
        cadena.doFilter(solicitud, new MockHttpServletResponse());
        return (HttpServletRequest) cadena.getRequest();
    }
}
