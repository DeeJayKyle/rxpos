package com.rxpos.v2test

import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine

// A FragmentActivity so Android's own fingerprint / face prompt (BiometricPrompt, in FingerprintKey) can show.
class MainActivity : FlutterFragmentActivity() {
    private var fingerprint: FingerprintKey? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        fingerprint = FingerprintKey(this, flutterEngine.dartExecutor.binaryMessenger)
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        fingerprint?.close()
        super.cleanUpFlutterEngine(flutterEngine)
    }
}
