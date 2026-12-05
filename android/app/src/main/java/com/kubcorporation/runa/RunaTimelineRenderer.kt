package com.kubcorporation.runa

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
import kotlin.math.roundToInt
import org.json.JSONObject

internal object RunaTimelineRenderer {
  private const val KYIV_TIME_ZONE = "Europe/Kyiv"

  fun render(
    context: Context,
    json: String?,
    queue: String,
    widthDp: Int = 320,
    heightDp: Int = 18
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
    val clip = Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    canvas.save()
    canvas.clipPath(clip)

    paint.color = Color.parseColor("#4A463D")
    canvas.drawRoundRect(bounds, radius, radius, paint)

    val timeline = try {
      val root = JSONObject(json ?: "")
      root.optJSONObject("queues")?.optJSONObject(queue)?.optJSONArray("timeline")
        ?: root.optJSONObject("today")?.optJSONObject("queues")?.optJSONObject(queue)?.optJSONArray("timeline")
    } catch (_: Exception) {
      null
    }

    if (timeline != null) {
      for (i in 0 until timeline.length()) {
        val item = timeline.optJSONObject(i) ?: continue
        val start = parseMinute(item.optString("from", item.optString("start"))) ?: continue
        val end = parseMinute(item.optString("to", item.optString("end")), true) ?: continue
        if (start >= end) continue
        paint.color = if (item.optBoolean("on", true)) {
          Color.parseColor("#75B98A")
        } else {
          Color.parseColor("#DF7B70")
        }
        val left = width * start / 1440f
        val right = width * end / 1440f
        canvas.drawRect(left, 0f, right, height, paint)
      }
    }

    for (hour in 1 until 24) {
      val x = width * hour / 24f
      val majorTick = hour % 6 == 0
      paint.color = if (majorTick) Color.argb(110, 17, 16, 15) else Color.argb(48, 17, 16, 15)
      paint.strokeWidth = if (majorTick) 1.2f else 0.7f
      canvas.drawLine(
        x,
        if (majorTick) 0f else height * 0.24f,
        x,
        if (majorTick) height else height - height * 0.24f,
        paint
      )
    }
    canvas.restore()

    val minuteNow = currentKyivMinute()
    val markerX = (width * minuteNow / 1440f).coerceIn(0f, width)
    paint.color = Color.WHITE
    paint.strokeWidth = max(1.6f, density)
    canvas.drawLine(markerX, 1f, markerX, height - 1f, paint)
    canvas.drawCircle(markerX, height / 2f, 2.4f, paint)
    return bitmap
  }

  private fun parseMinute(value: String, end: Boolean = false): Int? {
    val match = Regex("(\\d{1,2}):(\\d{2})").matchEntire(value.trim()) ?: return null
    val hour = match.groupValues[1].toIntOrNull() ?: return null
    val minute = match.groupValues[2].toIntOrNull() ?: return null
    if (hour == 24 && minute == 0 && end) return 1440
    if (hour > 23 || minute > 59) return null
    return hour * 60 + minute
  }

  private fun currentKyivMinute(): Int {
    val now = Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE))
    return now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
  }
}
