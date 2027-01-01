package com.rxpos.v2test

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.EventChannel

/** The phone's connection (lib/core/speed/slow_net.dart): Wi-Fi or mobile data, Android's estimate of its speed, and data saving. */
class NetLink(context: Context, messenger: BinaryMessenger) : EventChannel.StreamHandler {
    private val channel = EventChannel(messenger, "rxpos/net").also { it.setStreamHandler(this) }
    private val net = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val main = Handler(Looper.getMainLooper())
    private var watching: ConnectivityManager.NetworkCallback? = null

    fun close() {
        channel.setStreamHandler(null)
        onCancel(null)
    }

    private fun facts(caps: NetworkCapabilities?): Map<String, Any> = mapOf(
        "type" to when {
            caps == null -> "none"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "cable"
            else -> ""
        },
        "down" to (caps?.linkDownstreamBandwidthKbps ?: 0),
        "saveData" to (net.isActiveNetworkMetered && net.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED),
    )

    override fun onListen(arguments: Any?, events: EventChannel.EventSink) {
        onCancel(null)
        fun tell(caps: NetworkCapabilities?) {
            main.post { if (watching != null) runCatching { events.success(facts(caps)) } }
        }
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = tell(caps)
            override fun onLost(network: Network) = tell(null)
        }
        watching = callback
        runCatching { net.registerDefaultNetworkCallback(callback) }.onFailure { watching = null }
        if (net.activeNetwork == null) tell(null) // started without a network: no callback comes until there is one
    }

    override fun onCancel(arguments: Any?) {
        watching?.let { runCatching { net.unregisterNetworkCallback(it) } }
        watching = null
    }
}
