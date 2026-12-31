package com.rxpos.v2test

import android.content.Intent
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine

// A FragmentActivity so Android's own fingerprint / face prompt (BiometricPrompt, in FingerprintKey) can show.
class MainActivity : FlutterFragmentActivity() {
    private var fingerprint: FingerprintKey? = null
    private var printer: PrinterLink? = null
    private var customer: SecondScreen? = null
    private var calls: CallLink? = null
    private var net: NetLink? = null
    private var pdf: PdfText? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        fingerprint = FingerprintKey(this, flutterEngine.dartExecutor.binaryMessenger)
        printer = PrinterLink(this, flutterEngine.dartExecutor.binaryMessenger)
        customer = SecondScreen(this, flutterEngine.dartExecutor.binaryMessenger)
        calls = CallLink(this, flutterEngine.dartExecutor.binaryMessenger)
        net = NetLink(this, flutterEngine.dartExecutor.binaryMessenger)
        pdf = PdfText(applicationContext, flutterEngine.dartExecutor.binaryMessenger)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        calls?.opened(intent)
    }

    override fun onPostResume() {
        super.onPostResume()
        calls?.resumed()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        printer?.answered(requestCode, grantResults)
        calls?.permission(requestCode, grantResults)
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        fingerprint?.close()
        printer?.close()
        customer?.close()
        calls?.close()
        net?.close()
        pdf?.close()
        super.cleanUpFlutterEngine(flutterEngine)
    }
}
