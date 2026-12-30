package com.rxpos.v2test

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothSocket
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Something a cashier can act on. [started]: part of the slip may already be on paper. */
private class PrintProblem(message: String, val started: Boolean = false) : Exception(message)

/**
 * ESC/POS bytes to a receipt printer (lib/core/printing/receipt_printer.dart), ported from plugins/rxpos-printer:
 *   bluetooth: a printer paired in Android settings, over the serial port profile. Sunmi's built-in printer is here
 *              too: its terminals show it as a paired device called InnerPrinter.
 *   ble:       a Bluetooth Low Energy printer, through the characteristic it takes data on
 *   usb:       a printer on the USB (OTG) port, through its bulk OUT endpoint
 * Network printers are reached from Dart. One job at a time, never on the main thread, and each has an end: a printer
 * that stops taking data is let go.
 */
class PrinterLink(private val activity: Activity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val channel = MethodChannel(messenger, "rxpos/printer").also { it.setMethodCallHandler(this) }
    private val main = Handler(Looper.getMainLooper())
    private val jobs = Executors.newSingleThreadExecutor()
    private val clock = Executors.newSingleThreadScheduledExecutor()
    private var permission: ((Boolean) -> Unit)? = null
    private var usbAnswer: ((Boolean) -> Unit)? = null

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val go = usbAnswer
            usbAnswer = null
            go?.invoke(intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false))
        }
    }

    init {
        ContextCompat.registerReceiver(activity, usbReceiver, IntentFilter(USB_PERMISSION), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    fun close() {
        channel.setMethodCallHandler(null)
        activity.unregisterReceiver(usbReceiver)
        jobs.shutdown()
        clock.shutdown()
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        val mode = call.argument<String>("mode") ?: ""
        when (call.method) {
            "list" -> allowed(mode, result) { run(result) { list(mode) } }
            "print" -> {
                val data = call.argument<ByteArray>("data")
                if (data == null || data.isEmpty() || data.size > 512 * 1024) return result.error("print", "Nothing to print", false)
                val id = call.argument<String>("id") ?: ""
                allowed(mode, result) {
                    if (mode != "usb") return@allowed run(result) { if (mode == "ble") sendLowEnergy(id, data) else sendPaired(id, data) }
                    val device = findUsb(id) ?: return@allowed result.error("print", NO_USB, false)
                    askUsb(device) { ok ->
                        if (ok) run(result) { sendUsb(device, data) }
                        else result.error("print", "Allow RxPOS to use the USB printer to print receipts", false)
                    }
                }
            }
            else -> result.notImplemented()
        }
    }

    private fun run(result: MethodChannel.Result, job: () -> Any?) {
        jobs.execute {
            try {
                val out = job()
                main.post { result.success(if (out == Unit) null else out) }
            } catch (e: Exception) {
                val known = e as? PrintProblem
                main.post { result.error("print", known?.message ?: "The printer did not answer", known?.started ?: false) }
            }
        }
    }

    // ---------------------------------------------------------------- permissions

    private fun allowed(mode: String, result: MethodChannel.Result, go: () -> Unit) {
        val need = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.S || mode == "usb" -> emptyList()
            mode == "ble" -> listOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN)
            else -> listOf(Manifest.permission.BLUETOOTH_CONNECT)
        }.filter { ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED }
        if (need.isEmpty()) return go()
        permission?.invoke(false)
        permission = { ok ->
            if (ok) go() else result.error("print", "Allow RxPOS to use Nearby devices (Bluetooth) to print receipts", false)
        }
        ActivityCompat.requestPermissions(activity, need.toTypedArray(), ASK)
    }

    fun answered(code: Int, grants: IntArray) {
        if (code != ASK) return
        val go = permission
        permission = null
        go?.invoke(grants.isNotEmpty() && grants.all { it == PackageManager.PERMISSION_GRANTED })
    }

    // ---------------------------------------------------------------- finding printers

    private fun row(id: String, name: String, likely: Boolean) = mapOf("id" to id, "name" to name, "likely" to likely)

    @SuppressLint("MissingPermission")
    private fun list(mode: String): List<Map<String, Any>> {
        if (mode == "usb") {
            val usb = activity.getSystemService(Context.USB_SERVICE) as? UsbManager ?: return emptyList()
            return usb.deviceList.values.filter { bulkOut(it) != null }.map {
                val id = "${it.vendorId}:${it.productId}"
                row(id, it.productName ?: "USB printer $id", true)
            }
        }
        val bt = bluetooth()
        val low = mode == "ble"
        val paired = bt.bondedDevices.orEmpty().filter { low == (it.type == BluetoothDevice.DEVICE_TYPE_LE) || it.type == BluetoothDevice.DEVICE_TYPE_DUAL }
        val found = LinkedHashMap<String, Map<String, Any>>()
        for (d in paired) found[d.address] = row(d.address, d.name ?: d.address, likely(d, d.name))
        // looking around without the location permission is possible from Android 12; before that, pair it in Settings first
        if (low && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val seen = object : ScanCallback() {
                override fun onScanResult(type: Int, r: ScanResult) {
                    val name = r.scanRecord?.deviceName ?: r.device.name ?: return
                    synchronized(found) { found[r.device.address] = row(r.device.address, name, likely(r.device, name)) }
                }
            }
            val scanner = bt.bluetoothLeScanner ?: throw PrintProblem("Turn Bluetooth on to print")
            scanner.startScan(seen)
            try {
                Thread.sleep(SCAN)
            } finally {
                scanner.stopScan(seen)
            }
        }
        return synchronized(found) { found.values.toList() }
    }

    @SuppressLint("MissingPermission")
    private fun likely(d: BluetoothDevice, name: String?) =
        d.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.IMAGING || (name != null && PRINTER.containsMatchIn(name))

    private fun bluetooth(): BluetoothAdapter {
        val bt = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter ?: throw PrintProblem("This device has no Bluetooth")
        if (!bt.isEnabled) throw PrintProblem("Turn Bluetooth on to print")
        return bt
    }

    private fun device(address: String): BluetoothDevice {
        val bt = bluetooth()
        if (!BluetoothAdapter.checkBluetoothAddress(address)) throw PrintProblem("Choose the Bluetooth printer again")
        return bt.getRemoteDevice(address)
    }

    // ---------------------------------------------------------------- a paired Bluetooth printer

    @SuppressLint("MissingPermission")
    private fun sendPaired(address: String, data: ByteArray) {
        val dev = device(address)
        var socket: BluetoothSocket? = null
        var started = false
        // closing the socket is the only way out of a write the printer no longer takes (out of paper, switched off)
        val end = clock.schedule({ runCatching { socket?.close() } }, LIMIT, TimeUnit.MILLISECONDS)
        try {
            socket = dev.createRfcommSocketToServiceRecord(SPP)
            try {
                socket.connect()
            } catch (first: IOException) {
                if (end.isDone) throw first
                runCatching { socket.close() } // some cheap printers only answer the insecure channel
                socket = dev.createInsecureRfcommSocketToServiceRecord(SPP)
                socket.connect()
            }
            started = true
            socket.outputStream.run { write(data); flush() }
            Thread.sleep(minOf(3000L, 300L + data.size / 10)) // let the printer take it all before the link closes
        } catch (e: IOException) {
            throw PrintProblem(if (started) STOPPED else "Can't reach the Bluetooth printer: is it on and paired?", started)
        } finally {
            end.cancel(false)
            runCatching { socket?.close() }
        }
    }

    // ---------------------------------------------------------------- a Bluetooth Low Energy printer

    @SuppressLint("MissingPermission")
    private fun sendLowEnergy(address: String, data: ByteArray) {
        val events = ArrayBlockingQueue<Pair<String, Int>>(32)
        var mtu = 23
        val gatt = device(address).connectGatt(activity, false, object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) {
                events.offer((if (state == BluetoothProfile.STATE_CONNECTED) "connected" else "gone") to status)
            }

            override fun onMtuChanged(g: BluetoothGatt, size: Int, status: Int) {
                if (status == BluetoothGatt.GATT_SUCCESS) mtu = size
                events.offer("mtu" to status)
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                events.offer("services" to status)
            }

            override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
                events.offer("written" to status)
            }
        }, BluetoothDevice.TRANSPORT_LE) ?: throw PrintProblem(NO_BLE)
        var started = false
        val end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(LIMIT)
        fun wait(what: String, must: Boolean = true, most: Long = 8000) {
            val until = minOf(end, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(most))
            while (true) {
                val e = events.poll(maxOf(0L, until - System.nanoTime()), TimeUnit.NANOSECONDS)
                if (e == null && !must) return
                if (e == null || e.first == "gone" || (e.first == what && must && e.second != BluetoothGatt.GATT_SUCCESS)) throw PrintProblem(if (started) STOPPED else NO_BLE, started)
                if (e.first == what) return
            }
        }
        try {
            wait("connected")
            if (gatt.requestMtu(247)) wait("mtu", must = false, most = 3000)
            if (!gatt.discoverServices()) throw PrintProblem(NO_BLE)
            wait("services")
            val c = writable(gatt) ?: throw PrintProblem("This Bluetooth device does not take receipts: choose the printer again")
            // with an answer to each part when the printer can, so it sets the pace
            val sure = c.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0
            val type = if (sure) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            val size = (mtu - 3).coerceIn(20, 244)
            for (off in data.indices step size) {
                val part = data.copyOfRange(off, minOf(off + size, data.size))
                if (!write(gatt, c, part, type)) throw PrintProblem(if (started) STOPPED else NO_BLE, started)
                started = true
                wait("written")
                if (!sure) Thread.sleep(12)
            }
            Thread.sleep(400)
        } finally {
            gatt.disconnect()
            gatt.close()
        }
    }

    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    private fun write(gatt: BluetoothGatt, c: BluetoothGattCharacteristic, part: ByteArray, type: Int): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return gatt.writeCharacteristic(c, part, type) == 0
        c.writeType = type
        c.value = part
        return gatt.writeCharacteristic(c)
    }

    /** Where the printer takes its data: the services receipt printers use first, else the first one that can be written */
    private fun writable(gatt: BluetoothGatt): BluetoothGattCharacteristic? {
        val can = BluetoothGattCharacteristic.PROPERTY_WRITE or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE
        val all = gatt.services.filter { short(it.uuid) !in NOT_PRINTING }
            .flatMap { s -> s.characteristics.filter { it.properties and can != 0 }.map { short(s.uuid) to it } }
        return (all.firstOrNull { it.first in PRINT_SERVICES } ?: all.firstOrNull())?.second
    }

    private fun short(id: UUID) = id.toString().let { if (it.endsWith("-0000-1000-8000-00805f9b34fb")) it.substring(4, 8) else it }

    // ---------------------------------------------------------------- a USB printer

    /** The interface and endpoint for printing: the printer class if there is one, else any bulk OUT endpoint */
    private fun bulkOut(d: UsbDevice): Pair<UsbInterface, UsbEndpoint>? {
        var any: Pair<UsbInterface, UsbEndpoint>? = null
        for (i in 0 until d.interfaceCount) {
            val itf = d.getInterface(i)
            for (n in 0 until itf.endpointCount) {
                val ep = itf.getEndpoint(n)
                if (ep.type != UsbConstants.USB_ENDPOINT_XFER_BULK || ep.direction != UsbConstants.USB_DIR_OUT) continue
                if (itf.interfaceClass == UsbConstants.USB_CLASS_PRINTER) return itf to ep
                if (any == null) any = itf to ep
            }
        }
        return any
    }

    /** The printer named vendor:product, or the first USB device that looks like a printer */
    private fun findUsb(id: String): UsbDevice? {
        val usb = activity.getSystemService(Context.USB_SERVICE) as? UsbManager ?: return null
        val all = usb.deviceList.values.filter { bulkOut(it) != null }
        return all.firstOrNull { "${it.vendorId}:${it.productId}" == id } ?: all.firstOrNull()
    }

    private fun askUsb(device: UsbDevice, answer: (Boolean) -> Unit) {
        val usb = activity.getSystemService(Context.USB_SERVICE) as UsbManager
        if (usb.hasPermission(device)) return answer(true)
        usbAnswer?.invoke(false)
        usbAnswer = answer
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        usb.requestPermission(device, PendingIntent.getBroadcast(activity, 0, Intent(USB_PERMISSION).setPackage(activity.packageName), flags))
    }

    private fun sendUsb(device: UsbDevice, data: ByteArray) {
        val usb = activity.getSystemService(Context.USB_SERVICE) as UsbManager
        val (itf, ep) = bulkOut(device) ?: throw PrintProblem(NO_USB)
        val link = usb.openDevice(device) ?: throw PrintProblem("Allow RxPOS to use the USB printer, then print again")
        try {
            if (!link.claimInterface(itf, true)) throw PrintProblem("The USB printer is busy")
            var off = 0
            while (off < data.size) {
                val n = minOf(maxOf(64, ep.maxPacketSize * 64), data.size - off)
                val took = link.bulkTransfer(ep, data, off, n, 5000)
                if (took <= 0) throw PrintProblem(if (off > 0) STOPPED else "The USB printer did not take the receipt", off > 0)
                off += took
            }
            link.releaseInterface(itf)
        } finally {
            link.close()
        }
    }

    private companion object {
        const val ASK = 7301
        const val LIMIT = 20_000L
        const val SCAN = 5_000L
        const val USB_PERMISSION = "com.rxpos.v2test.USB_PERMISSION"
        const val NO_USB = "No USB printer found: plug it in and switch it on"
        const val NO_BLE = "Can't reach the Bluetooth printer: is it on and near?"
        const val STOPPED = "The printer stopped before the end: check its paper"
        val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        val PRINTER = Regex("print|pos|pt-|mpt|rpp|xp-|tm-", RegexOption.IGNORE_CASE)
        val NOT_PRINTING = setOf("1800", "1801", "180a", "180f")
        val PRINT_SERVICES = setOf("18f0", "ff00", "ffe0", "fff0", "49535343-fe7d-4ae5-8fa9-9fafd205e455", "e7810a71-73ae-499d-8c15-faa9aef0c3f2")
    }
}
