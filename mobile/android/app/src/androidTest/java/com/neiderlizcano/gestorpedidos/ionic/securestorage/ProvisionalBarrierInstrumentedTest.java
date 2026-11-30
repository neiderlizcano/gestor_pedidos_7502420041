package com.neiderlizcano.gestorpedidos.ionic.securestorage;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Barrera de sesión provisional sobre el almacenamiento cifrado real (Keystore del dispositivo).
 * La app la guarda como un elemento más, con la clave lógica "<clave de sesión>:provisional",
 * sin cambios en la lógica nativa. Estas pruebas fijan lo que la capa JavaScript necesita saber.
 */
@RunWith(AndroidJUnit4.class)
public class ProvisionalBarrierInstrumentedTest {

    private static final String TEST_PREFIX = "gestor_pedidos_barrier_test_";
    private static final String SESSION_KEY = "gestor-pedidos-auth:proyecto";
    private static final String BARRIER_KEY = SESSION_KEY + ":provisional";
    private static final String MARKER = "provisional-v1:00000000-0000-4000-8000-000000000000";
    private static final String SESSION = "{\"access_token\":\"token-de-prueba\",\"refresh_token\":\"refresh-de-prueba\"}";

    private File directory;
    private KeystoreKeyProvider keys;
    private SecureFileStore store;

    @Before
    public void setUp() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        directory = new File(context.getNoBackupFilesDir(), "secure_barrier_test");
        keys = new KeystoreKeyProvider(TEST_PREFIX);
        store = new SecureFileStore(directory, keys);
        store.clear();
    }

    @After
    public void tearDown() throws Exception {
        new SecureFileStore(directory, keys).clear();
        directory.delete();
    }

    private SecureFileStore reopened() {
        return new SecureFileStore(directory, new KeystoreKeyProvider(TEST_PREFIX));
    }

    @Test
    public void barrierKeyIsAcceptedAndReadBackExactly() throws Exception {
        store.write(BARRIER_KEY, MARKER);
        SecureFileStore.ReadResult result = reopened().read(BARRIER_KEY);
        assertEquals(MARKER, result.value);
        assertFalse(result.recovered);
    }

    @Test
    public void barrierAndSessionUseIndependentFilesAndKeys() throws Exception {
        store.write(SESSION_KEY, SESSION);
        store.write(BARRIER_KEY, MARKER);
        assertFalse(SecureFileStore.itemId(SESSION_KEY).equals(SecureFileStore.itemId(BARRIER_KEY)));
        store.delete(BARRIER_KEY);
        assertNull(store.read(BARRIER_KEY).value);
        assertEquals(SESSION, store.read(SESSION_KEY).value);
    }

    @Test
    public void removedBarrierReadsAsVerifiedAbsence() throws Exception {
        store.write(BARRIER_KEY, MARKER);
        store.delete(BARRIER_KEY);
        SecureFileStore.ReadResult result = reopened().read(BARRIER_KEY);
        assertNull(result.value);
        // Ausencia verificada: no es una recuperación
        assertFalse(result.recovered);
    }

    /**
     * Una marca cifrada alterada se descarta al leerla y solo esa lectura informa recovered=true;
     * la siguiente ya no la distingue de una ausencia. Por eso la capa JavaScript (readItem) trata
     * recovered como "dañada" y escribe otra marca en ese mismo momento (GuardedSessionStore).
     */
    @Test
    public void tamperedBarrierIsReportedOnceAsRecoveredThenLooksAbsent() throws Exception {
        store.write(SESSION_KEY, SESSION);
        store.write(BARRIER_KEY, MARKER);
        File file = store.fileFor(BARRIER_KEY);
        byte[] data = new StorageFiles().read(file);
        data[data.length - 1] ^= 0x01;
        writeRaw(file, data);

        SecureFileStore.ReadResult first = reopened().read(BARRIER_KEY);
        assertNull(first.value);
        assertTrue(first.recovered);

        SecureFileStore.ReadResult second = reopened().read(BARRIER_KEY);
        assertNull(second.value);
        assertFalse(second.recovered);
        // La sesión no se toca: decidir sobre ella le corresponde a la capa JavaScript
        assertEquals(SESSION, store.read(SESSION_KEY).value);
    }

    @Test
    public void replacementMarkerAfterTamperingIsReadable() throws Exception {
        store.write(BARRIER_KEY, MARKER);
        File file = store.fileFor(BARRIER_KEY);
        writeRaw(file, new byte[] { 1, 2, 3 });
        assertTrue(store.read(BARRIER_KEY).recovered);

        // Lo que hace GuardedSessionStore al detectar la marca dañada
        String replacement = "provisional-v1:11111111-1111-4111-8111-111111111111";
        store.write(BARRIER_KEY, replacement);
        assertEquals(replacement, reopened().read(BARRIER_KEY).value);
    }

    private static void writeRaw(File file, byte[] data) throws Exception {
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
    }
}
