package com.rxpos.v2test

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Voice calls and Android (lib/features/calls/data/phone_calls.dart). A colleague's call rings like a phone call, with
 * Answer and Decline, also on a locked phone; a call in progress keeps the microphone with the screen off or another app
 * open. The notifications say who is calling and nothing else.
 */
class CallLink(private val activity: Activity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val channel = MethodChannel(messenger, "rxpos/calls").also { it.setMethodCallHandler(this) }
    private val notices = activity.getSystemService(NotificationManager::class.java)
    private val power = activity.getSystemService(PowerManager::class.java)
    private val audio = activity.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var nearEar: PowerManager.WakeLock? = null
    private var answered: String? = null
    private var phoneCall = false
    private var headset: MethodChannel.Result? = null

    // no permission needed: Android says when a normal phone call has the sound
    private val watch = object : Runnable {
        override fun run() {
            val now = audio.mode == AudioManager.MODE_IN_CALL
            if (now != phoneCall) {
                phoneCall = now
                channel.invokeMethod("phoneCall", now)
            }
            main.postDelayed(this, 1000)
        }
    }

    init {
        current = this
        // a call that was ringing when Android closed the app is over; one that a push announced rings on until the app has it
        if (activity.intent?.hasExtra(RINGS) != true) notices.cancel(RINGING)
        opened(activity.intent)
    }

    fun close() {
        channel.setMethodCallHandler(null)
        if (current === this) current = null
        quiet()
        over()
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        val id = call.argument<String>("id").orEmpty()
        val name = call.argument<String>("name").orEmpty()
        when (call.method) {
            "ring" -> {
                overLock(true)
                notices.notify(RINGING, ringing(activity, id, name))
                result.success(Build.VERSION.SDK_INT < 24 || notices.areNotificationsEnabled())
            }
            "quiet" -> {
                quiet()
                if (call.argument<Boolean>("over") != false) overLock(false)
                result.success(null)
            }
            "talking" -> result.success(talking(name))
            "ear" -> {
                ear(call.argument<Boolean>("on") == true)
                result.success(null)
            }
            "over" -> {
                over()
                result.success(null)
            }
            "canFullScreen" -> result.success(Build.VERSION.SDK_INT < 34 || notices.canUseFullScreenIntent())
            "askFullScreen" -> {
                if (Build.VERSION.SDK_INT >= 34) {
                    runCatching { activity.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + activity.packageName))) }
                }
                result.success(null)
            }
            "askHeadset" -> askHeadset(result)
            // who is signed in here, so a push after signing out stays silent; the answer is this phone's address or null
            "pushOn" -> {
                prefs(activity).edit().putBoolean(PUSH, true).apply()
                pushToken(result)
            }
            "pushOff" -> {
                prefs(activity).edit().putBoolean(PUSH, false).apply()
                quiet()
                notices.cancel(MESSAGE)
                pushToken(result)
            }
            "locked" -> result.success(activity.getSystemService(KeyguardManager::class.java).isKeyguardLocked)
            else -> result.notImplemented()
        }
    }

    /** Answer or Decline was pressed on the notification */
    fun opened(intent: Intent?) {
        val id = intent?.getStringExtra(ANSWER) ?: return
        intent.removeExtra(ANSWER)
        answered = id
        quiet()
    }

    /** The microphone may only start once the app is on screen, so an answered call goes on from here */
    fun resumed() {
        val id = answered ?: return
        answered = null
        channel.invokeMethod("answer", id)
    }

    fun declined(id: String) {
        quiet()
        overLock(false)
        channel.invokeMethod("decline", id)
    }

    /** A push arrived while the app is running: it asks the cloud itself, and rings or stops */
    fun pushed(kind: String) = channel.invokeMethod("pushed", kind)

    private fun pushToken(result: MethodChannel.Result) {
        try {
            // a build without Firebase has no such class
            val get = Class.forName("com.rxpos.v2test.push.PushToken").methods.first { it.name == "get" }
            get.invoke(null, { token: String? -> main.post { result.success(token) } })
        } catch (none: ReflectiveOperationException) {
            result.success(null)
        }
    }

    fun hungUp() = channel.invokeMethod("hangUp", null)

    private fun quiet() = notices.cancel(RINGING)

    private fun overLock(on: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) {
            activity.setShowWhenLocked(on)
            activity.setTurnScreenOn(on)
        } else {
            @Suppress("DEPRECATION")
            val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (on) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
        }
    }

    private fun askHeadset(result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < 31 || activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) return result.success(true)
        headset?.success(false)
        headset = result
        activity.requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), HEADSET)
    }

    fun permission(code: Int, grants: IntArray) {
        if (code != HEADSET) return
        headset?.success(grants.firstOrNull() == PackageManager.PERMISSION_GRANTED)
        headset = null
    }

    private fun talking(name: String): Boolean {
        main.removeCallbacks(watch)
        main.post(watch)
        if (Build.VERSION.SDK_INT >= 23 && activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
        return try {
            val intent = Intent(activity, CallService::class.java).putExtra(NAME, name)
            if (Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent) else activity.startService(intent)
            true
        } catch (refused: IllegalStateException) {
            false // the app is no longer on screen: the call goes on while it is open
        }
    }

    /** Held to the ear, the screen goes dark so a cheek presses nothing */
    private fun ear(on: Boolean) {
        if (on && nearEar == null && power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
            nearEar = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "rxpos:call").apply { acquire(4 * 3600 * 1000L) }
        } else if (!on) {
            nearEar?.let { if (it.isHeld) it.release() }
            nearEar = null
        }
    }

    private fun over() {
        main.removeCallbacks(watch)
        phoneCall = false
        ear(false)
        overLock(false)
        activity.stopService(Intent(activity, CallService::class.java))
    }

    companion object {
        const val ANSWER = "rxpos.answer"
        const val CALL = "rxpos.call"
        const val NAME = "rxpos.name"
        private const val RINGS = "rxpos.rings"
        const val PUSH = "push"
        const val MESSAGE = 71003
        const val MISSED = 71004

        fun prefs(context: Context): android.content.SharedPreferences = context.getSharedPreferences("rxpos-calls", Context.MODE_PRIVATE)

        private const val HEADSET = 7103
        const val RINGING = 71001
        const val TALKING = 71002
        private const val RING_CHANNEL = "calls-ringing"
        private const val TALK_CHANNEL = "calls-going-on"

        /** The running app's link, for the buttons on a notification; null while the app is closed */
        var current: CallLink? = null
            private set

        private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        private fun channels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val notices = context.getSystemService(NotificationManager::class.java)
            val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            notices.createNotificationChannel(NotificationChannel(RING_CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "A colleague is calling you"
                setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), sound)
                enableVibration(true)
                vibrationPattern = VIBRATION
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            })
            notices.createNotificationChannel(NotificationChannel(TALK_CHANNEL, "Call in progress", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Shown while you are on a call, with Hang up"
            })
        }

        private val VIBRATION = longArrayOf(0, 1000, 1000)

        private fun builder(context: Context, id: String): Notification.Builder {
            channels(context)
            @Suppress("DEPRECATION")
            return if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, id) else Notification.Builder(context).setPriority(Notification.PRIORITY_MAX)
        }

        /** Who is calling, with Answer and Decline, on the whole screen of a locked phone where Android allows it */
        fun ringing(context: Context, id: String, name: String): Notification {
            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            val show = PendingIntent.getActivity(context, 5, Intent(open).putExtra(RINGS, id), FLAGS)
            val answer = PendingIntent.getActivity(context, 2, Intent(open).putExtra(ANSWER, id), FLAGS)
            val decline = PendingIntent.getBroadcast(context, 3, Intent(context, CallButtons::class.java).setAction("decline").putExtra(CALL, id), FLAGS)
            val b = builder(context, RING_CHANNEL)
                .setSmallIcon(R.drawable.ic_call)
                .setContentTitle(name)
                .setContentText("Incoming call")
                .setCategory(Notification.CATEGORY_CALL)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setShowWhen(false)
                .setTimeoutAfterSafe(60_000)
                .setContentIntent(show)
                .setFullScreenIntent(show, true)
            if (Build.VERSION.SDK_INT >= 31) {
                b.setStyle(Notification.CallStyle.forIncomingCall(Person.Builder().setName(name).setImportant(true).build(), decline, answer))
            } else {
                b.addAction(action(context, "Decline", decline)).addAction(action(context, "Answer", answer))
            }
            if (Build.VERSION.SDK_INT < 26) {
                @Suppress("DEPRECATION")
                b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioManager.STREAM_RING).setVibrate(VIBRATION)
            }
            return b.build().apply { flags = flags or Notification.FLAG_INSISTENT } // rings until answered, not once
        }

        fun talkingNotice(context: Context, name: String): Notification {
            val show = PendingIntent.getActivity(context, 1, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS)
            val hangUp = PendingIntent.getBroadcast(context, 4, Intent(context, CallButtons::class.java).setAction("hangUp"), FLAGS)
            val b = builder(context, TALK_CHANNEL)
                .setSmallIcon(R.drawable.ic_call)
                .setContentTitle(name)
                .setContentText("On a call")
                .setCategory(Notification.CATEGORY_CALL)
                .setOngoing(true)
                .setUsesChronometer(true)
                .setContentIntent(show)
            if (Build.VERSION.SDK_INT >= 31) {
                b.setStyle(Notification.CallStyle.forOngoingCall(Person.Builder().setName(name).setImportant(true).build(), hangUp))
            } else {
                b.addAction(action(context, "Hang up", hangUp))
            }
            return b.build()
        }

        /** Who wrote; never what, a client or a medicine. A tap opens Chat, as the app's own notices do */
        fun message(context: Context, name: String, conv: String) = notice(context, "$name · " + if (conv == "team") "General" else "Private", "New message")

        /** The cloud says nobody took the call (only then: a call answered on another device ends the same way) */
        fun missed(context: Context, name: String) = notice(context, "Missed call", "$name called you on RxPOS")

        private fun notice(context: Context, title: String, text: String): Notification {
            if (Build.VERSION.SDK_INT >= 26) {
                context.getSystemService(NotificationManager::class.java).createNotificationChannel(
                    NotificationChannel("rxpos", "RxPOS", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "New messages, calls and stock alerts" })
            }
            val open = Intent(context, MainActivity::class.java).setAction("SELECT_NOTIFICATION").putExtra("notificationId", MESSAGE).putExtra("payload", "/chat")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            @Suppress("DEPRECATION")
            val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "rxpos") else Notification.Builder(context)
            return b.setSmallIcon(R.drawable.ic_call)
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, 6, open, FLAGS))
                .build()
        }

        private fun Notification.Builder.setTimeoutAfterSafe(ms: Long) = apply { if (Build.VERSION.SDK_INT >= 26) setTimeoutAfter(ms) }

        private fun action(context: Context, words: String, intent: PendingIntent) =
            Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(context, R.drawable.ic_call), words, intent).build()
    }
}

/** Decline and Hang up, pressed on a notification without opening the app */
class CallButtons : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val link = CallLink.current
        when (intent.action) {
            "decline" -> link?.declined(intent.getStringExtra(CallLink.CALL).orEmpty()) ?: context.getSystemService(NotificationManager::class.java).cancel(CallLink.RINGING)
            "hangUp" -> link?.hungUp() ?: context.stopService(Intent(context, CallService::class.java))
        }
    }
}

/** A push from the cloud (the module push). With RxPOS running it only wakes the app; with it closed, Android rings here */
class PushReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!CallLink.prefs(context).getBoolean(CallLink.PUSH, false)) return // signed out of this phone
        val kind = intent.getStringExtra("kind") ?: return
        CallLink.current?.let { return it.pushed(kind) }
        val notices = context.getSystemService(NotificationManager::class.java)
        val name = intent.getStringExtra("fromName").orEmpty().ifEmpty { "A colleague" }
        when (kind) {
            "call" -> notices.notify(CallLink.RINGING, CallLink.ringing(context, intent.getStringExtra("callId").orEmpty(), name))
            "call-end" -> {
                notices.cancel(CallLink.RINGING)
                if (intent.getStringExtra("missed") == "1") notices.notify(CallLink.MISSED, CallLink.missed(context, name))
            }
            "chat" -> notices.notify(CallLink.MESSAGE, CallLink.message(context, name, intent.getStringExtra("conv").orEmpty()))
        }
    }
}

/** Keeps a call's microphone and sound alive with the screen off or another app open; it does nothing else */
class CallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notice = CallLink.talkingNotice(this, intent?.getStringExtra(CallLink.NAME).orEmpty().ifEmpty { "Call" })
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(CallLink.TALKING, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(CallLink.TALKING, notice)
        } catch (refused: RuntimeException) {
            stopSelf() // no microphone permission, or no longer on screen
        }
        return START_NOT_STICKY // Android closed the app: the call is over
    }

    /** The app was swiped away: the call ends with it */
    override fun onTaskRemoved(rootIntent: Intent?) {
        CallLink.current?.hungUp()
        stopSelf()
    }
}
