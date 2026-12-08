package com.lacakhp.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.BluetoothLeAdvertiser
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat

data class BeaconStartResult(
    val started: Boolean,
    val message: String,
    val untilMs: Long = 0L
)

/**
 * Zero-idle-power BLE silent beacon manager for the lost device.
 *
 * Remains completely off during normal usage (0% battery drain) and only
 * broadcasts non-connectable rotating HMAC-SHA256 ephemeral tokens when
 * triggered by remote emergency command or local sabotage detection.
 */
object BleBeaconManager {

    private const val TAG = "BleBeaconManager"
    private const val BLE_REFRESH_REQ_CODE = 2004
    private val mainHandler = Handler(Looper.getMainLooper())
    private val lock = Any()

    @Volatile
    var isAdvertising: Boolean = false
        private set

    @Volatile
    var lastErrorMessage: String? = null
        private set

    private var statusListener: ((Boolean, String?) -> Unit)? = null
    private var activeAdvertiser: BluetoothLeAdvertiser? = null
    private var activeCallback: AdvertiseCallback? = null
    private var activeWindowIndex: Long = -1L
    private var rotationRunnable: Runnable? = null
    private var autoStopRunnable: Runnable? = null

    fun hasBleHardware(context: Context): Boolean {
        return context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
    }

    fun hasAdvertisePermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_ADVERTISE
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun hasConnectPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    internal fun canAttemptSilentBluetoothEnable(
        sdkInt: Int = Build.VERSION.SDK_INT,
        isDeviceOwner: Boolean
    ): Boolean {
        return sdkInt < Build.VERSION_CODES.TIRAMISU || isDeviceOwner
    }

    fun hasScanPermissions(context: Context): Boolean {
        val fineLocation = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val scan = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_SCAN
            ) == PackageManager.PERMISSION_GRANTED
            val connect = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
            scan && connect && fineLocation
        } else {
            fineLocation
        }
    }

    fun requiredRuntimePermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_ADVERTISE,
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            )
        } else {
            emptyArray()
        }
    }

    fun getBluetoothAdapter(context: Context): BluetoothAdapter? {
        val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return bm?.adapter
    }

    fun isBluetoothEnabled(context: Context): Boolean {
        return try {
            getBluetoothAdapter(context)?.isEnabled == true
        } catch (_: SecurityException) {
            false
        }
    }

    fun setStatusListener(listener: ((Boolean, String?) -> Unit)?) {
        statusListener = listener
    }

    @SuppressLint("MissingPermission")
    fun startBeacon(
        context: Context,
        durationMs: Long = BleRadarProtocol.DEFAULT_BEACON_DURATION_MS,
        allowAutoEnableBluetooth: Boolean = true
    ): BeaconStartResult {
        val appCtx = context.applicationContext
        if (!hasBleHardware(appCtx)) {
            return BeaconStartResult(false, "Perangkat tidak memiliki modul BLE")
        }
        val isOwner = DeviceOwnerHelper.isDeviceOwner(appCtx)
        if (isOwner && (!hasAdvertisePermission(appCtx) || !hasConnectPermission(appCtx))) {
            DeviceOwnerHelper.applySmartOwnerPolicies(appCtx)
        }
        if (!hasAdvertisePermission(appCtx)) {
            return BeaconStartResult(false, "Izin BLUETOOTH_ADVERTISE belum diberikan")
        }

        val adapter = getBluetoothAdapter(appCtx)
            ?: return BeaconStartResult(false, "Bluetooth tidak tersedia di perangkat")

        val untilMs = TrackerPrefs.activateBleBeacon(appCtx, durationMs)

        if (!isBluetoothEnabled(appCtx)) {
            if (allowAutoEnableBluetooth &&
                canAttemptSilentBluetoothEnable(isDeviceOwner = isOwner) &&
                hasConnectPermission(appCtx)
            ) {
                val enableAccepted = try {
                    @Suppress("DEPRECATION")
                    adapter.enable()
                } catch (e: Exception) {
                    Log.w(TAG, "Auto-enable Bluetooth failed: ${e.message}")
                    false
                }
                if (enableAccepted) {
                    Log.i(TAG, "Auto-enabling Bluetooth for BLE beacon (deviceOwner=$isOwner)")
                    mainHandler.postDelayed({ ensureActiveIfScheduled(appCtx) }, 1_500L)
                    mainHandler.postDelayed({ ensureActiveIfScheduled(appCtx) }, 3_200L)
                    return BeaconStartResult(
                        started = true,
                        message = "Menyalakan Bluetooth otomatis & Suar Senyap BLE (${(durationMs / 60_000L).coerceAtLeast(1)} menit)",
                        untilMs = untilMs
                    )
                }
            }
            return BeaconStartResult(
                started = false,
                message = "Bluetooth sedang nonaktif (jadwal suar siaga disimpan)",
                untilMs = untilMs
            )
        }

        val advertiser = try {
            adapter.bluetoothLeAdvertiser
        } catch (e: Exception) {
            Log.w(TAG, "Failed accessing BluetoothLeAdvertiser: ${e.message}")
            null
        } ?: return BeaconStartResult(false, "Chipset HP ini tidak mendukung mode pemancar BLE")

        synchronized(lock) {
            stopInternalLocked(clearPref = false, appCtx = appCtx)
            scheduleAutoStopLocked(appCtx, untilMs)
            startCurrentWindowAdvertisingLocked(appCtx, advertiser, untilMs)
        }

        return BeaconStartResult(
            started = true,
            message = "Suar Senyap BLE aktif selama ${(durationMs / 60_000L).coerceAtLeast(1)} menit",
            untilMs = untilMs
        )
    }

    fun ensureActiveIfScheduled(context: Context) {
        val appCtx = context.applicationContext
        val untilMs = TrackerPrefs.getBleBeaconUntilMs(appCtx)
        val now = System.currentTimeMillis()
        if (untilMs <= now) {
            if (untilMs > 0L || isAdvertising) {
                stopBeacon(appCtx, clearPref = true)
            }
            return
        }
        val currentWindow = BleRadarProtocol.timeWindowIndex(now)
        if (!isAdvertising || activeWindowIndex != currentWindow) {
            startBeacon(appCtx, untilMs - now, allowAutoEnableBluetooth = false)
        }
    }

    fun stopBeacon(context: Context, clearPref: Boolean = true) {
        val appCtx = context.applicationContext
        synchronized(lock) {
            stopInternalLocked(clearPref = clearPref, appCtx = appCtx)
        }
    }

    @SuppressLint("MissingPermission")
    private fun startCurrentWindowAdvertisingLocked(
        appCtx: Context,
        advertiser: BluetoothLeAdvertiser,
        untilMs: Long
    ) {
        val now = System.currentTimeMillis()
        if (now >= untilMs) {
            stopInternalLocked(clearPref = true, appCtx = appCtx)
            return
        }

        val deviceId = TrackerPrefs.getDeviceId(appCtx)
        val seedphrase = TrackerPrefs.getSeedphrase(appCtx)
        val version = TrackerPrefs.getCryptoVersion(appCtx)
        val keys = CryptoHelper.deriveKeys(deviceId, seedphrase, version)
        val currentWindow = BleRadarProtocol.timeWindowIndex(now)
        val token = BleRadarProtocol.computeToken(keys.aesKeyBytes, deviceId, currentWindow)

        val settings = AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_POWER)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(false)
            .setTimeout(0)
            .build()

        val data = AdvertiseData.Builder()
            .setIncludeDeviceName(false)
            .setIncludeTxPowerLevel(false)
            .addServiceData(BleRadarProtocol.SERVICE_PARCEL_UUID, token)
            .build()

        lastErrorMessage = null
        val callback = object : AdvertiseCallback() {
            override fun onStartSuccess(settingsInEffect: AdvertiseSettings?) {
                isAdvertising = true
                lastErrorMessage = null
                Log.i(TAG, "BLE silent beacon started (window=${BleRadarProtocol.timeWindowIndex(now)})")
                mainHandler.post { statusListener?.invoke(true, null) }
            }

            override fun onStartFailure(errorCode: Int) {
                isAdvertising = false
                val reason = when (errorCode) {
                    ADVERTISE_FAILED_DATA_TOO_LARGE -> "Payload BLE terlalu besar (code 1)"
                    ADVERTISE_FAILED_TOO_MANY_ADVERTISERS -> "Slot pemancar BLE penuh (code 2)"
                    ADVERTISE_FAILED_ALREADY_STARTED -> "Suar BLE sudah berjalan (code 3)"
                    ADVERTISE_FAILED_INTERNAL_ERROR -> "Error internal Bluetooth (code 4)"
                    ADVERTISE_FAILED_FEATURE_UNSUPPORTED -> "Chipset tidak mendukung mode suar BLE (code 5)"
                    else -> "Gagal menyalakan suar BLE (code $errorCode)"
                }
                lastErrorMessage = reason
                TrackerPrefs.clearBleBeacon(appCtx)
                Log.w(TAG, "BLE silent beacon failed to start: $reason")
                mainHandler.post { statusListener?.invoke(false, reason) }
            }
        }

        try {
            advertiser.startAdvertising(settings, data, callback)
            activeAdvertiser = advertiser
            activeCallback = callback
            activeWindowIndex = currentWindow
            isAdvertising = true
            scheduleNextRotationLocked(appCtx, untilMs)
            scheduleDozeRefreshAlarm(appCtx, now, untilMs)
        } catch (e: Exception) {
            isAdvertising = false
            Log.e(TAG, "Exception starting BLE advertising: ${e.message}", e)
        }
    }

    private fun scheduleNextRotationLocked(appCtx: Context, untilMs: Long) {
        rotationRunnable?.let { mainHandler.removeCallbacks(it) }
        val now = System.currentTimeMillis()
        val delayMs = BleRadarProtocol.msUntilNextWindow(now) + 500L
        if (now + delayMs >= untilMs) return

        val runnable = Runnable {
            synchronized(lock) {
                val adapter = getBluetoothAdapter(appCtx)
                val advertiser = try {
                    adapter?.bluetoothLeAdvertiser
                } catch (_: Exception) {
                    null
                }
                if (advertiser != null && isBluetoothEnabled(appCtx) && System.currentTimeMillis() < untilMs) {
                    stopAdvertisingOnlyLocked()
                    startCurrentWindowAdvertisingLocked(appCtx, advertiser, untilMs)
                }
            }
        }
        rotationRunnable = runnable
        mainHandler.postDelayed(runnable, delayMs)
    }

    private fun scheduleAutoStopLocked(appCtx: Context, untilMs: Long) {
        autoStopRunnable?.let { mainHandler.removeCallbacks(it) }
        val delayMs = (untilMs - System.currentTimeMillis()).coerceAtLeast(1_000L)
        val runnable = Runnable {
            Log.i(TAG, "BLE silent beacon safety timer reached; stopping beacon")
            stopBeacon(appCtx, clearPref = true)
        }
        autoStopRunnable = runnable
        mainHandler.postDelayed(runnable, delayMs)
    }

    @SuppressLint("MissingPermission")
    private fun stopAdvertisingOnlyLocked() {
        val advertiser = activeAdvertiser
        val callback = activeCallback
        activeAdvertiser = null
        activeCallback = null
        activeWindowIndex = -1L
        isAdvertising = false
        if (advertiser != null && callback != null) {
            try {
                advertiser.stopAdvertising(callback)
            } catch (e: Exception) {
                Log.w(TAG, "Ignoring error stopping BLE advertising: ${e.message}")
            }
        }
    }

    private fun stopInternalLocked(clearPref: Boolean, appCtx: Context) {
        rotationRunnable?.let { mainHandler.removeCallbacks(it) }
        rotationRunnable = null
        autoStopRunnable?.let { mainHandler.removeCallbacks(it) }
        autoStopRunnable = null
        stopAdvertisingOnlyLocked()
        if (clearPref) {
            TrackerPrefs.clearBleBeacon(appCtx)
            cancelDozeRefreshAlarm(appCtx)
        }
    }

    private fun bleRefreshPendingIntent(appCtx: Context): PendingIntent {
        val intent = Intent(appCtx, TrackerService::class.java).apply {
            action = TrackerService.ACTION_REFRESH_BLE_BEACON
        }
        return PendingIntent.getForegroundService(
            appCtx,
            BLE_REFRESH_REQ_CODE,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }

    private fun scheduleDozeRefreshAlarm(appCtx: Context, nowMs: Long, untilMs: Long) {
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val nextRotationMs = nowMs + BleRadarProtocol.msUntilNextWindow(nowMs) + 1_000L
        val targetMs = minOf(nextRotationMs, untilMs + 1_000L)
        val delayMs = (targetMs - nowMs).coerceAtLeast(5_000L)
        try {
            am.setAndAllowWhileIdle(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,
                SystemClock.elapsedRealtime() + delayMs,
                bleRefreshPendingIntent(appCtx)
            )
        } catch (e: Exception) {
            Log.w(TAG, "Failed scheduling Doze BLE refresh alarm: ${e.message}")
        }
    }

    private fun cancelDozeRefreshAlarm(appCtx: Context) {
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        try {
            am.cancel(bleRefreshPendingIntent(appCtx))
        } catch (_: Exception) {}
    }
}
