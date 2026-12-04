package com.neider.gestorpedidos.usuarios.infraestructura.entrada.rest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.DatosPerfilComando;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.ActualizarPerfil;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.entrada.EliminarCuentaPropia;
import com.neider.gestorpedidos.usuarios.aplicacion.puerto.salida.VerificarCuentaActiva;
import com.neider.gestorpedidos.usuarios.dominio.Usuario;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.ServletContextInitializerBeans;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.filter.FormContentFilter;

/**
 * Tomcat real con el contexto completo del perfil persistencia (sin abrir conexiones a la base),
 * JWT ES256 real con JWKS local y caso de uso de eliminacion simulado. Las peticiones se escriben
 * por socket para controlar el encuadre HTTP/1.1 exacto (Content-Length, Transfer-Encoding).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("persistencia")
@Import(EliminarCuentaHttpIntegracionTest.EndpointEco.class)
class EliminarCuentaHttpIntegracionTest {
    private static final UUID A = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final String RUTA = CuerpoEliminacionFiltro.RUTA;
    private static final String EMISOR = "https://supabase.invalid/auth/v1";
    private static final String FORM = "application/x-www-form-urlencoded";
    private static final ECKey FIRMA = clave();
    private static final HttpServer JWKS = iniciarJwks();

    @LocalServerPort private int puerto;
    @Autowired private ConfigurableApplicationContext contexto;
    @MockitoBean private EliminarCuentaPropia eliminar;
    @MockitoBean private VerificarCuentaActiva cuentas;
    @MockitoBean private ActualizarPerfil actualizar;

    @RestController
    static class EndpointEco {
        @DeleteMapping("/prueba/eco-cuerpo")
        String eco(HttpServletRequest solicitud) throws IOException {
            return solicitud.getAttribute(CuerpoEliminacionFiltro.CUERPO_PRESENTE) + ":"
                    + new String(solicitud.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @DynamicPropertySource
    static void configurar(DynamicPropertyRegistry propiedades) {
        propiedades.add("spring.security.oauth2.resourceserver.jwt.issuer-uri", () -> EMISOR);
        propiedades.add("spring.security.oauth2.resourceserver.jwt.jwk-set-uri",
                () -> "http://127.0.0.1:" + JWKS.getAddress().getPort() + "/jwks");
        // Construir el DataSource no abre conexiones; ningun caso llega a la base
        propiedades.add("spring.datasource.url", () -> "jdbc:postgresql://127.0.0.1:9/sin_base");
        propiedades.add("spring.datasource.username", () -> "sin_usuario");
        propiedades.add("spring.datasource.password", () -> "sin_clave");
        propiedades.add("DB_SSL_ROOT_CERT", () -> "sin_certificado");
        propiedades.add("cuenta.edge-function-url", () -> "https://supabase.invalid/functions/v1/delete-my-account");
        propiedades.add("cuenta.publishable-key", () -> "sb_publishable_sintetica");
        propiedades.add("seguridad.cuenta.publishable-key", () -> "sb_publishable_sintetica");
    }

    @AfterAll
    static void cerrar() { JWKS.stop(0); }

    @BeforeEach
    void limpiar() { clearInvocations(eliminar); }

    // 1. Registro y orden efectivos
    @Test
    void filtroRegistradoSoloEnLaRutaYAntesDeFormContentFilter() {
        List<String> orden = new ArrayList<>();
        String patrones = null;
        for (var inicializador : new ServletContextInitializerBeans(contexto.getBeanFactory())) {
            if (inicializador instanceof FilterRegistrationBean<?> registro) {
                if (registro.getFilter() instanceof CuerpoEliminacionFiltro) {
                    orden.add("cuerpo");
                    patrones = String.join(",", registro.getUrlPatterns());
                } else if (registro.getFilter() instanceof FormContentFilter) {
                    orden.add("form");
                }
            }
        }
        assertThat(orden).containsExactly("cuerpo", "form");
        assertThat(patrones).isEqualTo(RUTA);
    }

    // 3. Peticiones vacias: Android, Render sin longitud, sin Content-Type, chunked vacio
    @ParameterizedTest
    @ValueSource(strings = {
            "",                                                              // sin Content-Type ni longitud
            "Content-Length: 0\r\n",                                         // sin Content-Type, longitud 0
            "Content-Type: " + FORM + "\r\nContent-Length: 0\r\n",           // Android (HttpURLConnection)
            "Content-Type: " + FORM + "\r\n",                                // Android tras quitar Content-Length
            "Content-Type: application/json\r\nContent-Length: 0\r\n",
            "Content-Type: application/json\r\n",
            "Content-Type: " + FORM + "\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n"})  // reencuadrado vacio
    void peticionVaciaAutenticadaDevuelve204(String cabeceras) throws Exception {
        var respuesta = enviar("DELETE", RUTA, token(), cabeceras);
        assertThat(respuesta).startsWith("HTTP/1.1 204");
        verify(eliminar).ejecutar();
    }

    // 4. Cualquier cuerpo se rechaza sin ejecutar la eliminacion
    @ParameterizedTest
    @ValueSource(strings = {
            "Content-Type: application/json\r\nContent-Length: 2\r\n\r\n{}",
            "Content-Type: " + FORM + "\r\nContent-Length: 4\r\n\r\nid=x",
            "Content-Type: " + FORM + "\r\nContent-Length: 2\r\n\r\n&&",
            "Content-Type: " + FORM + "\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n&&\r\n0\r\n",
            "Content-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n{}\r\n0\r\n",
            "Transfer-Encoding: chunked\r\n\r\n1\r\n \r\n0\r\n"})
    void peticionConCuerpoSeRechaza(String cabecerasYCuerpo) throws Exception {
        var respuesta = enviar("DELETE", RUTA, token(), cabecerasYCuerpo);
        assertThat(respuesta).startsWith("HTTP/1.1 400");
        verifyNoInteractions(eliminar);
    }

    @Test
    void parametrosDeConsultaSeRechazan() throws Exception {
        assertThat(enviar("DELETE", RUTA + "?id=" + A, token(), "Content-Type: " + FORM + "\r\nContent-Length: 0\r\n"))
                .startsWith("HTTP/1.1 400");
        verifyNoInteractions(eliminar);
    }

    // 5. Sin autenticacion sigue siendo 401, con o sin cuerpo y con las cabeceras de Android
    @ParameterizedTest
    @ValueSource(strings = {"ausente", "invalido"})
    void sinAutenticacionDevuelve401(String caso) throws Exception {
        String bearer = caso.equals("ausente") ? null : "no.es.valido";
        assertThat(enviar("DELETE", RUTA, bearer, "Content-Type: " + FORM + "\r\nContent-Length: 0\r\n"))
                .startsWith("HTTP/1.1 401");
        assertThat(enviar("DELETE", RUTA, bearer, "Content-Type: " + FORM + "\r\n")).startsWith("HTTP/1.1 401");
        assertThat(enviar("DELETE", RUTA, bearer, "Content-Type: application/json\r\nContent-Length: 2\r\n\r\n{}"))
                .startsWith("HTTP/1.1 401");
        verifyNoInteractions(eliminar);
    }

    // 6. Otras rutas y metodos no pasan por el filtro y conservan su cuerpo
    @Test
    void otraRutaDeleteNoSeFiltraYConservaElCuerpo() throws Exception {
        var respuesta = enviar("DELETE", "/prueba/eco-cuerpo", token(),
                "Content-Type: application/json\r\nContent-Length: 2\r\n\r\n{}");
        assertThat(respuesta).startsWith("HTTP/1.1 200").endsWith("null:{}");
    }

    @Test
    void putEnLaMismaRutaRecibeElCuerpoCompleto() throws Exception {
        when(actualizar.ejecutar(any())).thenAnswer(invocacion -> {
            DatosPerfilComando comando = invocacion.getArgument(0);
            return new Usuario(A, comando.username(), comando.nombre(), "a@example.invalid");
        });
        String cuerpo = "{\"username\":\"ana\",\"nombre\":\"Ana\"}";
        var respuesta = enviar("PUT", RUTA, token(), "Content-Type: application/json\r\nContent-Length: "
                + cuerpo.length() + "\r\n\r\n" + cuerpo);
        assertThat(respuesta).startsWith("HTTP/1.1 200").contains("\"username\":\"ana\"");
        verify(actualizar).ejecutar(new DatosPerfilComando("ana", "Ana"));
        verifyNoInteractions(eliminar);
    }

    // 7. Las validaciones de transporte de Tomcat se conservan y no producen 204
    @ParameterizedTest
    @ValueSource(strings = {
            "Transfer-Encoding: chunked\r\n\r\nzz\r\n0\r\n",                    // fragmento malformado
            "Content-Length: 0\r\nContent-Length: 1\r\n",                       // longitudes contradictorias
            "Content-Length: 0\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n{}\r\n0\r\n"})  // CL y TE con bytes
    void encuadreInvalidoOConBytesSeRechaza(String cabeceras) throws Exception {
        assertThat(enviar("DELETE", RUTA, token(), cabeceras)).startsWith("HTTP/1.1 400");
        verifyNoInteractions(eliminar);
    }

    @Test
    void encuadreMalformadoSinTokenSigueSiendo401() throws Exception {
        assertThat(enviar("DELETE", RUTA, null, "Transfer-Encoding: chunked\r\n\r\nzz\r\n0\r\n"))
                .startsWith("HTTP/1.1 401");
        verifyNoInteractions(eliminar);
    }

    // RFC 9112 6.3: Transfer-Encoding prevalece sobre Content-Length; sin fragmentos no hay cuerpo
    @Test
    void contentLengthYTransferEncodingVaciosSiguenLaPrecedenciaDeTomcat() throws Exception {
        assertThat(enviar("DELETE", RUTA, token(), "Content-Length: 0\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n"))
                .startsWith("HTTP/1.1 204");
        verify(eliminar).ejecutar();
    }

    // RFC 9112 6.1: con Content-Length y Transfer-Encoding a la vez, el servidor debe cerrar la
    // conexion tras responder; una segunda peticion en la misma conexion no se procesa.
    @Test
    void contentLengthYTransferEncodingCierranLaConexionTrasResponder() throws Exception {
        String ambiguo = "DELETE " + RUTA + " HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + token()
                + "\r\nContent-Length: 0\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n";
        String respuesta = enviarCrudo(ambiguo + segundaPeticion());
        assertThat(respuesta.split("HTTP/1\\.1 ", -1)).hasSize(2);
        assertThat(respuesta).startsWith("HTTP/1.1 204").containsIgnoringCase("Connection: close");
        verify(eliminar, times(1)).ejecutar();
    }

    // Control: sin la ambiguedad, la conexion persistente procesa ambas peticiones
    @Test
    void sinAmbiguedadLaConexionPersistenteProcesaAmbas() throws Exception {
        String normal = "DELETE " + RUTA + " HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + token()
                + "\r\nContent-Length: 0\r\n\r\n";
        String respuesta = enviarCrudo(normal + segundaPeticion());
        assertThat(respuesta.split("HTTP/1\\.1 204", -1)).hasSize(3);
        verify(eliminar, times(2)).ejecutar();
    }

    private String segundaPeticion() throws JOSEException {
        return "DELETE " + RUTA + " HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + token()
                + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
    }

    /** Envia los bytes exactos y lee hasta que el servidor cierra (o falla por tiempo). */
    private String enviarCrudo(String peticiones) throws IOException {
        try (var socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", puerto), 5000);
            socket.setSoTimeout(10000);
            socket.getOutputStream().write(peticiones.getBytes(StandardCharsets.UTF_8));
            socket.getOutputStream().flush();
            return leer(socket.getInputStream());
        }
    }

    /** Escribe la peticion tal cual; el texto despues de una linea vacia ya incluido es el cuerpo. */
    private String enviar(String metodo, String ruta, String bearer, String cabecerasYCuerpo) throws IOException {
        var texto = new StringBuilder(metodo).append(' ').append(ruta).append(" HTTP/1.1\r\n")
                .append("Host: localhost\r\nAccept: application/json\r\nConnection: close\r\n");
        if (bearer != null) texto.append("Authorization: Bearer ").append(bearer).append("\r\n");
        texto.append(cabecerasYCuerpo);
        if (!cabecerasYCuerpo.contains("\r\n\r\n")) texto.append("\r\n");
        else if (cabecerasYCuerpo.contains("chunked")) texto.append("\r\n");
        try (var socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", puerto), 5000);
            socket.setSoTimeout(10000);
            socket.getOutputStream().write(texto.toString().getBytes(StandardCharsets.UTF_8));
            socket.getOutputStream().flush();
            return leer(socket.getInputStream());
        }
    }

    private static String leer(InputStream entrada) throws IOException {
        var salida = new ByteArrayOutputStream();
        entrada.transferTo(salida);
        return salida.toString(StandardCharsets.UTF_8).trim();
    }

    private static String token() throws JOSEException {
        var datos = new JWTClaimsSet.Builder().issuer(EMISOR).audience("authenticated").subject(A.toString())
                .claim("role", "authenticated").claim("email", "a@example.invalid")
                .issueTime(Date.from(Instant.now().minusSeconds(60)))
                .expirationTime(Date.from(Instant.now().plusSeconds(300))).build();
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(FIRMA.getKeyID()).build(), datos);
        jwt.sign(new ECDSASigner(FIRMA));
        return jwt.serialize();
    }

    private static ECKey clave() {
        try {
            return new ECKeyGenerator(Curve.P_256).keyID("integracion-es256").generate();
        } catch (JOSEException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static HttpServer iniciarJwks() {
        try {
            HttpServer servidor = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            byte[] contenido = new JWKSet(FIRMA.toPublicJWK()).toString().getBytes(StandardCharsets.UTF_8);
            servidor.createContext("/jwks", intercambio -> {
                intercambio.getResponseHeaders().set("Content-Type", "application/json");
                intercambio.sendResponseHeaders(200, contenido.length);
                try (var salida = intercambio.getResponseBody()) { salida.write(contenido); }
            });
            servidor.start();
            return servidor;
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
