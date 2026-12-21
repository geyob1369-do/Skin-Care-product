package com.localskincare.data.local

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.localskincare.models.CustomerProfile
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Serializable
data class StoredSession(
    val token: String,
    val customer: CustomerProfile,
)

/**
 * Encrypted on-device session storage.
 * The bearer token and the cached customer profile are stored as one AES-GCM
 * blob in app-private SharedPreferences. The encryption key lives in the
 * Android Keystore and never leaves the device.
 */
class SessionStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    private var cached: StoredSession? = load()

    val token: String?
        get() = cached?.token

    val session: StoredSession?
        get() = cached

    fun save(session: StoredSession) {
        cached = session
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val plaintext = json.encodeToString(StoredSession.serializer(), session)
            val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
            val payload = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) +
                ":" +
                Base64.encodeToString(ciphertext, Base64.NO_WRAP)
            prefs.edit().putString(KEY_SESSION, payload).apply()
        } catch (_: Exception) {
            // Never fall back to plaintext storage.
            clear()
        }
    }

    fun clear() {
        cached = null
        prefs.edit().remove(KEY_SESSION).apply()
    }

    private fun load(): StoredSession? {
        val payload = prefs.getString(KEY_SESSION, null) ?: return null
        return try {
            val parts = payload.split(":")
            if (parts.size != 2) {
                prefs.edit().remove(KEY_SESSION).apply()
                return null
            }
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            val plaintext = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
            json.decodeFromString(StoredSession.serializer(), plaintext)
        } catch (_: Exception) {
            // Key invalidated or data corrupted: drop the unreadable session.
            prefs.edit().remove(KEY_SESSION).apply()
            null
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val PREFS_NAME = "luma_secure_session"
        const val KEY_SESSION = "session"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "luma_session_key_v1"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
