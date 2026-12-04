package ua.khm.svitlo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import java.util.Calendar
import java.util.TimeZone
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal object SvitloTimelineRenderer {
    private const val KYIV_TIME_ZONE = "Europe/Kyiv"

    fun render(
        context: Context,
        model: SvitloTimelineModel?,
        widthDp: Int = 320,
        heightDp: Int = 12
    ): Bitmap {
        val density = context.resources.displayMetrics.density
        val widthPx = max(1, (widthDp * density).roundToInt())
        val heightPx = max(1, (heightDp * density).roundToInt())
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap).apply { scale(density, density) }
        val width = widthDp.toFloat()
        val height = heightDp.toFloat()
        val radius = height / 2f
        val bounds = RectF(0f, 0f, width, height)
        val clip = Path().apply {
            addRoundRect(bounds, radius, radius, Path.Direction.CW)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)

        canvas.save()
        canvas.clipPath(clip)

        val trackTop = 0f
        val trackBottom = height
        val trackHeight = trackBottom - trackTop
        val trackRadius = trackHeight / 2f
        paint.color = Color.argb(64, 133, 128, 113)
        canvas.drawRoundRect(
            RectF(0f, trackTop, width, trackBottom),
            trackRadius,
            trackRadius,
            paint
        )

        model?.intervals?.forEach { interval ->
            paint.color = when (interval.state) {
                SvitloPowerState.ON -> Color.parseColor("#75B98A")
                SvitloPowerState.OFF -> Color.parseColor("#DF7B70")
                SvitloPowerState.POSSIBLE -> Color.parseColor("#D3A84F")
                SvitloPowerState.UNKNOWN -> Color.parseColor("#858071")
            }
            val left = width * interval.startMinute / 1440f
            val right = width * interval.endMinute / 1440f
            if (right > left) {
                canvas.drawRect(left, trackTop, right, trackBottom, paint)
            }
        }

        for (hour in 1 until 24) {
            val x = width * hour / 24f
            val majorTick = hour % 6 == 0
            paint.color = if (majorTick) {
                Color.argb(110, 17, 16, 15)
            } else {
                Color.argb(52, 17, 16, 15)
            }
            paint.strokeWidth = if (majorTick) 1.2f else 0.7f
            canvas.drawLine(
                x,
                if (majorTick) trackTop else trackTop + trackHeight * 0.24f,
                x,
                if (majorTick) trackBottom else trackBottom - trackHeight * 0.24f,
                paint
            )
        }
        canvas.restore()

        val minuteNow = model?.currentMinute ?: currentKyivMinute()
        val markerRadius = min(height * 0.28f, 3.0f)
        val markerX = (width * minuteNow / 1440f).coerceIn(markerRadius, width - markerRadius)
        paint.color = Color.WHITE
        paint.strokeWidth = max(1.6f, density)
        canvas.drawLine(markerX, 0.5f, markerX, height - 0.5f, paint)
        canvas.drawCircle(markerX, height / 2f, markerRadius, paint)
        return bitmap
    }

    private fun currentKyivMinute(): Int {
        val now = Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE))
        return now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    }
}
