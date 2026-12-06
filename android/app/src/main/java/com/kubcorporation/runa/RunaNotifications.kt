package com.kubcorporation.runa

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object RunaNotifications {
  private const val STATUS_CHANNEL = "runa_schedule_status"
  private const val CHANGED_CHANNEL = "runa_schedule_changed"
  private const val REMINDER_CHANNEL = "runa_schedule_reminder"
  private const val POWER_EVENT_CHANNEL = "runa_power_events"

  private const val STATUS_ID = 3101
  private const val CHANGED_ID = 3102
  private const val REMINDER_ID = 3103
  private const val TOMORROW_ID = 3104
  private const val POWER_EVENT_ID = 3105
  private const val TEST_ID = 3106

  fun showTestNotification(context: Context, queue: String?) {
    if (!canPost(context)) return
    ensureChannels(context)

    val queueSuffix = queue?.takeIf { it.isNotBlank() }?.let { " · Черга $it" } ?: ""
    val title = "Runa · Тестове сповіщення$queueSuffix"
    val body = "Сповіщення про графіки та події світла налаштовані й працюють."

    val notification = NotificationCompat.Builder(context, CHANGED_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(launchIntent(context, TEST_ID))
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setShowWhen(true)
      .build()
    NotificationManagerCompat.from(context).notify(TEST_ID, notification)
  }

  fun showTomorrowPublished(context: Context, queue: String, summary: String) {
    if (!canPost(context)) return
    ensureChannels(context)

    val title = "Графік на завтра · Черга $queue"
    val body = summary.ifBlank { "Відключень не заплановано" }

    val notification = NotificationCompat.Builder(context, CHANGED_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setContentIntent(launchIntent(context, TOMORROW_ID))
      .setCategory(NotificationCompat.CATEGORY_EVENT)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .build()
    NotificationManagerCompat.from(context).notify(TOMORROW_ID, notification)
  }

  fun showScheduleChanged(context: Context, queue: String?, summary: String) {
    if (!canPost(context)) return
    ensureChannels(context)

    val queueSuffix = queue?.takeIf { it.isNotBlank() }?.let { " · Черга $it" } ?: ""
    val title = "Графік змінено$queueSuffix"
    val body = summary.ifBlank { "Розклад оновлено" }

    val notification = NotificationCompat.Builder(context, CHANGED_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setContentIntent(launchIntent(context, CHANGED_ID))
      .setCategory(NotificationCompat.CATEGORY_EVENT)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .build()
    NotificationManagerCompat.from(context).notify(CHANGED_ID, notification)
  }

  fun showReminder(
    context: Context,
    queue: String,
    startLabel: String,
    endLabel: String
  ) {
    if (!canPost(context)) return
    ensureChannels(context)

    val title = "Через 15 хв вимкнення · Черга $queue"
    val body = "З $startLabel до $endLabel"

    val notification = NotificationCompat.Builder(context, REMINDER_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(launchIntent(context, REMINDER_ID))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setShowWhen(true)
      .build()
    NotificationManagerCompat.from(context).notify(REMINDER_ID, notification)
  }

  fun showPowerStateEvent(
    context: Context,
    queue: String,
    isOff: Boolean,
    body: String
  ) {
    if (!canPost(context)) return
    ensureChannels(context)

    val title = if (isOff) {
      "Світло вимкнено · Черга $queue"
    } else {
      "Світло з'явилося · Черга $queue"
    }

    val notification = NotificationCompat.Builder(context, POWER_EVENT_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(launchIntent(context, POWER_EVENT_ID))
      .setCategory(NotificationCompat.CATEGORY_EVENT)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setShowWhen(true)
      .build()
    NotificationManagerCompat.from(context).notify(POWER_EVENT_ID, notification)
  }

  fun showStatus(context: Context, queue: String?) {
    if (queue.isNullOrBlank()) {
      NotificationManagerCompat.from(context).cancel(STATUS_ID)
      return
    }
    if (!canPost(context)) return
    ensureChannels(context)

    val statusJson = RunaPrefs.scheduleJson(context)
    val nowMs = System.currentTimeMillis()
    val live = RunaTimelineModel.computeLiveState(statusJson, queue, nowMs)
    val timeline = RunaTimelineRenderer.render(context, statusJson, queue, heightDp = 16)

    val compactStatus = buildCompactText(live)
    val expandedPrimary = buildExpandedPrimary(live)
    val compactFormat = buildCompactCountdownFormat(live)
    val expandedFormat = buildExpandedCountdownFormat(live)
    val countdownBase = if (compactFormat != null && live.nextChangeEpochMs != null) {
      SystemClock.elapsedRealtime() + maxOf(0L, live.nextChangeEpochMs - nowMs)
    } else {
      null
    }
    val updatedClock = formatUpdatedClock(live.updatedAt)
    val upcoming = buildExpandedUpcoming(statusJson, queue, updatedClock)
    val windowText = if (live.hasSchedule) {
      formatWindow(live.currentStart, live.currentEnd)
    } else {
      "Сьогодні"
    }
    val dotRes = statusDotDrawable(live.status)

    val compact = buildCompactViews(
      context = context,
      statusLine = compactStatus,
      countdownBase = countdownBase,
      countdownFormat = compactFormat,
      dotRes = dotRes,
      timeline = timeline
    )
    val expanded = buildExpandedViews(
      context = context,
      queueLabel = "Черга $queue",
      windowText = windowText,
      primaryText = expandedPrimary,
      countdownBase = countdownBase,
      countdownFormat = expandedFormat,
      upcomingText = upcoming,
      dotRes = dotRes,
      timeline = timeline
    )

    val notification = NotificationCompat.Builder(context, STATUS_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_runa)
      .setContentTitle("Черга $queue")
      .setContentText(compactStatus)
      .setContentIntent(launchIntent(context, STATUS_ID))
      .setCustomContentView(compact)
      .setCustomBigContentView(expanded)
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setSilent(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .build()
    NotificationManagerCompat.from(context).notify(STATUS_ID, notification)
  }

  private fun buildCompactViews(
    context: Context,
    statusLine: String,
    countdownBase: Long?,
    countdownFormat: String?,
    dotRes: Int,
    timeline: Bitmap?
  ): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.notification_runa_compact)
    views.setImageViewResource(R.id.notification_compact_dot, dotRes)
    if (countdownBase != null && countdownFormat != null) {
      views.setViewVisibility(R.id.notification_compact_status, View.GONE)
      views.setViewVisibility(R.id.notification_compact_countdown, View.VISIBLE)
      views.setChronometerCountDown(R.id.notification_compact_countdown, true)
      views.setChronometer(R.id.notification_compact_countdown, countdownBase, countdownFormat, true)
    } else {
      views.setChronometer(R.id.notification_compact_countdown, SystemClock.elapsedRealtime(), null, false)
      views.setViewVisibility(R.id.notification_compact_countdown, View.GONE)
      views.setViewVisibility(R.id.notification_compact_status, View.VISIBLE)
      views.setTextViewText(R.id.notification_compact_status, statusLine)
    }
    if (timeline != null) {
      views.setImageViewBitmap(R.id.notification_compact_timeline, timeline)
    }
    return views
  }

  private fun buildExpandedViews(
    context: Context,
    queueLabel: String,
    windowText: String,
    primaryText: String,
    countdownBase: Long?,
    countdownFormat: String?,
    upcomingText: String,
    dotRes: Int,
    timeline: Bitmap?
  ): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.notification_runa_expanded)
    views.setImageViewResource(R.id.notification_expanded_dot, dotRes)
    views.setTextViewText(R.id.notification_expanded_queue, queueLabel)
    views.setTextViewText(R.id.notification_expanded_window, windowText)
    if (countdownBase != null && countdownFormat != null) {
      views.setViewVisibility(R.id.notification_expanded_status, View.GONE)
      views.setViewVisibility(R.id.notification_expanded_countdown, View.VISIBLE)
      views.setChronometerCountDown(R.id.notification_expanded_countdown, true)
      views.setChronometer(R.id.notification_expanded_countdown, countdownBase, countdownFormat, true)
    } else {
      views.setChronometer(R.id.notification_expanded_countdown, SystemClock.elapsedRealtime(), null, false)
      views.setViewVisibility(R.id.notification_expanded_countdown, View.GONE)
      views.setViewVisibility(R.id.notification_expanded_status, View.VISIBLE)
      views.setTextViewText(R.id.notification_expanded_status, primaryText)
    }
    views.setTextViewText(R.id.notification_expanded_upcoming, upcomingText)
    if (timeline != null) {
      views.setImageViewBitmap(R.id.notification_expanded_timeline, timeline)
    }
    return views
  }

  private fun countdownActionPrefix(live: RunaTimelineModel.LiveState): String {
    return when (live.status) {
      RunaTimelineModel.SlotStatus.ON ->
        if (live.nextChangeStatus == RunaTimelineModel.SlotStatus.POSSIBLE) {
          "Можливе вимкнення"
        } else {
          "Вимкнення"
        }
      RunaTimelineModel.SlotStatus.OFF -> "Увімкнення"
      RunaTimelineModel.SlotStatus.POSSIBLE -> "Можливе ввімкнення"
      RunaTimelineModel.SlotStatus.UNKNOWN -> ""
    }
  }

  private fun buildCompactCountdownFormat(live: RunaTimelineModel.LiveState): String? {
    if (!live.hasSchedule || live.status == RunaTimelineModel.SlotStatus.UNKNOWN || live.nextChangeEpochMs == null) {
      return null
    }
    val prefix = countdownActionPrefix(live).replace("%", "%%")
    return "$prefix через %s"
  }

  private fun buildExpandedCountdownFormat(live: RunaTimelineModel.LiveState): String? {
    val compactFormat = buildCompactCountdownFormat(live) ?: return null
    val nextLabel = live.nextChangeLabel?.takeIf { it.isNotBlank() }?.replace("%", "%%") ?: return compactFormat
    return "$compactFormat · о $nextLabel"
  }

  private fun buildCompactText(live: RunaTimelineModel.LiveState): String {
    if (!live.hasSchedule) return "Графік на сьогодні відсутній"
    val next = live.nextChangeLabel
    if (next != null) {
      return "${countdownActionPrefix(live)} о $next"
    }
    return when (live.status) {
      RunaTimelineModel.SlotStatus.ON -> "Світло є до 24:00"
      RunaTimelineModel.SlotStatus.OFF -> "Світла нема до 24:00"
      RunaTimelineModel.SlotStatus.POSSIBLE -> "Можливе відкл. до 24:00"
      RunaTimelineModel.SlotStatus.UNKNOWN -> "Графік на сьогодні відсутній"
    }
  }

  private fun buildExpandedPrimary(live: RunaTimelineModel.LiveState): String {
    return buildCompactText(live)
  }

  private fun buildExpandedUpcoming(json: String?, queue: String, updatedClock: String): String {
    if (json.isNullOrBlank()) return "Очікування оновлення даних"
    val nowCal = RunaTimelineModel.kyivCalendar()
    val todayDate = RunaTimelineModel.formatKyivDate(nowCal)
    val nowMinute = nowCal.get(java.util.Calendar.HOUR_OF_DAY) * 60 + nowCal.get(java.util.Calendar.MINUTE)
    val today = RunaTimelineModel.readDaySchedule(json, todayDate, queue)
    if (!today.published) {
      return if (updatedClock.isNotBlank()) "Оновлено о $updatedClock" else "Дані від Хмельницькобленерго"
    }

    val upcoming = today.intervals
      .filter { it.start > nowMinute }
      .take(2)
      .map { slot ->
        val range = "${RunaTimelineModel.formatTime(slot.start)}–${RunaTimelineModel.formatTime(slot.end, slot.end == 1440)}"
        val stateWord = when (slot.status) {
          RunaTimelineModel.SlotStatus.ON -> "світло є"
          RunaTimelineModel.SlotStatus.OFF -> "без світла"
          RunaTimelineModel.SlotStatus.POSSIBLE -> "можливе"
          RunaTimelineModel.SlotStatus.UNKNOWN -> "—"
        }
        "$range $stateWord"
      }

    if (upcoming.isNotEmpty()) {
      return "Далі: ${upcoming.joinToString(" · ")}"
    }
    return if (updatedClock.isNotBlank()) "До кінця доби · оновл. $updatedClock" else "Актуально до кінця доби"
  }

  private fun formatWindow(startMin: Int, endMin: Int): String =
    "${RunaTimelineModel.formatTime(startMin)} — ${RunaTimelineModel.formatTime(endMin, endMin == 1440)}"

  private fun statusDotDrawable(status: RunaTimelineModel.SlotStatus): Int =
    when (status) {
      RunaTimelineModel.SlotStatus.ON -> R.drawable.status_dot_on
      RunaTimelineModel.SlotStatus.OFF -> R.drawable.status_dot_off
      RunaTimelineModel.SlotStatus.POSSIBLE -> R.drawable.status_dot_possible
      RunaTimelineModel.SlotStatus.UNKNOWN -> R.drawable.status_dot_unknown
    }

  private fun launchIntent(context: Context, requestCode: Int): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun formatUpdatedClock(updatedAt: String?): String {
    if (updatedAt.isNullOrBlank()) return ""
    return try {
      val clean = updatedAt.trim()
      val formats = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSSX",
        "yyyy-MM-dd'T'HH:mm:ssX",
        "yyyy-MM-dd'T'HH:mm:ss'Z'"
      )
      var parsed: Date? = null
      for (pattern in formats) {
        try {
          val sdf = SimpleDateFormat(pattern, Locale.US)
          if (pattern.endsWith("'Z'")) sdf.timeZone = java.util.TimeZone.getTimeZone("UTC")
          parsed = sdf.parse(clean)
          if (parsed != null) break
        } catch (_: Exception) {
        }
      }
      if (parsed != null) {
        val out = SimpleDateFormat("HH:mm", Locale.US)
        out.timeZone = RunaTimelineModel.kyivTimeZone()
        out.format(parsed)
      } else if (clean.length >= 16) {
        clean.substring(11, 16)
      } else {
        ""
      }
    } catch (_: Exception) {
      ""
    }
  }

  private fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(
      NotificationChannel(
        STATUS_CHANNEL,
        "Поточний графік",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        setShowBadge(false)
        enableVibration(false)
      }
    )
    manager.createNotificationChannel(
      NotificationChannel(
        CHANGED_CHANNEL,
        "Зміни графіка та розклад на завтра",
        NotificationManager.IMPORTANCE_HIGH
      )
    )
    manager.createNotificationChannel(
      NotificationChannel(
        POWER_EVENT_CHANNEL,
        "Вимкнення та ввімкнення світла",
        NotificationManager.IMPORTANCE_HIGH
      )
    )
    manager.createNotificationChannel(
      NotificationChannel(
        REMINDER_CHANNEL,
        "Попередження за 15 хв до вимкнення",
        NotificationManager.IMPORTANCE_HIGH
      )
    )
  }

  fun canPost(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
      ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
}
