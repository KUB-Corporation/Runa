package com.kubcorporation.runa

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

object RunaNotifications {
  private const val STATUS_CHANNEL = "runa_schedule_status"
  private const val CHANGED_CHANNEL = "runa_schedule_changed"
  private const val STATUS_ID = 3101
  private const val CHANGED_ID = 3102

  fun showScheduleChanged(context: Context, queue: String?) {
    if (!canPost(context)) return
    ensureChannels(context)

    val statusJson = RunaPrefs.scheduleJson(context)
    val timeline = if (queue.isNullOrBlank()) null else RunaTimelineRenderer.render(context, statusJson, queue, heightDp = 18)
    val summary = buildChangedSummary(statusJson, queue)
    val views = compactViews(context, queue, summary, timeline)
    val intent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context,
      CHANGED_ID,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val notification = NotificationCompat.Builder(context, CHANGED_CHANNEL)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentIntent(pending)
      .setCustomContentView(views)
      .setCustomBigContentView(views)
      .setCategory(NotificationCompat.CATEGORY_EVENT)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setShowWhen(false)
      .build()
    NotificationManagerCompat.from(context).notify(CHANGED_ID, notification)
  }

  fun showStatus(context: Context, queue: String?) {
    if (queue.isNullOrBlank() || !canPost(context)) return
    ensureChannels(context)
    val statusJson = RunaPrefs.scheduleJson(context)
    val window = statusWindow(statusJson, queue)
    val timeline = RunaTimelineRenderer.render(context, statusJson, queue, heightDp = 18)
    val views = compactViews(context, queue, window, timeline)
    val intent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context,
      STATUS_ID,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val notification = NotificationCompat.Builder(context, STATUS_CHANNEL)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentIntent(pending)
      .setCustomContentView(views)
      .setCustomBigContentView(views)
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setSilent(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .build()
    NotificationManagerCompat.from(context).notify(STATUS_ID, notification)
  }

  private fun compactViews(
    context: Context,
    queue: String?,
    line: String,
    timeline: Bitmap?
  ): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.notification_runa_compact)
    views.setTextViewText(R.id.notification_queue, queue ?: "—")
    views.setTextViewText(R.id.notification_change, line)
    if (timeline != null) {
      views.setImageViewBitmap(R.id.notification_timeline, timeline)
    }
    views.setImageViewResource(R.id.notification_app_icon, R.mipmap.ic_launcher)
    return views
  }

  private fun buildChangedSummary(json: String?, queue: String?): String {
    if (json.isNullOrBlank() || queue.isNullOrBlank()) return "графік змінено"
    return try {
      val root = JSONObject(json)
      val data = root.optJSONObject("queues")?.optJSONObject(queue)
      val next = data?.optString("nextChangeAt").orEmpty()
      val isOn = data?.opt("isLightOn")
      val action = when (isOn) {
        false -> if (next.isNotBlank()) "увімкн. $next" else "без світла"
        true -> if (next.isNotBlank()) "вимкн. $next" else "світло є"
        else -> "змінено"
      }
      val updatedRaw = root.optString("updatedAt")
      val updatedClock = if (updatedRaw.length >= 16) updatedRaw.substring(11, 16) else ""
      val outageDuration = if (isOn == false) {
        val period = data?.optJSONObject("currentPeriod")
        val fromMin = parseMinute(period?.optString("from").orEmpty())
        val toMin = parseMinute(period?.optString("to").orEmpty(), true)
        if (fromMin != null && toMin != null && toMin > fromMin) {
          val diff = toMin - fromMin
          val h = diff / 60
          val m = diff % 60
          if (h > 0 && m > 0) " · без світла ${h}г ${m}хв"
          else if (h > 0) " · без світла ${h}г"
          else " · без світла ${m}хв"
        } else ""
      } else ""
      val updatedPart = if (updatedClock.isNotBlank()) " · оновл. $updatedClock" else ""
      "$action$outageDuration$updatedPart"
    } catch (_: Exception) {
      "графік змінено"
    }
  }

  private fun statusWindow(json: String?, queue: String): String {
    if (json.isNullOrBlank()) return "Графік недоступний"
    return try {
      val root = JSONObject(json)
      val queues = root.optJSONObject("queues")
      val data = queues?.optJSONObject(queue) ?: return "Немає даних"
      val isOn = data.opt("isLightOn")
      val next = data.optString("nextChangeAt")
      when (isOn) {
        false -> if (next.isNotBlank()) "увімкнення о $next" else "увімкнення"
        true -> if (next.isNotBlank()) "вимкнення о $next" else "вимкнення"
        else -> "Немає даних"
      }
    } catch (_: Exception) {
      "Немає даних"
    }
  }

  private fun timelineBitmap(json: String?, queue: String): Bitmap {
    val density = 3f
    val width = 320
    val height = 16
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = Color.parseColor("#6F6A60")
    canvas.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), 6f, 6f, paint)

    val timeline = try {
      val root = JSONObject(json ?: "")
      root.optJSONObject("queues")
        ?.optJSONObject(queue)
        ?.optJSONArray("timeline")
    } catch (_: Exception) {
      null
    }

    if (timeline != null) {
      for (i in 0 until timeline.length()) {
        val item = timeline.optJSONObject(i) ?: continue
        val start = parseMinute(item.optString("from"))
        val end = parseMinute(item.optString("to"), true)
        if (start == null || end == null) continue
        paint.color = if (item.optBoolean("on", true)) {
          Color.parseColor("#D3A84F")
        } else {
          Color.parseColor("#C56A5E")
        }
        canvas.drawRect(
          RectF(width * start / 1440f, 0f, width * end / 1440f, height.toFloat()),
          paint
        )
      }
    }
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

  private fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(
      NotificationChannel(
        STATUS_CHANNEL,
        "Поточний графік",
        NotificationManager.IMPORTANCE_LOW
      ).apply { setShowBadge(false); enableVibration(false) }
    )
    manager.createNotificationChannel(
      NotificationChannel(
        CHANGED_CHANNEL,
        "Зміни графіка",
        NotificationManager.IMPORTANCE_HIGH
      )
    )
  }

  private fun canPost(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
      || ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
}
