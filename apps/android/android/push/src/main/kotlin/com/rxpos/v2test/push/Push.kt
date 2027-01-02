package com.rxpos.v2test.push

import android.content.Context
import android.content.Intent
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** This phone's address at Firebase, for the cloud to wake it. */
object PushToken {
    @JvmStatic
    fun get(answer: (String?) -> Unit) {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { answer(if (it.isSuccessful) it.result else null) }
    }
}

/** What the cloud sends goes to the app's own receiver (PushReceiver), inside this app only. */
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val intent = Intent("com.rxpos.v2test.PUSH").setClassName(packageName, "com.rxpos.v2test.PushReceiver").addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        for (k in listOf("kind", "callId", "fromName", "conv", "missed")) message.data[k]?.let { intent.putExtra(k, it.take(120)) }
        sendBroadcast(intent)
    }
}
