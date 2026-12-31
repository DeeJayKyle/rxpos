package com.rxpos.v2test

import android.content.Context
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import kotlin.concurrent.thread

/**
 * The text a digital PDF carries, page by page (lib/core/network/files.dart). Android reads it itself from version 15
 * on; an older phone answers with nothing and the pages are read from their pictures, as a scanned paper is.
 */
class PdfText(private val context: Context, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val channel = MethodChannel(messenger, "rxpos/pdf_text").also { it.setMethodCallHandler(this) }
    private val main = Handler(Looper.getMainLooper())

    fun close() = channel.setMethodCallHandler(null)

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        val bytes = call.argument<ByteArray>("bytes")
        if (call.method != "pages" || bytes == null) return result.notImplemented()
        val most = call.argument<Int>("most") ?: 6
        if (Build.VERSION.SDK_INT < 35) return result.success(emptyList<String>())
        thread {
            val pages = runCatching { read(bytes, most) }.getOrDefault(emptyList())
            main.post { result.success(pages) }
        }
    }

    private fun read(bytes: ByteArray, most: Int): List<String> {
        if (Build.VERSION.SDK_INT < 35) return emptyList()
        // the renderer needs a file; it is private to the app and gone as soon as the text is out
        val file = File.createTempFile("invoice", ".pdf", context.cacheDir)
        try {
            file.writeBytes(bytes)
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                PdfRenderer(fd).use { pdf ->
                    (0 until minOf(pdf.pageCount, most)).map { n -> pdf.openPage(n).use { page -> page.textContents.joinToString("\n") { it.text } } }
                }
            }
        } finally {
            file.delete()
        }
    }
}
