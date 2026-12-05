package com.kubcorporation.runa

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal object RunaTimelineRenderer {
  private data class VisualSegment(
    val start: Int,
    val end: Int,
    val status: RunaTimelineModel.SlotStatus,
    val vStartFrac: Float,
    val vEndFrac: Float
  )

  private fun computeVisualSegments(intervals: List<RunaTimelineModel.Interval>): List<VisualSegment> {
    val slots = mutableListOf<RunaTimelineModel.Interval>()
    var cursor = 0
    for (item in intervals) {
      if (item.start > cursor) {
        slots.add(RunaTimelineModel.Interval(cursor, item.start, RunaTimelineModel.SlotStatus.UNKNOWN))
      }
      slots.add(item)
      cursor = item.end
    }
    if (cursor < 1440) {
      slots.add(RunaTimelineModel.Interval(cursor, 1440, RunaTimelineModel.SlotStatus.UNKNOWN))
    }
    if (slots.isEmpty()) {
      return listOf(VisualSegment(0, 1440, RunaTimelineModel.SlotStatus.UNKNOWN, 0f, 1f))
    }
    if (slots.size == 1) {
      val s = slots[0]
      return listOf(VisualSegment(s.start, s.end, s.status, 0f, 1f))
    }

    val n = slots.size
    val minFrac = min(0.135f, 0.82f / n.toFloat())
    val rawFracs = FloatArray(n) { idx -> (slots[idx].end - slots[idx].start) / 1440f }
    var deficits = 0f
    var excesses = 0f
    for (r in rawFracs) {
      if (r < minFrac) deficits += (minFrac - r)
      else excesses += (r - minFrac)
    }

    val visualFracs = FloatArray(n) { idx ->
      val r = rawFracs[idx]
      if (deficits <= 0f || excesses <= 0f) r
      else if (r < minFrac) minFrac
      else r - deficits * ((r - minFrac) / excesses)
    }

    var acc = 0f
    return slots.mapIndexed { idx, slot ->
      val vStart = acc
      acc = if (idx == n - 1) 1f else acc + visualFracs[idx]
      VisualSegment(slot.start, slot.end, slot.status, vStart, acc)
    }
  }

  private fun interpolateVisualFrac(segments: List<VisualSegment>, minute: Float): Float {
    if (segments.isEmpty()) return (minute / 1440f).coerceIn(0f, 1f)
    if (minute <= 0f) return 0f
    if (minute >= 1440f) return 1f
    for (seg in segments) {
      if (minute >= seg.start && minute <= seg.end) {
        val span = max(1, seg.end - seg.start).toFloat()
        val t = (minute - seg.start) / span
        return seg.vStartFrac + t * (seg.vEndFrac - seg.vStartFrac)
      }
    }
    return (minute / 1440f).coerceIn(0f, 1f)
  }

  fun render(
    context: Context,
    json: String?,
    queue: String,
    widthDp: Int = 360,
    heightDp: Int = 16
  ): Bitmap {
    val scale = max(3f, context.resources.displayMetrics.density)
    val widthPx = max(1, (widthDp * scale).roundToInt())
    val heightPx = max(1, (heightDp * scale).roundToInt())
    val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
    bitmap.eraseColor(Color.TRANSPARENT)
    val canvas = Canvas(bitmap).apply { scale(scale, scale) }
    val width = widthDp.toFloat()
    val height = heightDp.toFloat()
    val radius = height / 2f
    val bounds = RectF(0f, 0f, width, height)
    val clip = Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
    }

    canvas.save()
    canvas.clipPath(clip)

    val nowCal = RunaTimelineModel.kyivCalendar()
    val todayDate = RunaTimelineModel.formatKyivDate(nowCal)
    val daySchedule = RunaTimelineModel.readDaySchedule(json, todayDate, queue)
    val minuteNow = RunaTimelineModel.currentKyivMinute(nowCal.timeInMillis)

    val visualSegments = if (daySchedule.published && daySchedule.intervals.isNotEmpty()) {
      computeVisualSegments(daySchedule.intervals)
    } else {
      emptyList()
    }

    if (visualSegments.isNotEmpty()) {
      for (seg in visualSegments) {
        paint.color = when (seg.status) {
          RunaTimelineModel.SlotStatus.ON -> Color.parseColor("#58B478")
          RunaTimelineModel.SlotStatus.OFF -> Color.parseColor("#D95F52")
          RunaTimelineModel.SlotStatus.POSSIBLE -> Color.parseColor("#DDA35A")
          RunaTimelineModel.SlotStatus.UNKNOWN -> Color.argb(90, 140, 140, 150)
        }
        val left = width * seg.vStartFrac
        val right = width * seg.vEndFrac
        canvas.drawRect(left, 0f, right, height, paint)
      }

      // Transparent cutout separator strictly at state transitions (zero black bars)
      val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
      }
      val seamHalf = 0.8f
      for (i in 1 until visualSegments.size) {
        val prev = visualSegments[i - 1]
        val curr = visualSegments[i]
        if (prev.status != curr.status || curr.start > prev.end) {
          val seamX = width * curr.vStartFrac
          canvas.drawRect(seamX - seamHalf, 0f, seamX + seamHalf, height, clearPaint)
        }
      }
    } else {
      paint.color = Color.argb(72, 140, 140, 150)
      canvas.drawRoundRect(bounds, radius, radius, paint)
    }

    // Crisp vertical current-time line ("Зараз") clipped inside the capsule
    val markerFrac = interpolateVisualFrac(visualSegments, minuteNow)
    val markerX = (width * markerFrac).coerceIn(2f, width - 2f)
    paint.color = Color.argb(150, 20, 20, 24)
    canvas.drawRect(markerX - 1.5f, 0f, markerX + 1.5f, height, paint)

    paint.color = Color.parseColor("#FFFFFF")
    canvas.drawRect(markerX - 0.8f, 0f, markerX + 0.8f, height, paint)

    canvas.restore()

    return bitmap
  }
}
