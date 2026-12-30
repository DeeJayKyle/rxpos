package com.rxpos.v2test

import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine

// A FragmentActivity so Android's own fingerprint / face prompt (BiometricPrompt, in FingerprintKey) can show.
class MainActivity : FlutterFragmentActivity() {
    private var fingerprint: FingerprintKey? = null
    private var printer: PrinterLink? = null
    private var customer: SecondScreen? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        fingerprint = FingerprintKey(this, flutterEngine.dartExecutor.binaryMessenger)
        printer = PrinterLink(this, flutterEngine.dartExecutor.binaryMessenger)
        customer = SecondScreen(this, flutterEngine.dartExecutor.binaryMessenger)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        printer?.answered(requestCode, grantResults)
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        fingerprint?.close()
        printer?.close()
        customer?.close()
        super.cleanUpFlutterEngine(flutterEngine)
    }
}
