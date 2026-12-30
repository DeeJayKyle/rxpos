package com.rxpos.v2test

import android.app.Activity
import android.app.Presentation
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * The customer's second screen (lib/core/display/second_screen.dart): a till with two screens, or one on HDMI or USB-C.
 * It shows the sale as it is built, in large text, and takes no touches. Plain Android views, so it costs a small till
 * next to nothing.
 */
class SecondScreen(private val activity: Activity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler, DisplayManager.DisplayListener {
    private val channel = MethodChannel(messenger, "rxpos/second_screen").also { it.setMethodCallHandler(this) }
    private val displays = activity.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    private var showing: CustomerScreen? = null

    init {
        displays.registerDisplayListener(this, Handler(Looper.getMainLooper()))
    }

    fun close() {
        displays.unregisterDisplayListener(this)
        channel.setMethodCallHandler(null)
        hide()
    }

    private fun second(): Display? = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).firstOrNull()

    private fun hide() {
        runCatching { showing?.dismiss() }
        showing = null
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "there" -> result.success(second() != null)
            "show" -> result.success(show(call.arguments as? Map<*, *> ?: emptyMap<String, Any>()))
            "hide" -> {
                hide()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun show(sale: Map<*, *>): Boolean {
        val display = second() ?: return false
        if (showing?.display?.displayId != display.displayId || showing?.isShowing != true) {
            hide()
            val screen = CustomerScreen(activity, display)
            try {
                screen.show()
            } catch (gone: WindowManager.InvalidDisplayException) {
                return false // unplugged this very moment
            }
            showing = screen
        }
        showing?.draw(sale)
        return true
    }

    private fun changed() {
        if (second() == null) hide()
        channel.invokeMethod("changed", second() != null)
    }

    override fun onDisplayAdded(id: Int) = changed()
    override fun onDisplayRemoved(id: Int) = changed()
    override fun onDisplayChanged(id: Int) {}
}

private class CustomerScreen(context: Context, display: Display) : Presentation(context, display) {
    private lateinit var page: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        page = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
            setPadding(dp(32), dp(20), dp(32), dp(24))
        }
        setContentView(page)
    }

    private fun dp(n: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), resources.displayMetrics).toInt()

    private fun text(words: String, size: Float, bold: Boolean = false, colour: Int = INK) = TextView(context).apply {
        text = words
        textSize = size
        setTextColor(colour)
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun row(left: String, right: String, size: Float, bold: Boolean = false, colour: Int = INK) = LinearLayout(context).apply {
        setPadding(0, dp(5), 0, dp(5))
        addView(text(left, size, bold, colour), LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        addView(text(right, size, bold, colour).apply { gravity = Gravity.END })
    }

    fun draw(sale: Map<*, *>) {
        fun of(key: String) = sale[key]?.toString().orEmpty()
        val lines = (sale["lines"] as? List<*>).orEmpty().mapNotNull { it as? Map<*, *> }
        val done = sale["done"] == true
        page.removeAllViews()
        page.addView(text(of("test"), 14f, true, Color.rgb(0x7A, 0x1F, 0)).apply { gravity = Gravity.CENTER })
        page.addView(text(of("pharmacy").ifEmpty { "Welcome" }, 30f, true))
        val list = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(context).apply { addView(list) }
        if (done || lines.isEmpty()) {
            val words = if (done) text("Thank you!", 48f, true, GREEN) else text("Welcome. Your items will show here.", 24f)
            page.addView(words.apply { gravity = Gravity.CENTER }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        } else {
            for (l in lines) list.addView(row("${l["qty"]} \u00d7 ${l["name"]}", "${l["amount"]}", 22f))
            page.addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            scroll.post { scroll.fullScroll(View.FOCUS_DOWN) } // the medicine just added is in view
        }
        if (!done && lines.isEmpty()) return
        page.addView(View(context).apply { setBackgroundColor(GREEN) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(2)).apply { topMargin = dp(8) })
        if (of("discount").isNotEmpty()) page.addView(row("Discount", "\u2212 ${of("discount")}", 22f))
        page.addView(row("Total", of("total"), 40f, true, GREEN))
        if (of("paid").isNotEmpty()) page.addView(row("Paid", of("paid"), 24f))
        if (of("change").isNotEmpty()) page.addView(row("Change", of("change"), 30f, true))
    }

    private companion object {
        val INK = Color.rgb(0x14, 0x22, 0x1C)
        val GREEN = Color.rgb(0x0B, 0x5D, 0x45)
    }
}
