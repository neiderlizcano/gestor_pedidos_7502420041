package com.neider.gestorpedidos.configuracion.usuarios;

import com.neider.gestorpedidos.configuracion.seguridad.UsuarioAutenticado;
import com.neider.gestorpedidos.usuarios.aplicacion.caso.EliminarCuentaPropiaCasoUso;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.EliminarCuentaPropia;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.salida.EliminarCuenta;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.salida.IdentidadCuentaAutenticada;
import com.neider.gestorpedidos.usuarios.infraestructura.entrada.rest.CuerpoEliminacionFiltro;

import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration(proxyBeanMethods = false)
@Profile("persistencia")
public class EliminarCuentaConfiguracion {
    @Bean
    IdentidadCuentaAutenticada identidadCuenta(UsuarioAutenticado usuario) {
        return usuario::usuarioActual;
    }

    // Antes de FormContentFilter (orden -9900) para ver los bytes del cuerpo sin consumir
    @Bean
    FilterRegistrationBean<CuerpoEliminacionFiltro> cuerpoEliminacionFiltro() {
        var registro = new FilterRegistrationBean<>(new CuerpoEliminacionFiltro());
        registro.addUrlPatterns(CuerpoEliminacionFiltro.RUTA);
        registro.setOrder(Ordered.HIGHEST_PRECEDENCE + 10);
        return registro;
    }

    @Bean
    EliminarCuentaPropia eliminarCuentaPropia(EliminarCuenta cuentas, IdentidadCuentaAutenticada identidad) {
        return new EliminarCuentaPropiaCasoUso(cuentas, identidad);
    }
}
