package com.lacakhp.app

import android.Manifest
import android.animation.ObjectAnimator
import android.bluetooth.BluetoothAdapter
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.card.MaterialCardView
import java.util.Locale

/**
 * Foreground-only BLE proximity radar screen for locating a lost device
 * within the final 1-25 meters using rotating zero-knowledge HMAC tokens.
 */
class RadarActivity : AppCompatActivity(), BleRadarScanner.Listener {

    companion object {
        private const val STATE_DEVICE_ID = "state_radar_device_id"
        private const val STATE_SEEDPHRASE = "state_radar_seedphrase"
        private const val STATE_HAPTIC = "state_radar_haptic"
    }

    private lateinit var rootScrollView: ScrollView
    private lateinit var btnBack: Button
    private lateinit var cardRadarMeter: MaterialCardView
    private lateinit var radarPulseView: RadarPulseView
    private lateinit var tvZoneBadge: TextView
    private lateinit var tvPercent: TextView
    private lateinit var tvDistance: TextView
    private lateinit var tvRssi: TextView
    private lateinit var pbSignal: ProgressBar
    private lateinit var tvGuidance: TextView
    private lateinit var viewLiveDot: View
    private lateinit var tvLastSeen: TextView

    private lateinit var btnPasteLink: Button
    private lateinit var etDeviceId: EditText
    private lateinit var etSeedphrase: EditText
    private lateinit var btnToggleScan: Button
    private lateinit var btnHapticToggle: Button

    private lateinit var tvLocalBeaconStatus: TextView
    private lateinit var btnLocalBeaconToggle: Button

    private lateinit var scanner: BleRadarScanner
    private val uiHandler = Handler(Looper.getMainLooper())
    private var progressAnimator: ObjectAnimator? = null
    private var lastDetectionMs: Long = 0L
    private var lastHapticMs: Long = 0L
    private var hapticEnabled: Boolean = true
    private var pendingAction: (() -> Unit)? = null

    private val requestBlePermissions = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val action = pendingAction
        pendingAction = null
        action?.invoke()
    }

    private val staleChecker = object : Runnable {
        override fun run() {
            if (!scanner.isScanning) return
            val now = System.currentTimeMillis()
            if (lastDetectionMs > 0L) {
                val ageSec = ((now - lastDetectionMs) / 1000L).coerceAtLeast(0L)
                if (ageSec > 8L) {
                    resetSignalDisplay("Sinyal sempat hilang (${ageSec} dtk lalu). Terus bergerak perlahan...")
                } else {
                    tvLastSeen.text = "Sinyal terverifikasi ${ageSec} dtk lalu"
                }
            }
            uiHandler.postDelayed(this, 1_000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_radar)

        scanner = BleRadarScanner(this)
        bindViews()
        if (savedInstanceState != null) {
            etDeviceId.setText(savedInstanceState.getString(STATE_DEVICE_ID, ""))
            etSeedphrase.setText(savedInstanceState.getString(STATE_SEEDPHRASE, ""))
            hapticEnabled = savedInstanceState.getBoolean(STATE_HAPTIC, true)
        }
        setupKeyboardAndWindowInsets()
        setupListeners()
        refreshHapticButtonUi()
        refreshLocalBeaconUi()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_DEVICE_ID, etDeviceId.text.toString())
        outState.putString(STATE_SEEDPHRASE, etSeedphrase.text.toString())
        outState.putBoolean(STATE_HAPTIC, hapticEnabled)
    }

    override fun onResume() {
        super.onResume()
        BleBeaconManager.setStatusListener { _, errorMsg ->
            if (!isFinishing && !isDestroyed) {
                refreshLocalBeaconUi()
                if (!errorMsg.isNullOrBlank()) {
                    Toast.makeText(this, errorMsg, Toast.LENGTH_LONG).show()
                }
            }
        }
        refreshLocalBeaconUi()
    }

    override fun onPause() {
        super.onPause()
        BleBeaconManager.setStatusListener(null)
        if (scanner.isScanning) {
            stopRadarScan()
        }
    }

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        progressAnimator?.cancel()
        radarPulseView.setMode(RadarPulseView.Mode.IDLE)
        scanner.stopScan()
        super.onDestroy()
    }

    private fun bindViews() {
        rootScrollView = findViewById(R.id.radar_root_scroll)
        btnBack = findViewById(R.id.btn_radar_back)
        cardRadarMeter = findViewById(R.id.card_radar_meter)
        radarPulseView = findViewById(R.id.radar_pulse_view)
        tvZoneBadge = findViewById(R.id.tv_radar_zone_badge)
        tvPercent = findViewById(R.id.tv_radar_percent)
        tvDistance = findViewById(R.id.tv_radar_distance)
        tvRssi = findViewById(R.id.tv_radar_rssi)
        pbSignal = findViewById(R.id.pb_radar_signal)
        tvGuidance = findViewById(R.id.tv_radar_guidance)
        viewLiveDot = findViewById(R.id.view_radar_live_dot)
        tvLastSeen = findViewById(R.id.tv_radar_last_seen)

        btnPasteLink = findViewById(R.id.btn_radar_paste_link)
        etDeviceId = findViewById(R.id.et_radar_device_id)
        etSeedphrase = findViewById(R.id.et_radar_seedphrase)
        btnToggleScan = findViewById(R.id.btn_radar_toggle_scan)
        btnHapticToggle = findViewById(R.id.btn_radar_haptic_toggle)

        tvLocalBeaconStatus = findViewById(R.id.tv_local_beacon_status)
        btnLocalBeaconToggle = findViewById(R.id.btn_local_beacon_toggle)
    }

    private fun setupKeyboardAndWindowInsets() {
        val density = resources.displayMetrics.density
        val extraBottomPx = (28 * density).toInt()

        ViewCompat.setOnApplyWindowInsetsListener(rootScrollView) { view, windowInsets ->
            val sysBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val bottomInset = maxOf(sysBars.bottom, ime.bottom) + extraBottomPx
            view.setPadding(sysBars.left, sysBars.top, sysBars.right, bottomInset)

            if (ime.bottom > 0) {
                currentFocus?.let { focused ->
                    if (focused is EditText) {
                        scrollToInputView(focused)
                    }
                }
            }
            windowInsets
        }

        val inputs = listOf(etDeviceId, etSeedphrase)
        for (input in inputs) {
            input.setOnFocusChangeListener { v, hasFocus ->
                if (hasFocus) {
                    scrollToInputView(v)
                }
            }
            input.setOnClickListener { v ->
                scrollToInputView(v)
            }
        }
    }

    private fun scrollToInputView(target: View) {
        rootScrollView.postDelayed({
            if (isFinishing || isDestroyed) return@postDelayed
            try {
                val rect = Rect()
                target.getDrawingRect(rect)
                rootScrollView.offsetDescendantRectToMyCoords(target, rect)
                val density = resources.displayMetrics.density
                val topMarginPx = (84 * density).toInt()
                val desiredY = (rect.top - topMarginPx).coerceAtLeast(0)
                rootScrollView.smoothScrollTo(0, desiredY)
            } catch (_: Exception) {}
        }, 140L)
    }

    private fun setupListeners() {
        btnBack.setOnClickListener { finish() }

        btnPasteLink.setOnClickListener {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clipText = cm?.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
            val parsed = BleRadarProtocol.parseMagicLink(clipText)
            if (parsed != null) {
                etDeviceId.setText(parsed.first)
                etSeedphrase.setText(parsed.second)
                Toast.makeText(this, "ID & Kunci target diisi dari tautan darurat", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(
                    this,
                    "Salin tautan darurat LacakHP (#id=...&key=...) terlebih dahulu",
                    Toast.LENGTH_LONG
                ).show()
            }
        }

        btnToggleScan.setOnClickListener {
            if (scanner.isScanning) {
                stopRadarScan()
            } else {
                ensureBlePermissionsAndBluetooth(forAdvertise = false) {
                    startRadarScan()
                }
            }
        }

        btnHapticToggle.setOnClickListener {
            hapticEnabled = !hapticEnabled
            refreshHapticButtonUi()
        }

        btnLocalBeaconToggle.setOnClickListener {
            if (BleBeaconManager.isAdvertising || TrackerPrefs.isBleBeaconActive(this)) {
                BleBeaconManager.stopBeacon(this, clearPref = true)
                refreshLocalBeaconUi()
                Toast.makeText(this, "Suar Senyap BLE dimatikan", Toast.LENGTH_SHORT).show()
            } else {
                ensureBlePermissionsAndBluetooth(forAdvertise = true) {
                    val res = BleBeaconManager.startBeacon(this)
                    refreshLocalBeaconUi()
                    Toast.makeText(this, res.message, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun ensureBlePermissionsAndBluetooth(
        forAdvertise: Boolean,
        onReady: () -> Unit
    ) {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (forAdvertise && !BleBeaconManager.hasAdvertisePermission(this)) {
                needed.add(Manifest.permission.BLUETOOTH_ADVERTISE)
            }
            if (!forAdvertise) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                    != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.BLUETOOTH_SCAN)
                }
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                    != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.BLUETOOTH_CONNECT)
                }
            }
        }
        if (!forAdvertise && ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }

        if (needed.isNotEmpty()) {
            pendingAction = {
                if ((forAdvertise && BleBeaconManager.hasAdvertisePermission(this)) ||
                    (!forAdvertise && BleBeaconManager.hasScanPermissions(this))
                ) {
                    ensureBluetoothEnabledAndRun(onReady)
                } else {
                    Toast.makeText(this, "Izin Bluetooth/Lokasi diperlukan untuk fitur Radar BLE", Toast.LENGTH_LONG).show()
                }
            }
            requestBlePermissions.launch(needed.toTypedArray())
            return
        }

        ensureBluetoothEnabledAndRun(onReady)
    }

    private fun ensureBluetoothEnabledAndRun(onReady: () -> Unit) {
        if (!BleBeaconManager.isBluetoothEnabled(this)) {
            Toast.makeText(this, "Aktifkan Bluetooth terlebih dahulu", Toast.LENGTH_SHORT).show()
            try {
                startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE))
            } catch (_: Exception) {}
            return
        }
        onReady()
    }

    private fun startRadarScan() {
        val id = etDeviceId.text.toString().trim()
        val seed = etSeedphrase.text.toString().trim()
        val (started, msg) = scanner.startScan(id, seed, this)
        if (!started) {
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
            return
        }

        lastDetectionMs = 0L
        btnToggleScan.text = "Hentikan Radar"
        btnToggleScan.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#DC2626"))
        resetSignalDisplay(msg)
        tvLastSeen.text = "Status: Memindai suar terenkripsi..."
        uiHandler.removeCallbacks(staleChecker)
        uiHandler.postDelayed(staleChecker, 1_000L)
    }

    private fun stopRadarScan() {
        uiHandler.removeCallbacks(staleChecker)
        scanner.stopScan()
        radarPulseView.setMode(RadarPulseView.Mode.IDLE)
        setLiveDot(active = false, colorHex = "#64748B")
        btnToggleScan.text = "Mulai Sisir Radar"
        btnToggleScan.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#4F46E5"))
        tvLastSeen.text = "Status: Pemindaian dihentikan"
    }

    private fun resetSignalDisplay(guidance: String) {
        radarPulseView.setMode(if (scanner.isScanning) RadarPulseView.Mode.SEARCHING else RadarPulseView.Mode.IDLE)
        setLiveDot(active = false, colorHex = "#64748B")
        tvZoneBadge.text = "MENCARI SUAR..."
        tvZoneBadge.setTextColor(Color.parseColor("#94A3B8"))
        tvPercent.text = "--%"
        tvPercent.setTextColor(Color.parseColor("#FFFFFF"))
        tvDistance.text = "Estimasi jarak: belum terdeteksi"
        tvRssi.text = "RSSI: -- dBm"
        animateSignalBar(0)
        pbSignal.progressTintList = ColorStateList.valueOf(Color.parseColor("#38BDF8"))
        cardRadarMeter.strokeColor = Color.parseColor("#1E293B")
        tvGuidance.text = guidance
    }

    override fun onTargetDetected(detection: RadarDetection) {
        lastDetectionMs = detection.timestampMs
        tvPercent.text = "${detection.signalPercent}%"
        animateSignalBar(detection.signalPercent)
        tvDistance.text = String.format(Locale.US, "Estimasi jarak: ~%.1f meter", detection.estimatedMeters)
        tvRssi.text = "RSSI: ${detection.smoothedRssi} dBm (mentah ${detection.rawRssi} dBm)"
        tvLastSeen.text = "Sinyal terverifikasi baru saja"

        when (detection.zone) {
            BleRadarProtocol.ProximityZone.HOT -> {
                val color = Color.parseColor("#EF4444")
                radarPulseView.setMode(RadarPulseView.Mode.HOT)
                pingLiveDot("#EF4444")
                maybeTriggerHaptic(intervalMs = 650L, durationMs = 45L, amplitude = 210)
                tvZoneBadge.text = "🔴 PANAS (< 2 meter)"
                tvZoneBadge.setTextColor(Color.parseColor("#FCA5A5"))
                tvPercent.setTextColor(Color.parseColor("#FCA5A5"))
                pbSignal.progressTintList = ColorStateList.valueOf(color)
                cardRadarMeter.strokeColor = color
                tvGuidance.text = "Posisi target tepat di depan mata! Periksa saku, tas, jok kendaraan, atau benda terdekat."
            }
            BleRadarProtocol.ProximityZone.WARM -> {
                val color = Color.parseColor("#F59E0B")
                radarPulseView.setMode(RadarPulseView.Mode.WARM)
                pingLiveDot("#F59E0B")
                maybeTriggerHaptic(intervalMs = 1_500L, durationMs = 25L, amplitude = 120)
                tvZoneBadge.text = "🟡 HANGAT (4–12 meter)"
                tvZoneBadge.setTextColor(Color.parseColor("#FDE68A"))
                tvPercent.setTextColor(Color.parseColor("#FDE68A"))
                pbSignal.progressTintList = ColorStateList.valueOf(color)
                cardRadarMeter.strokeColor = color
                tvGuidance.text = "Sinyal menguat — terus mendekat ke arah kenaikan persentase sinyal."
            }
            BleRadarProtocol.ProximityZone.COLD -> {
                val color = Color.parseColor("#38BDF8")
                radarPulseView.setMode(RadarPulseView.Mode.COLD)
                pingLiveDot("#38BDF8")
                tvZoneBadge.text = "🔵 DINGIN (15–25 meter)"
                tvZoneBadge.setTextColor(Color.parseColor("#7DD3FC"))
                tvPercent.setTextColor(Color.parseColor("#FFFFFF"))
                pbSignal.progressTintList = ColorStateList.valueOf(color)
                cardRadarMeter.strokeColor = color
                tvGuidance.text = "Masuk radius suar. Berjalanlah perlahan menyusuri koridor atau gang."
            }
        }
    }

    private fun animateSignalBar(targetProgress: Int) {
        progressAnimator?.cancel()
        val clamped = targetProgress.coerceIn(0, 100)
        progressAnimator = ObjectAnimator.ofInt(pbSignal, "progress", pbSignal.progress, clamped).apply {
            duration = 250L
            interpolator = DecelerateInterpolator()
            start()
        }
    }

    private fun setLiveDot(active: Boolean, colorHex: String) {
        viewLiveDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor(colorHex))
        viewLiveDot.alpha = if (active) 1.0f else 0.3f
    }

    private fun pingLiveDot(colorHex: String) {
        viewLiveDot.animate().cancel()
        viewLiveDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor(colorHex))
        viewLiveDot.alpha = 1.0f
        viewLiveDot.scaleX = 1.45f
        viewLiveDot.scaleY = 1.45f
        viewLiveDot.animate()
            .scaleX(1.0f)
            .scaleY(1.0f)
            .alpha(0.65f)
            .setDuration(260L)
            .start()
    }

    private fun refreshHapticButtonUi() {
        if (hapticEnabled) {
            btnHapticToggle.text = "Getar Saat Dekat: Aktif"
            btnHapticToggle.setTextColor(Color.parseColor("#A7F3D0"))
            btnHapticToggle.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#064E3B"))
        } else {
            btnHapticToggle.text = "Getar Saat Dekat: Mati"
            btnHapticToggle.setTextColor(Color.parseColor("#94A3B8"))
            btnHapticToggle.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#1E293B"))
        }
    }

    private fun maybeTriggerHaptic(intervalMs: Long, durationMs: Long, amplitude: Int) {
        if (!hapticEnabled) return
        val now = System.currentTimeMillis()
        if (now - lastHapticMs < intervalMs) return
        lastHapticMs = now
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vibrator?.hasVibrator() == true) {
                vibrator.vibrate(VibrationEffect.createOneShot(durationMs, amplitude))
            }
        } catch (_: Exception) {}
    }

    override fun onScanError(message: String) {
        stopRadarScan()
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    private fun refreshLocalBeaconUi() {
        val active = BleBeaconManager.isAdvertising || TrackerPrefs.isBleBeaconActive(this)
        if (active) {
            val minsLeft = ((TrackerPrefs.getBleBeaconUntilMs(this) - System.currentTimeMillis() + 59_999L) / 60_000L)
                .coerceAtLeast(1L)
            tvLocalBeaconStatus.text = "Status: AKTIF memancarkan token acak (~${minsLeft} mnt tersisa)."
            tvLocalBeaconStatus.setTextColor(Color.parseColor("#34D399"))
            btnLocalBeaconToggle.text = "Matikan Suar HP Ini"
            btnLocalBeaconToggle.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#7F1D1D"))
            btnLocalBeaconToggle.setTextColor(Color.parseColor("#FECACA"))
        } else {
            val err = BleBeaconManager.lastErrorMessage
            if (!err.isNullOrBlank()) {
                tvLocalBeaconStatus.text = "Gagal menyalakan suar: $err"
                tvLocalBeaconStatus.setTextColor(Color.parseColor("#F87171"))
            } else {
                tvLocalBeaconStatus.text =
                    "Status: Mati (0% baterai harian). Otomatis aktif saat darurat (SMS BLE ON, ganti SIM, salah PIN 3x, atau baterai ≤ 8%)."
                tvLocalBeaconStatus.setTextColor(Color.parseColor("#94A3B8"))
            }
            btnLocalBeaconToggle.text = "Nyalakan Suar HP Ini (2 Jam)"
            btnLocalBeaconToggle.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#064E3B"))
            btnLocalBeaconToggle.setTextColor(Color.parseColor("#A7F3D0"))
        }
    }
}
