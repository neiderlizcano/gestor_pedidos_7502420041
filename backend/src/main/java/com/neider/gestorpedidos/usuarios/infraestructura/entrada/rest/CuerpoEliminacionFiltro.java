package com.neider.gestorpedidos.usuarios.infraestructura.entrada.rest;

import java.io.IOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Comprueba si el DELETE de la cuenta trae bytes de cuerpo antes de que FormContentFilter
 * pueda consumirlos. Asi el controlador no depende de Content-Length ni de Content-Type,
 * que los proxies (Render) pueden quitar o los clientes (Android) anadir sin cuerpo.
 * Debe registrarse antes de FormContentFilter; si no se ejecuta, el controlador rechaza.
 */
public final class CuerpoEliminacionFiltro extends OncePerRequestFilter {
    public static final String RUTA = "/api/v1/usuarios/me";
    static final String CUERPO_PRESENTE = CuerpoEliminacionFiltro.class.getName() + ".CUERPO_PRESENTE";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"DELETE".equals(request.getMethod());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        // Leer un byte basta: si existe, la peticion se rechaza y el byte perdido no importa.
        // Un cuerpo ilegible (encuadre malformado) cuenta como presente: la autenticacion
        // decide primero (401) y despues el controlador lo rechaza (400).
        boolean presente;
        try {
            presente = request.getInputStream().read() != -1;
        } catch (IOException ilegible) {
            presente = true;
        }
        request.setAttribute(CUERPO_PRESENTE, presente);
        chain.doFilter(request, response);
    }
}
