package com.rxpos.v2test

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Fingerprint or face sign-in (lib/features/auth/domain/device_unlock.dart). RxPOS never sees biometric data. Each
 * person's unlock key is sealed with a Keystore key that the phone lets us use only once per passed check (strong
 * biometrics only, never the screen-lock PIN), and that stops working for good when a new fingerprint or face is added.
 */
class FingerprintKey(private val activity: FragmentActivity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val channel = MethodChannel(messenger, "rxpos/fingerprint").also { it.setMethodCallHandler(this) }
    private val store: KeyStore by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }
    private var asking = false

    fun close() = channel.setMethodCallHandler(null)

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        val id = "rxpos.fingerprint." + (call.argument<String>("id") ?: "")
        val reason = call.argument<String>("reason") ?: ""
        try {
            when (call.method) {
                "ready" -> result.success(ready())
                "delete" -> {
                    if (store.containsAlias(id)) store.deleteEntry(id)
                    result.success(null)
                }
                "seal" -> {
                    if (!ready()) return result.error("none", "No strong fingerprint or face on this phone", null)
                    val cipher = Cipher.getInstance(FORM).apply { init(Cipher.ENCRYPT_MODE, newKey(id)) }
                    ask(cipher, reason, result) { c ->
                        val sealed = c.doFinal(call.argument<String>("key")!!.toByteArray())
                        Base64.encodeToString(c.iv + sealed, Base64.NO_WRAP)
                    }
                }
                "open" -> {
                    val sealed = Base64.decode(call.argument<String>("sealed")!!, Base64.NO_WRAP)
                    val key = store.getKey(id, null) as SecretKey? ?: return result.error("gone", "The key is not on this phone", null)
                    val cipher = Cipher.getInstance(FORM).apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, IV)) }
                    ask(cipher, reason, result) { c -> String(c.doFinal(sealed, IV, sealed.size - IV)) }
                }
                else -> result.notImplemented()
            }
        } catch (e: KeyPermanentlyInvalidatedException) {
            result.error("gone", "A fingerprint or face was added", null)
        } catch (e: UnrecoverableKeyException) {
            result.error("gone", "The key can no longer be used", null)
        } catch (e: Exception) {
            result.error("failed", e.javaClass.simpleName, null)
        }
    }

    private fun ready() = BiometricManager.from(activity).canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS

    private fun newKey(id: String): SecretKey {
        val spec = KeyGenParameterSpec.Builder(id, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true) // a check for every use
            .setInvalidatedByBiometricEnrollment(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec.build()) }.generateKey()
    }

    private fun ask(cipher: Cipher, reason: String, result: MethodChannel.Result, use: (Cipher) -> String) {
        if (asking) return result.error("cancelled", "Already asking", null)
        asking = true
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
                asking = false
                try {
                    result.success(use(r.cryptoObject!!.cipher!!))
                } catch (e: Exception) {
                    result.error("gone", e.javaClass.simpleName, null)
                }
            }

            override fun onAuthenticationError(code: Int, text: CharSequence) {
                asking = false
                val locked = code == BiometricPrompt.ERROR_LOCKOUT || code == BiometricPrompt.ERROR_LOCKOUT_PERMANENT
                result.error(if (locked) "locked" else "cancelled", text.toString(), null)
            }
        })
        val info = BiometricPrompt.PromptInfo.Builder().setTitle("RxPOS").setSubtitle(reason)
            .setAllowedAuthenticators(BIOMETRIC_STRONG).setNegativeButtonText("Use my PIN or password").build()
        prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
    }

    private companion object {
        const val FORM = "AES/GCM/NoPadding"
        const val IV = 12
    }
}
