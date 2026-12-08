package com.lacakhp.app

import android.annotation.SuppressLint
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log

data class RadarDetection(
    val rawRssi: Int,
    val smoothedRssi: Int,
    val signalPercent: Int,
    val estimatedMeters: Double,
    val zone: BleRadarProtocol.ProximityZone,
    val timestampMs: Long
)

/**
 * Foreground-only BLE proximity scanner for family/searcher devices.
 *
 * Filters hardware frames by LacakHP Service UUID and cryptographically verifies
 * the 16-byte rotating HMAC-SHA256 ephemeral token (supporting both v2 and v1 keys)
 * before updating the UI proximity meter.
 */
class BleRadarScanner(private val context: Context) {

    companion object {
        private const val TAG = "BleRadarScanner"
    }

    interface Listener {
        fun onTargetDetected(detection: RadarDetection)
        fun onScanError(message: String)
    }

    private val appCtx = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val smoother = BleRadarProtocol.RssiSmoother()

    private var scanner: BluetoothLeScanner? = null
    private var activeCallback: ScanCallback? = null
    private var targetDeviceId: String = ""
    private var candidateKeys: List<ByteArray> = emptyList()
    private var currentZone: BleRadarProtocol.ProximityZone? = null

    @Volatile
    var isScanning: Boolean = false
        private set

    @SuppressLint("MissingPermission")
    fun startScan(
        deviceId: String,
        seedphrase: String,
        listener: Listener
    ): Pair<Boolean, String> {
        val cleanId = deviceId.trim().lowercase()
        val cleanSeed = CryptoHelper.normalizeSeedphrase(seedphrase)
        if (cleanId.isEmpty() || cleanSeed.isEmpty()) {
            return false to "ID Perangkat dan Kunci Rahasia target wajib diisi"
        }
        if (!BleBeaconManager.hasBleHardware(appCtx)) {
            return false to "Perangkat ini tidak memiliki modul BLE"
        }
        if (!BleBeaconManager.hasScanPermissions(appCtx)) {
            return false to "Izin Bluetooth & Lokasi diperlukan untuk Radar BLE"
        }
        val adapter = BleBeaconManager.getBluetoothAdapter(appCtx)
        if (adapter == null || !BleBeaconManager.isBluetoothEnabled(appCtx)) {
            return false to "Aktifkan Bluetooth di HP ini terlebih dahulu"
        }
        val bleScanner = try {
            adapter.bluetoothLeScanner
        } catch (e: Exception) {
            Log.w(TAG, "Failed accessing BluetoothLeScanner: ${e.message}")
            null
        } ?: return false to "Scanner BLE tidak tersedia di perangkat ini"

        stopScan()

        val v2Key = CryptoHelper.deriveKeys(cleanId, cleanSeed, CryptoHelper.VERSION_V2).aesKeyBytes
        val v1Key = CryptoHelper.deriveKeys(cleanId, cleanSeed, CryptoHelper.VERSION_V1).aesKeyBytes
        targetDeviceId = cleanId
        candidateKeys = listOf(v2Key, v1Key)
        currentZone = null
        smoother.reset()

        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()

        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                handleScanResult(result, listener)
            }

            override fun onBatchScanResults(results: MutableList<ScanResult>) {
                for (result in results) {
                    handleScanResult(result, listener)
                }
            }

            override fun onScanFailed(errorCode: Int) {
                isScanning = false
                mainHandler.post {
                    listener.onScanError("Pemindaian BLE gagal (kode $errorCode)")
                }
            }
        }

        return try {
            // Foreground-only scan without hardware ScanFilter avoids MediaTek/Xiaomi/Samsung
            // chipset filter quirks on 16-bit Service Data UUIDs.
            bleScanner.startScan(null, settings, callback)
            scanner = bleScanner
            activeCallback = callback
            isScanning = true
            true to "Radar aktif — bergeraklah perlahan menyusuri area"
        } catch (e: Exception) {
            isScanning = false
            Log.e(TAG, "Exception starting BLE scan: ${e.message}", e)
            false to "Gagal memulai Radar BLE: ${e.message}"
        }
    }

    @SuppressLint("MissingPermission")
    fun stopScan() {
        val bleScanner = scanner
        val cb = activeCallback
        scanner = null
        activeCallback = null
        isScanning = false
        currentZone = null
        smoother.reset()
        if (bleScanner != null && cb != null) {
            try {
                bleScanner.stopScan(cb)
            } catch (e: Exception) {
                Log.w(TAG, "Ignoring stopScan error: ${e.message}")
            }
        }
    }

    private fun handleScanResult(result: ScanResult, listener: Listener) {
        val record = result.scanRecord ?: return
        val token = record.getServiceData(BleRadarProtocol.SERVICE_PARCEL_UUID) ?: return
        val nowMs = System.currentTimeMillis()
        val matched = candidateKeys.any { key ->
            BleRadarProtocol.matchesToken(token, key, targetDeviceId, nowMs)
        }
        if (!matched) {
            Log.d(TAG, "Seen LacakHP BLE frame (rssi=${result.rssi}) for another device/key")
            return
        }

        val rawRssi = result.rssi
        val smoothedRssi = smoother.update(rawRssi)
        val nextZone = BleRadarProtocol.classifyRssiWithHysteresis(smoothedRssi, currentZone)
        currentZone = nextZone
        val detection = RadarDetection(
            rawRssi = rawRssi,
            smoothedRssi = smoothedRssi,
            signalPercent = BleRadarProtocol.signalPercent(smoothedRssi),
            estimatedMeters = BleRadarProtocol.estimateDistanceMeters(smoothedRssi.toDouble()),
            zone = nextZone,
            timestampMs = nowMs
        )
        mainHandler.post {
            if (isScanning) {
                listener.onTargetDetected(detection)
            }
        }
    }
}
