package com.lacakhp.app

import android.os.Build
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class BleRadarProtocolTests {

    private val testKey = "0123456789abcdef0123456789abcdef".toByteArray(StandardCharsets.UTF_8)

    @Test
    fun generates16ByteDeterministicTokensAndRotatesPerWindow() {
        val t0 = 1_700_000_000_000L
        val win0 = BleRadarProtocol.timeWindowIndex(t0)
        val tokenA = BleRadarProtocol.computeToken(testKey, "HP-IBU-A1B2", win0)
        val tokenB = BleRadarProtocol.computeToken(testKey, " hp-ibu-a1b2 ", win0)

        assertEquals(BleRadarProtocol.TOKEN_LENGTH_BYTES, tokenA.size)
        assertArrayEquals(tokenA, tokenB)

        val tokenNextWindow = BleRadarProtocol.computeToken(testKey, "hp-ibu-a1b2", win0 + 1L)
        assertFalse(tokenA.contentEquals(tokenNextWindow))
    }

    @Test
    fun matchesCurrentAndAdjacentClockSkewWindowsOnly() {
        val nowMs = 1_700_000_400_000L
        val currentWin = BleRadarProtocol.timeWindowIndex(nowMs)

        val currentTok = BleRadarProtocol.computeToken(testKey, "hp-ayah", currentWin)
        val prevTok = BleRadarProtocol.computeToken(testKey, "hp-ayah", currentWin - 1L)
        val nextTok = BleRadarProtocol.computeToken(testKey, "hp-ayah", currentWin + 1L)
        val staleTok = BleRadarProtocol.computeToken(testKey, "hp-ayah", currentWin - 2L)
        val wrongDeviceTok = BleRadarProtocol.computeToken(testKey, "hp-lain", currentWin)

        assertTrue(BleRadarProtocol.matchesToken(currentTok, testKey, "hp-ayah", nowMs))
        assertTrue(BleRadarProtocol.matchesToken(prevTok, testKey, "hp-ayah", nowMs))
        assertTrue(BleRadarProtocol.matchesToken(nextTok, testKey, "hp-ayah", nowMs))
        assertFalse(BleRadarProtocol.matchesToken(staleTok, testKey, "hp-ayah", nowMs))
        assertFalse(BleRadarProtocol.matchesToken(wrongDeviceTok, testKey, "hp-ayah", nowMs))
        assertFalse(BleRadarProtocol.matchesToken(byteArrayOf(1, 2, 3), testKey, "hp-ayah", nowMs))
    }

    @Test
    fun classifiesProximityZonesAndSmoothsRssi() {
        assertEquals(BleRadarProtocol.ProximityZone.HOT, BleRadarProtocol.classifyRssi(-45))
        assertEquals(BleRadarProtocol.ProximityZone.HOT, BleRadarProtocol.classifyRssi(-54))
        assertEquals(BleRadarProtocol.ProximityZone.WARM, BleRadarProtocol.classifyRssi(-55))
        assertEquals(BleRadarProtocol.ProximityZone.WARM, BleRadarProtocol.classifyRssi(-75))
        assertEquals(BleRadarProtocol.ProximityZone.WARM, BleRadarProtocol.classifyRssi(-80))
        assertEquals(BleRadarProtocol.ProximityZone.COLD, BleRadarProtocol.classifyRssi(-81))
        assertEquals(BleRadarProtocol.ProximityZone.COLD, BleRadarProtocol.classifyRssi(-95))

        assertEquals(0, BleRadarProtocol.signalPercent(-110))
        assertEquals(100, BleRadarProtocol.signalPercent(-30))

        val smoother = BleRadarProtocol.RssiSmoother()
        assertEquals(-80, smoother.update(-80))
        val afterSpike = smoother.update(-50)
        assertTrue(afterSpike in -75..-65)
    }

    @Test
    fun parsesEmergencyMagicLinkForRadarTarget() {
        val parsed = BleRadarProtocol.parseMagicLink(
            "https://lacakinhp110.my.id/#id=xiaomi-2312-a1b2&key=awan%20api%20batik%20cerah"
        )
        assertEquals("xiaomi-2312-a1b2" to "awan api batik cerah", parsed)
        assertEquals(null, BleRadarProtocol.parseMagicLink("https://lacakinhp110.my.id/"))
    }

    @Test
    fun rejectsSingleFrameOutlierAndPreventsZoneFlickerWithHysteresis() {
        val smoother = BleRadarProtocol.RssiSmoother()
        smoother.update(-52)
        smoother.update(-53)
        // Sudden single-frame body-block drop (-94) should be rejected by median-3
        val afterOutlier = smoother.update(-94)
        assertTrue(afterOutlier >= -55)

        // Hysteresis keeps HOT at -56 (deadband between -53 and -58), drops to WARM at -58
        assertEquals(
            BleRadarProtocol.ProximityZone.HOT,
            BleRadarProtocol.classifyRssiWithHysteresis(-56, BleRadarProtocol.ProximityZone.HOT)
        )
        assertEquals(
            BleRadarProtocol.ProximityZone.WARM,
            BleRadarProtocol.classifyRssiWithHysteresis(-58, BleRadarProtocol.ProximityZone.HOT)
        )
        // From WARM, requires >= -53 to enter HOT
        assertEquals(
            BleRadarProtocol.ProximityZone.WARM,
            BleRadarProtocol.classifyRssiWithHysteresis(-54, BleRadarProtocol.ProximityZone.WARM)
        )
        assertEquals(
            BleRadarProtocol.ProximityZone.HOT,
            BleRadarProtocol.classifyRssiWithHysteresis(-53, BleRadarProtocol.ProximityZone.WARM)
        )
    }

    @Test
    fun encryptsAndDecryptsCommandPayloadRoundTrip() {
        val sample = "{\"cmd\":\"BLE_ON\",\"ts\":1700000000000}"
        val wire = CryptoHelper.encryptPayload(testKey, sample)
        assertTrue(wire.startsWith("v1:"))
        assertEquals(sample, CryptoHelper.decryptPayload(testKey, wire))
        assertEquals(null, CryptoHelper.decryptPayload(testKey, "v1:bad:payload"))
    }

    @Test
    fun allowsSilentBluetoothEnableOnLegacyOrDeviceOwner() {
        assertTrue(
            BleBeaconManager.canAttemptSilentBluetoothEnable(
                sdkInt = Build.VERSION_CODES.S_V2,
                isDeviceOwner = false
            )
        )
        assertFalse(
            BleBeaconManager.canAttemptSilentBluetoothEnable(
                sdkInt = Build.VERSION_CODES.TIRAMISU,
                isDeviceOwner = false
            )
        )
        assertTrue(
            BleBeaconManager.canAttemptSilentBluetoothEnable(
                sdkInt = Build.VERSION_CODES.TIRAMISU,
                isDeviceOwner = true
            )
        )
        assertTrue(
            BleBeaconManager.canAttemptSilentBluetoothEnable(
                sdkInt = 35,
                isDeviceOwner = true
            )
        )
    }
}
