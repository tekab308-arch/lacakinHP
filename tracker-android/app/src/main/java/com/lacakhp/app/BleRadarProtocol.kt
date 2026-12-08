package com.lacakhp.app

import android.os.ParcelUuid
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * Zero-knowledge BLE rotating ephemeral token & RSSI proximity math.
 *
 * Uses a 16-bit Service UUID (0xFD7A) + 16-byte HMAC-SHA256 payload so the full
 * beacon fits in 27 bytes inside a single 31-byte legacy BLE advertising frame
 * without exposing IMEI, phone number, or static device identifiers.
 */
object BleRadarProtocol {

    const val SERVICE_UUID_STRING = "0000FD7A-0000-1000-8000-00805F9B34FB"
    val SERVICE_PARCEL_UUID: ParcelUuid by lazy { ParcelUuid.fromString(SERVICE_UUID_STRING) }

    const val TOKEN_WINDOW_MS = 15 * 60_000L
    const val TOKEN_LENGTH_BYTES = 16
    const val DEFAULT_BEACON_DURATION_MS = 2 * 60 * 60_000L // 2-hour safety timer
    const val HOT_RSSI_THRESHOLD = -54
    const val WARM_RSSI_THRESHOLD = -80

    enum class ProximityZone {
        COLD,
        WARM,
        HOT
    }

    fun timeWindowIndex(nowMs: Long = System.currentTimeMillis()): Long {
        if (nowMs <= 0L) return 0L
        return nowMs / TOKEN_WINDOW_MS
    }

    fun computeToken(
        secretKeyBytes: ByteArray,
        deviceId: String,
        windowIndex: Long
    ): ByteArray {
        val normId = deviceId.trim().lowercase(Locale.ROOT)
        val message = "lacakhp:ble:v1|$normId|$windowIndex".toByteArray(StandardCharsets.UTF_8)
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secretKeyBytes, "HmacSHA256"))
        val digest = mac.doFinal(message)
        return digest.copyOfRange(0, TOKEN_LENGTH_BYTES)
    }

    fun computeCurrentToken(
        secretKeyBytes: ByteArray,
        deviceId: String,
        nowMs: Long = System.currentTimeMillis()
    ): ByteArray {
        return computeToken(secretKeyBytes, deviceId, timeWindowIndex(nowMs))
    }

    fun matchesToken(
        receivedToken: ByteArray?,
        secretKeyBytes: ByteArray,
        deviceId: String,
        nowMs: Long = System.currentTimeMillis()
    ): Boolean {
        if (receivedToken == null || receivedToken.size != TOKEN_LENGTH_BYTES) return false
        if (secretKeyBytes.isEmpty() || deviceId.isBlank()) return false

        val currentWindow = timeWindowIndex(nowMs)
        val minWindow = (currentWindow - 1L).coerceAtLeast(0L)
        val maxWindow = currentWindow + 1L
        for (window in minWindow..maxWindow) {
            val expected = computeToken(secretKeyBytes, deviceId, window)
            if (MessageDigest.isEqual(receivedToken, expected)) {
                return true
            }
        }
        return false
    }

    fun classifyRssi(rssiDbm: Int): ProximityZone {
        return when {
            rssiDbm > -55 -> ProximityZone.HOT
            rssiDbm >= WARM_RSSI_THRESHOLD -> ProximityZone.WARM
            else -> ProximityZone.COLD
        }
    }

    /**
     * Prevents rapid badge/color flickering right on zone boundaries using +/-3 dBm hysteresis.
     */
    fun classifyRssiWithHysteresis(
        rssiDbm: Int,
        previousZone: ProximityZone?
    ): ProximityZone {
        if (previousZone == null) return classifyRssi(rssiDbm)
        return when (previousZone) {
            ProximityZone.HOT -> when {
                rssiDbm <= -58 -> if (rssiDbm >= WARM_RSSI_THRESHOLD) ProximityZone.WARM else ProximityZone.COLD
                else -> ProximityZone.HOT
            }
            ProximityZone.WARM -> when {
                rssiDbm >= -53 -> ProximityZone.HOT
                rssiDbm <= -83 -> ProximityZone.COLD
                else -> ProximityZone.WARM
            }
            ProximityZone.COLD -> when {
                rssiDbm >= -77 -> if (rssiDbm >= -53) ProximityZone.HOT else ProximityZone.WARM
                else -> ProximityZone.COLD
            }
        }
    }

    fun estimateDistanceMeters(rssiDbm: Double, txPowerAt1m: Int = -59): Double {
        if (rssiDbm >= 0.0) return 0.2
        val ratio = (txPowerAt1m - rssiDbm) / (10.0 * 2.5)
        return (10.0.pow(ratio)).coerceIn(0.2, 60.0)
    }

    fun signalPercent(rssiDbm: Int): Int {
        // Maps [-100 dBm .. -40 dBm] to [0% .. 100%]
        val clamped = rssiDbm.coerceIn(-100, -40)
        return (((clamped + 100) * 100.0) / 60.0).roundToInt().coerceIn(0, 100)
    }

    fun msUntilNextWindow(nowMs: Long = System.currentTimeMillis()): Long {
        if (nowMs < 0L) return TOKEN_WINDOW_MS
        val remainder = nowMs % TOKEN_WINDOW_MS
        return (TOKEN_WINDOW_MS - remainder).coerceAtLeast(1_000L)
    }

    /**
     * Parses a LacakHP emergency magic link (`https://.../#id=...&key=...`)
     * into (deviceId, seedphrase) so searchers can paste from family WhatsApp.
     */
    fun parseMagicLink(raw: String): Pair<String, String>? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val fragment = trimmed.substringAfter('#', "")
        val queryPart = if (fragment.contains("id=") && fragment.contains("key=")) {
            fragment
        } else {
            trimmed.substringAfter('?', trimmed)
        }

        var id = ""
        var key = ""
        for (pair in queryPart.split('&')) {
            val eqIdx = pair.indexOf('=')
            if (eqIdx <= 0) continue
            val paramName = pair.substring(0, eqIdx).trim().lowercase(Locale.ROOT)
            val paramVal = try {
                java.net.URLDecoder.decode(pair.substring(eqIdx + 1), "UTF-8").trim()
            } catch (_: Exception) {
                pair.substring(eqIdx + 1).trim()
            }
            when (paramName) {
                "id" -> id = paramVal
                "key" -> key = CryptoHelper.normalizeSeedphrase(paramVal)
            }
        }
        return if (id.isNotEmpty() && key.isNotEmpty()) id to key else null
    }

    /**
     * Median-3 outlier rejection + Exponential Moving Average smoother
     * to stabilize noisy indoor BLE RSSI readings against body/wall blocking.
     */
    class RssiSmoother(private val alpha: Double = 0.35) {
        private val recentRaw = ArrayDeque<Int>(3)
        private var current: Double? = null

        fun update(rawRssi: Int): Int {
            if (recentRaw.size >= 3) {
                recentRaw.removeFirst()
            }
            recentRaw.addLast(rawRssi)

            val filteredSample = if (recentRaw.size == 3) {
                val sorted = recentRaw.sorted()
                sorted[1]
            } else {
                rawRssi
            }

            val prev = current
            val next = if (prev == null) {
                filteredSample.toDouble()
            } else {
                alpha * filteredSample + (1.0 - alpha) * prev
            }
            current = next
            return next.roundToInt()
        }

        fun reset() {
            recentRaw.clear()
            current = null
        }
    }
}
