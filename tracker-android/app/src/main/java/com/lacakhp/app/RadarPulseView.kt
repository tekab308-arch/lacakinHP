package com.lacakhp.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import android.view.View
import android.view.animation.DecelerateInterpolator

/**
 * Lightweight, informative sonar-pulse ring behind the signal percentage.
 *
 * Pulse cadence communicates proximity at a glance (like a parking sensor):
 * - IDLE: static faint ring
 * - SEARCHING: slow 2.2s pulse (confirms radio is actively scanning)
 * - COLD / WARM / HOT: progressively faster pulse + zone color as signal strengthens
 */
class RadarPulseView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    enum class Mode(val periodMs: Long, val colorHex: String) {
        IDLE(0L, "#334155"),
        SEARCHING(2_200L, "#64748B"),
        COLD(1_400L, "#38BDF8"),
        WARM(850L, "#F59E0B"),
        HOT(420L, "#EF4444")
    }

    private val baseRingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 3f
    }
    private val pulsePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 4f
    }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private var currentMode = Mode.IDLE
    private var pulseColor = Color.parseColor(Mode.IDLE.colorHex)
    private var animator: ValueAnimator? = null
    private var phase = 0f

    fun setMode(mode: Mode) {
        if (currentMode == mode && (mode == Mode.IDLE || animator?.isRunning == true)) {
            return
        }
        currentMode = mode
        pulseColor = Color.parseColor(mode.colorHex)

        animator?.cancel()
        animator = null

        if (mode == Mode.IDLE) {
            phase = 0f
            invalidate()
            return
        }

        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = mode.periodMs
            repeatCount = ValueAnimator.INFINITE
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                phase = anim.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f
        val maxRadius = (minOf(width, height) / 2f) - 8f
        if (maxRadius <= 0f) return

        val innerRadius = maxRadius * 0.56f

        baseRingPaint.color = pulseColor
        baseRingPaint.alpha = if (currentMode == Mode.IDLE) 90 else 130
        canvas.drawCircle(cx, cy, innerRadius, baseRingPaint)

        if (currentMode == Mode.IDLE) return

        // Primary outer expanding ring + subtle secondary staggered ring
        drawPulseRing(canvas, cx, cy, innerRadius, maxRadius, phase)
        val secondPhase = (phase + 0.5f) % 1f
        drawPulseRing(canvas, cx, cy, innerRadius, maxRadius, secondPhase)
    }

    private fun drawPulseRing(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        innerRadius: Float,
        maxRadius: Float,
        p: Float
    ) {
        val radius = innerRadius + (maxRadius - innerRadius) * p
        val fade = (1f - p).coerceIn(0f, 1f)

        fillPaint.color = pulseColor
        fillPaint.alpha = (36 * fade).toInt()
        canvas.drawCircle(cx, cy, radius, fillPaint)

        pulsePaint.color = pulseColor
        pulsePaint.alpha = (200 * fade).toInt()
        canvas.drawCircle(cx, cy, radius, pulsePaint)
    }

    override fun onDetachedFromWindow() {
        animator?.cancel()
        animator = null
        super.onDetachedFromWindow()
    }
}
